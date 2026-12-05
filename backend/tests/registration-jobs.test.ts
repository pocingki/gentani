// Job pemeriksaan pendaftaran TAHAN CRASH (registration-jobs.ts, migrasi 017) — DB SQLite nyata (in-memory) + worker nyata + OCR lokal nyata.
// Siklus hidup PROSES (SIGKILL, restart, SIGTERM/IPC shutdown) diuji di tests/lifecycle/registration-jobs-lifecycle.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../src/db";
import { MemoryFileStore } from "../src/storage";
import { claimNextJob, drainCheckJobs, runClaimedJob, startCheckWorker, workerDefaults } from "../src/registration-jobs";
import { jpeg, ktpJpeg, makeWorld } from "./helpers";
import { startApi, drainChecks } from "./http-helper";

const BIRTH = "2001-02-03";
/** Penyimpanan uji: dapat gagal sementara (galat transien) atau ditahan (OCR "sedang berjalan") untuk mengatur urutan kejadian. */
class TestStore extends MemoryFileStore {
  failGets = 0; private hold: Promise<void> | null = null; private release_: (() => void) | null = null; waiting = 0;
  block() { this.hold = new Promise((r) => { this.release_ = r; }); }
  release() { this.release_?.(); this.hold = null; }
  override async get(k: string) {
    if (this.hold) { this.waiting++; await this.hold; this.waiting--; }
    if (this.failGets > 0) { this.failGets--; throw new Error("penyimpanan berkas sementara tidak tersedia (uji)"); }
    return super.get(k);
  }
}
const blob = (b: Buffer) => new Blob([new Uint8Array(b)], { type: "image/jpeg" });
async function regForm(nik: string, email: string, over: Record<string, string> = {}) {
  const f = new FormData();
  const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: BIRTH, gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Kota Bandung",
    districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", motivation: "Membantu petani di desa.",
    consentTruth: "true", consentData: "true", consentProgram: "true", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  f.set("profilePhoto", blob(await jpeg(Number(nik.slice(-3)) + 7)), "foto.jpg");
  f.set("idPhoto", blob(await ktpJpeg(nik)), "ktp.jpg");
  return f;
}
type W = Awaited<ReturnType<typeof makeWorld>>;
type A = Awaited<ReturnType<typeof startApi>>;
const idOf = (w: W, n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
const job = (w: W, regId: string) => q.one<{ id: string; status: string; attempts: number; revision: number; lease_owner: string | null; next_run_at: string; last_error: string | null; check_id: string | null }>(w.d.db, "SELECT * FROM registration_check_jobs WHERE registration_id = ? ORDER BY revision DESC LIMIT 1", regId)!;
const checks = (w: W, regId: string) => q.all<{ applied: number; skip_note: string | null; revision: number }>(w.d.db, "SELECT applied, skip_note, revision FROM registration_checks WHERE registration_id = ? ORDER BY rowid", regId);
const regStatus = (w: W, id: string) => q.one<{ status: string }>(w.d.db, "SELECT status FROM youth_registrations WHERE id = ?", id)!.status;
const auditCount = (w: W, action: string, id: string) => q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = ? AND entity_id = ?", action, id)!.n;
async function submit(api: A, w: W, nik: string, over: Record<string, string> = {}) {
  const r = await api.call("POST", "/ipit/registrations", { form: await regForm(nik, `u${nik.slice(-4)}@contoh.invalid`, over) });
  assert.equal(r.status, 201, JSON.stringify(r.json)); return { number: r.json.registrationNumber as string, id: idOf(w, r.json.registrationNumber) };
}
const O = { ...workerDefaults(), leaseMs: 60_000, maxAttempts: 3, retryBaseMs: 1_000, retryMaxMs: 60_000 };
const until = async (cond: () => boolean, ms = 30_000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("batas waktu menunggu kondisi uji"); await new Promise((r) => setTimeout(r, 20)); } };

