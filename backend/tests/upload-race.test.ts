// Unggahan: syarat diperiksa ulang di dalam transaksi, INSERT+audit atomik, balapan paralel tidak menghasilkan 500/orphan.
// Konkurensi NYATA (Promise.all atas fungsi domain/HTTP sungguhan) dan injeksi kegagalan di DB — bukan mock logika yang diuji.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, q } from "./helpers";
import { startApi } from "./http-helper";
import * as A from "../src/activity";
import { uploadLandPhoto } from "../src/lands";
import { uploadConsentEvidence } from "../src/farmers";
import { MemoryFileStore } from "../src/storage";
import { MAX_ATTACHMENTS } from "@/config/activity";

test("UP-ATT-LIMIT: unggahan paralel tidak dapat melampaui batas lampiran per laporan", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1, 1);
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  for (let i = 0; i < MAX_ATTACHMENTS - 1; i++) await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(100 + i, 64), name: `a${i}.jpg`, claimedMime: "image/jpeg" }, `att-limit-seq-${String(i).padStart(4, "0")}`);
  const imgs = await Promise.all([1, 2, 3].map((i) => jpeg(200 + i, 64)));
  const res = await Promise.allSettled(imgs.map((data, i) => A.addAttachment(w.d, w.c1, r.id, { data, name: `p${i}.jpg`, claimedMime: "image/jpeg" }, `att-limit-par-${String(i).padStart(4, "0")}`)));
  assert.equal(res.filter((x) => x.status === "fulfilled").length, 1, "hanya satu yang muat");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments WHERE report_id = ?", r.id)!.n, MAX_ATTACHMENTS);
  assert.equal((w.d.store as MemoryFileStore).m.size, MAX_ATTACHMENTS, "objek milik unggahan yang ditolak dibuang (tidak ada orphan)");
});

test("UP-ATT-LOCK: laporan diarsipkan SELAMA unggahan berlangsung → lampiran ditolak & objek dibuang", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1, 2);
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  const store = w.d.store as MemoryFileStore; const put = store.put.bind(store);
  store.put = async (k: string, b: Buffer) => { await put(k, b); q.run(w.d.db, "UPDATE activity_reports SET status = 'archived' WHERE id = ?", r.id); };
  await assert.rejects(A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(3, 64), name: "a.jpg", claimedMime: "image/jpeg" }, "att-lock-during-01"), /diarsipkan/);
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n, 0); assert.equal(store.m.size, 0);
});

test("UP-LAND-RACE: dua unggahan foto lahan paralel dengan metadata.id sama → keduanya sukses idempoten, satu baris, satu objek", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1, 3); const img = await jpeg(4, 64);
  const res = await Promise.allSettled([0, 1].map(() => uploadLandPhoto(w.d, w.c1, s.land.id, { data: img, name: "b.jpg" }, { id: "foto-sync-1", category: "batas-1" })));
  assert.deepEqual(res.map((x) => x.status), ["fulfilled", "fulfilled"], JSON.stringify(res));
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM land_photos WHERE land_id = ?", s.land.id)!.n, 1);
  assert.equal((w.d.store as MemoryFileStore).m.size, 1, "objek pihak yang kalah dibuang");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'land.photo_upload'")!.n, 1);
});

test("UP-ATOMIC: audit gagal → foto lahan / bukti consent TIDAK tercatat & objek dibuang (INSERT+audit atomik)", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1, 4); const img = await jpeg(5, 64);
  w.d.db.exec("CREATE TRIGGER t_fail BEFORE INSERT ON audit_logs WHEN NEW.action IN ('land.photo_upload','farmer.consent_evidence') BEGIN SELECT RAISE(ABORT, 'audit gagal (uji)'); END;");
  await assert.rejects(uploadLandPhoto(w.d, w.c1, s.land.id, { data: img, name: "b.jpg" }, { id: "foto-atomik-1", category: "batas-1" }), /audit gagal/);
  await assert.rejects(uploadConsentEvidence(w.d, w.c1, s.f.id, { data: img, name: "c.jpg" }), /audit gagal/);
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM stored_files")!.n, 0);
  assert.equal((w.d.store as MemoryFileStore).m.size, 0);
});

test("UP-REG-RACE: dua pendaftaran publik paralel NIK sama → satu 201, satu 409 DUPLICATE_REGISTRATION (bukan 500), tanpa orphan", async () => {
  const w = await makeWorld(); const api = await startApi(w); const img = await jpeg(7, 64);
  const reg = (email: string) => { const f = new FormData();
    const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik: "3273010202019999", birthPlace: "Bandung", birthDate: "2001-02-03", gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
      districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa.", consentVerification: "true" };
    for (const [k, x] of Object.entries(v)) f.set(k, x);
    f.set("profilePhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "foto.jpg"); f.set("idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp.jpg"); return f; };
  try {
    const res = await Promise.all([api.call("POST", "/ipit/registrations", { form: reg("a@contoh.invalid") }), api.call("POST", "/ipit/registrations", { form: reg("b@contoh.invalid") })]);
    assert.deepEqual(res.map((r) => r.status).sort(), [201, 409], JSON.stringify(res.map((r) => r.json)));
    assert.equal(res.find((r) => r.status === 409)!.json.code, "DUPLICATE_REGISTRATION");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM youth_registration_documents")!.n, 2);
    assert.equal((w.d.store as MemoryFileStore).m.size, 2, "dokumen pihak yang kalah dibuang");
  } finally { await api.close(); }
});