test("JOB-ATOMIC: pendaftaran & job tersimpan dalam satu transaksi — job gagal dibuat → pendaftaran & berkas dibatalkan (tidak ada pendaftaran tanpa job)", async () => {
  const store = new TestStore(); const w = await makeWorld({ store }); const api = await startApi(w);
  try {
    w.d.db.exec("CREATE TEMP TRIGGER uji_tolak_job BEFORE INSERT ON registration_check_jobs BEGIN SELECT RAISE(ABORT, 'uji: job tidak dapat dibuat'); END;");
    const r = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010051", "atomik@contoh.invalid") });
    assert.equal(r.status, 500);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM youth_registrations")!.n, 0, "pendaftaran ikut dibatalkan");
    assert.equal(store.m.size, 0, "berkas yang sudah disimpan dihapus lagi");
    w.d.db.exec("DROP TRIGGER uji_tolak_job");
    const ok = await submit(api, w, "3273010302010051");
    assert.equal(job(w, ok.id).status, "pending"); assert.equal(job(w, ok.id).revision, 0);
  } finally { await api.close(); }
});

test("JOB-CONCURRENCY: dua worker paralel pada DB yang sama — setiap job diproses TEPAT SEKALI; job yang sedang dipegang tidak dapat diambil worker lain", async () => {
  for (let round = 0; round < 3; round++) { // diulang: urutan antar worker berbeda tiap putaran
    const w = await makeWorld(); const api = await startApi(w);
    try {
      const regs = [await submit(api, w, "3273010302010061"), await submit(api, w, "3273010302010062"), await submit(api, w, "3273010302010063")];
      const [a, b] = await Promise.all([drainCheckJobs(w.d, O), drainCheckJobs(w.d, O)]);
      assert.equal(a + b, 3, `putaran ${round}: total job dijalankan`);
      for (const r of regs) { assert.equal(checks(w, r.id).length, 1, "satu hasil per pendaftaran"); assert.equal(job(w, r.id).status, "completed"); assert.equal(job(w, r.id).attempts, 1); }
      // klaim eksklusif langsung
      const r4 = await submit(api, w, "3273010302010064");
      const c1 = claimNextJob(w.d, "worker-A", O); const c2 = claimNextJob(w.d, "worker-B", O);
      assert.equal(c1?.registration_id, r4.id); assert.equal(c2, null, "job yang disewa A tidak diambil B");
      assert.equal(await runClaimedJob(w.d, c1!, "worker-A", O), "completed");
    } finally { await api.close(); }
  }
});

test("JOB-LEASE: job yang ditinggal worker (sewa habis) diambil ulang & tercatat; worker lama yang 'bangun' tidak menulis hasil → hasil diterapkan tepat sekali", async () => {
  const w = await makeWorld(); const api = await startApi(w); const clock = () => w.d.now();
  try {
    const r = await submit(api, w, "3273010302010071");
    const a = claimNextJob(w.d, "worker-A", O)!; assert.equal(a.recovered, false);
    assert.equal(claimNextJob(w.d, "worker-B", O), null, "sewa A masih berlaku");
    const later = new Date(clock().getTime() + O.leaseMs + 1000); w.d.now = () => later; // sewa A habis (A macet/mati)
    const b = claimNextJob(w.d, "worker-B", O)!;
    assert.equal(b.id, a.id); assert.equal(b.recovered, true); assert.equal(b.attempts, 2);
    assert.equal(auditCount(w, "registration.check_job.recovered", r.id), 1);
    assert.equal(await runClaimedJob(w.d, a, "worker-A", O), "lease-lost", "worker lama tidak lagi memegang sewa");
    assert.equal(checks(w, r.id).length, 0, "tidak ada hasil dari worker lama");
    assert.equal(await runClaimedJob(w.d, b, "worker-B", O), "completed");
    assert.equal(checks(w, r.id).length, 1); assert.equal(job(w, r.id).status, "completed");
    assert.equal(await drainCheckJobs(w.d, O), 0, "job selesai tidak diproses ulang");
  } finally { await api.close(); }
});

test("JOB-CRASHLOOP: job yang berulang kali ditinggal proses mati berhenti di 'failed' (tidak crash tanpa akhir) dan admin diberi tahu", async () => {
  const w = await makeWorld(); const api = await startApi(w); let t = w.d.now().getTime();
  try {
    w.d.now = () => new Date(t);
    const r = await submit(api, w, "3273010302010081"); const o = { ...O, maxAttempts: 2 };
    assert.ok(claimNextJob(w.d, "p1", o)); t += o.leaseMs + 1;          // proses 1 mati
    assert.equal(claimNextJob(w.d, "p2", o)?.attempts, 2); t += o.leaseMs + 1; // proses 2 mati
    assert.equal(claimNextJob(w.d, "p3", o), null);
    assert.equal(job(w, r.id).status, "failed"); assert.match(job(w, r.id).last_error!, /berhenti di tengah/);
    assert.ok(q.one(w.d.db, "SELECT 1 FROM notifications WHERE user_id = ? AND body LIKE '%Pemeriksaan otomatis gagal%'", w.pa.id));
    assert.equal(regStatus(w, r.id), "menunggu-verifikasi", "tetap di antrean admin");
  } finally { await api.close(); }
});

test("JOB-RETRY: galat sementara → dicoba lagi dengan backoff eksponensial (tidak sebelum jatuh tempo); batas habis → failed, admin diberi tahu & dapat Periksa ulang", async () => {
  const store = new TestStore(); const w = await makeWorld({ store }); const api = await startApi(w); let t = w.d.now().getTime();
  try {
    w.d.now = () => new Date(t);
    const pa = await api.as("pa@t.id");
    const r = await submit(api, w, "3273010302010091");
    store.failGets = 1;
    assert.equal(await drainCheckJobs(w.d, O), 1);
    let j = job(w, r.id); assert.equal(j.status, "pending"); assert.equal(j.attempts, 1); assert.match(j.last_error!, /sementara tidak tersedia/);
    assert.equal(new Date(j.next_run_at).getTime() - t, 1000, "jeda pertama = retryBaseMs");
    assert.equal(auditCount(w, "registration.check_job.retry", r.id), 1);
    assert.equal((await api.call("POST", `/ipit/registrations/${r.id}/recheck`, { token: pa })).json.code, "CHECK_IN_PROGRESS", "admin tidak menjalankan OCR kedua saat job masih antre");
    assert.equal(await drainCheckJobs(w.d, O), 0, "belum jatuh tempo"); t += 1000;
    store.failGets = 1; assert.equal(await drainCheckJobs(w.d, O), 1);
    j = job(w, r.id); assert.equal(j.attempts, 2); assert.equal(new Date(j.next_run_at).getTime() - t, 2000, "jeda kedua = 2 × retryBaseMs");
    t += 2000; store.failGets = 1; assert.equal(await drainCheckJobs(w.d, O), 1);
    j = job(w, r.id); assert.equal(j.status, "failed"); assert.equal(j.attempts, 3);
    assert.equal(checks(w, r.id).length, 0); assert.equal(regStatus(w, r.id), "menunggu-verifikasi");
    assert.equal(auditCount(w, "registration.check_job.failed", r.id), 1);
    const det = (await api.call("GET", `/ipit/registrations/${r.id}`, { token: pa })).json;
    assert.equal(det.checkJob.status, "failed"); assert.equal(det.checkJob.attempts, 3); assert.match(det.checkJob.lastError, /sementara/);
    const rc = await api.call("POST", `/ipit/registrations/${r.id}/recheck`, { token: pa });
    assert.equal(rc.status, 200, JSON.stringify(rc.json)); assert.equal(job(w, r.id).status, "completed", "ditangani lewat Periksa ulang"); assert.equal(checks(w, r.id).length, 1);
    // galat transien lalu berhasil
    const r2 = await submit(api, w, "3273010302010092"); store.failGets = 1;
    await drainCheckJobs(w.d, O); t += 1000; await drainCheckJobs(w.d, O);
    assert.equal(job(w, r2.id).status, "completed"); assert.equal(job(w, r2.id).attempts, 2); assert.equal(checks(w, r2.id).length, 1);
  } finally { await api.close(); }
});

test("JOB-STALE: putaran lama tidak pernah diterapkan — admin memutuskan sebelum/selama pemeriksaan; perbaikan baru hanya menerima hasil putarannya", async () => {
  const store = new TestStore(); const w = await makeWorld({ store }); const api = await startApi(w);
  try {
    const pa = await api.as("pa@t.id");
    // (a) admin meminta perbaikan sebelum job berjalan → job "superseded" tanpa OCR
    const r = await submit(api, w, "3273010302010101");
    const rev = await api.call("POST", `/ipit/registrations/${r.id}/decision`, { token: pa, body: { decision: "revise", note: "Email tidak aktif, mohon perbaiki email Anda.", fields: ["email"] } });
    assert.equal(rev.status, 200, JSON.stringify(rev.json));
    assert.equal(await drainCheckJobs(w.d, O), 0);
    assert.equal(job(w, r.id).status, "superseded"); assert.equal(checks(w, r.id).length, 0); assert.equal(regStatus(w, r.id), "perlu-perbaikan");
    // perbaikan → job putaran 1 → hanya putaran 1 yang diperiksa
    const f = new FormData(); f.set("registrationNumber", r.number); f.set("birthDate", BIRTH); f.set("value.email", "baru.101@contoh.invalid");
    const rs = await api.call("POST", "/ipit/registrations/resubmit", { form: f }); assert.equal(rs.status, 202);
    assert.equal(job(w, r.id).revision, 1); await drainChecks(api);
    assert.deepEqual(checks(w, r.id).map((c) => c.revision), [1]); assert.equal(job(w, r.id).status, "completed");
    // (b) admin menolak SELAMA OCR berjalan → hasil dicatat tetapi TIDAK diterapkan (applyOutcome memeriksa status & putaran)
    const r2 = await submit(api, w, "3273010302010102");
    const c = claimNextJob(w.d, "worker-A", O)!; store.block();
    const run = runClaimedJob(w.d, c, "worker-A", O);
    await until(() => store.waiting > 0);
    const rej = await api.call("POST", `/ipit/registrations/${r2.id}/decision`, { token: pa, body: { decision: "reject", note: "Ditolak admin saat pemeriksaan berjalan (uji)." } });
    assert.equal(rej.status, 200, JSON.stringify(rej.json));
    store.release(); assert.equal(await run, "completed");
    assert.equal(regStatus(w, r2.id), "ditolak"); const cs = checks(w, r2.id);
    assert.equal(cs.length, 1); assert.equal(cs[0]!.applied, 0); assert.match(cs[0]!.skip_note!, /berubah/);
  } finally { store.release(); await api.close(); }
});

test("JOB-RESUBMIT-IDEMPOTENT: kirim ulang perbaikan yang sama (Idempotency-Key) → respons sama, tanpa job/putaran ganda — termasuk saat tanggal lahir ikut diperbaiki", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const wrong = "2001-03-04";
    const r = await submit(api, w, "3273010302010111", { birthDate: wrong }); await drainChecks(api);
    assert.equal(regStatus(w, r.id), "perlu-perbaikan");
    const form = () => { const f = new FormData(); f.set("registrationNumber", r.number); f.set("birthDate", wrong); f.set("value.birthDate", BIRTH); return f; };
    const key = "uji-kunci-perbaikan-0001";
    assert.equal((await api.call("POST", "/ipit/registrations/resubmit", { form: form(), headers: { "idempotency-key": "pendek" } })).status, 422);
    const first = await api.call("POST", "/ipit/registrations/resubmit", { form: form(), headers: { "idempotency-key": key } });
    assert.equal(first.status, 202, JSON.stringify(first.json)); assert.deepEqual({ ...first.json }, { registrationNumber: r.number, status: "menunggu-verifikasi", revisionCount: 1, checkInProgress: true });
    // klien tidak menerima respons (timeout) dan mengirim ulang formulir yang SAMA (tanggal lahir lama) dengan kunci yang sama
    const again = await api.call("POST", "/ipit/registrations/resubmit", { form: form(), headers: { "idempotency-key": key } });
    assert.equal(again.status, 202); assert.equal(again.json.replayed, true); assert.equal(again.json.revisionCount, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM registration_check_jobs WHERE registration_id = ?", r.id)!.n, 2, "job putaran 0 + putaran 1 saja");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT revision_count AS n FROM youth_registrations WHERE id = ?", r.id)!.n, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM youth_registration_decisions WHERE registration_id = ? AND action = 'resubmit'", r.id)!.n, 1);
    await drainChecks(api);
    const done = await api.call("POST", "/ipit/registrations/resubmit", { form: form(), headers: { "idempotency-key": key } });
    assert.equal(done.status, 200); assert.equal(done.json.checkInProgress, false, "setelah selesai: bukan lagi 'berjalan'");
    // kunci lain (permintaan baru) setelah perbaikan diterima → aturan biasa berlaku
    const other = await api.call("POST", "/ipit/registrations/resubmit", { form: form(), headers: { "idempotency-key": "uji-kunci-perbaikan-0002" } });
    assert.equal(other.status, 404, "tanggal lahir lama tidak lagi cocok");
  } finally { await api.close(); }
});

test("JOB-WORKER-STOP: worker berhenti mengambil job; menunggu job aktif bila masih dalam batas; batas habis → sewa dilepas (pending), hasil tidak ditulis, dilanjutkan worker berikutnya tanpa duplikasi", async () => {
  const store = new TestStore(); const w = await makeWorld({ store }); const api = await startApi(w);
  try {
    // (a) cukup waktu: job aktif diselesaikan
    const r1 = await submit(api, w, "3273010302010121");
    store.block(); const w1 = startCheckWorker(w.d, { ...O, pollMs: 50 });
    await until(() => store.waiting > 0 && w1.active() === 1);
    const stopping = w1.stop(30_000); setTimeout(() => store.release(), 100);
    assert.deepEqual(await stopping, { finished: true, released: 0 });
    assert.equal(job(w, r1.id).status, "completed"); assert.equal(checks(w, r1.id).length, 1);
    // (b) beberapa job aktif, batas habis: dilepas, tidak ada hasil yang ditulis walau OCR selesai sesudahnya
    const r2 = await submit(api, w, "3273010302010122"); const r3 = await submit(api, w, "3273010302010123");
    store.block(); const w2 = startCheckWorker(w.d, { ...O, pollMs: 50, concurrency: 2 });
    await until(() => store.waiting >= 2 && w2.active() === 2);
    assert.deepEqual(await w2.stop(50), { finished: false, released: 2 });
    for (const r of [r2, r3]) { const j = job(w, r.id); assert.equal(j.status, "pending"); assert.equal(j.attempts, 0); assert.equal(j.lease_owner, null); }
    const r4 = await submit(api, w, "3273010302010124"); // masuk setelah worker berhenti: tetap tersimpan, tidak diambil
    store.release(); await new Promise((r) => setTimeout(r, 3000)); // OCR job yang dilepas selesai di latar belakang
    for (const r of [r2, r3, r4]) { assert.equal(checks(w, r.id).length, 0, "tidak ada hasil setelah dihentikan"); assert.equal(job(w, r.id).status, "pending"); }
    assert.equal(await drainCheckJobs(w.d, O), 3, "worker berikutnya melanjutkan");
    for (const r of [r2, r3, r4]) { assert.equal(checks(w, r.id).length, 1); assert.equal(job(w, r.id).status, "completed"); assert.equal(job(w, r.id).attempts, 1); }
  } finally { store.release(); await api.close(); }
});
