// Keamanan retensi: race legal hold, kegagalan audit, kegagalan hapus berkas (orphan) + coba ulang, akurasi inventaris,
// dan register/legal hold bertahan melalui backup → restore. Data sintetis; penyimpanan di disk (EncryptedFileStore).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { otpFor, makeWorld, farmerFor, q, approveDecision } from "./helpers";
import { openDb, migrate } from "../src/db";
import { KeyRing } from "../src/keys";
import { EncryptedFileStore, LocalFileStore } from "../src/storage";
import { DECISIONS, placeHold, currentDecision, effectiveDecision } from "../src/decisions";
import { revokeDecision } from "../src/governance-approval";
import { PW } from "./helpers";
import { planRetention, retentionReport, runRetention } from "../src/retention";
import { checkIntegrity, backupEncrypted, restoreEncrypted } from "../src/maintenance";


async function world() {
  const dir = mkdtempSync(join(tmpdir(), "ipit-rs-")); const ring = new KeyRing(new Map([["k1", randomBytes(32)]]), "k1", null);
  const store = new EncryptedFileStore(new LocalFileStore(join(dir, "data")), ring);
  const w = await makeWorld({ db: openDb(join(dir, "ipit.sqlite")), store }); w.d.cfg.keyring = ring;
  const s1 = farmerFor(w, w.c1, 1), s2 = farmerFor(w, w.c1, 2);
  const at = w.clock.t.toISOString();
  for (const [id, land] of [["lp-a", s1.land.id], ["lp-b", s2.land.id]] as const) {
    await store.put(`land/${id}`, Buffer.from(`foto ${id}`), "image/jpeg");
    q.run(w.d.db, "INSERT INTO land_photos(id,land_id,client_photo_id,category,file_name,mime,size_bytes,storage_key,sha256,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      id, land, id, "batas-1", "a.jpg", "image/jpeg", 10, `land/${id}`, "0".repeat(64), w.c1.id, at);
  }
  w.clock.t = new Date(w.clock.t.getTime() + 400 * 86_400_000);
  await approveDecision(w, "DEC-06", { days: 365 });
  return { w, dir, store, s1, s2, cleanup: () => { try { w.d.db.close(); } catch { /* sudah ditutup */ } rmSync(dir, { recursive: true, force: true }); } };
}

test("RS-RACE: legal hold yang dipasang SETELAH rencana dibuat tetap dihormati; berkasnya tidak dihapus", async () => {
  const { w, store, s2, cleanup } = await world();
  try {
    const realNow = w.d.now; let calls = 0;
    // Hold dipasang tepat sebelum UPDATE purge (panggilan d.now() ke-3 = di dalam transaksi), mensimulasikan proses lain.
    w.d.now = () => { if (++calls === 3) placeHold(w.d.db, { scope: "farmer", scopeId: s2.f.id, reason: "Sengketa muncul saat purge" }, "cli:lain", realNow()); return realNow(); };
    const r = await runRetention(w.d, { execute: true, actor: "cli:uji" });
    assert.equal(r.plan.files.length, 2, "rencana awal memuat kedua foto");
    assert.equal(r.purged.files, 1, "hanya yang tidak di-hold");
    assert.ok(await store.get("land/lp-b"), "berkas di bawah hold TIDAK dihapus");
    assert.equal(await store.get("land/lp-a"), null);
    assert.equal(q.one<{ p: string | null }>(w.d.db, "SELECT purged_at AS p FROM land_photos WHERE id = 'lp-b'")!.p, null);
    const ev = JSON.parse(q.one<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs WHERE action = 'retention.purge' ORDER BY seq DESC LIMIT 1")!.detail_json);
    assert.deepEqual(ev.fileIds, ["land_photo:lp-a"]); assert.equal(ev.skippedSincePlan, 1);
  } finally { cleanup(); }
});

test("RS-AUDITFAIL: bila entri audit purge gagal ditulis, transaksi dibatalkan dan TIDAK ada berkas yang dihapus", async () => {
  const { w, store, cleanup } = await world();
  try {
    w.d.db.exec("CREATE TRIGGER t_fail BEFORE INSERT ON audit_logs WHEN NEW.action = 'retention.purge' BEGIN SELECT RAISE(ABORT, 'audit gagal (uji)'); END;");
    await assert.rejects(runRetention(w.d, { execute: true, actor: "cli:uji" }), /audit gagal/);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM land_photos WHERE purged_at IS NOT NULL")!.n, 0);
    assert.ok(await store.get("land/lp-a")); assert.ok(await store.get("land/lp-b"));
  } finally { cleanup(); }
});

test("RS-ORPHAN: hapus berkas gagal → terdeteksi integritas (purgedButPresent) → run berikutnya mencoba ulang hingga bersih", async () => {
  const { w, store, cleanup } = await world();
  try {
    const realDelete = store.delete.bind(store); let fail = true;
    store.delete = async (k: string) => { if (fail && k === "land/lp-a") throw new Error("disk sibuk (uji)"); return realDelete(k); };
    const r1 = await runRetention(w.d, { execute: true, actor: "cli:uji" });
    assert.equal(r1.purged.files, 2); assert.ok(r1.fileDeleteErrors.some((e) => e.includes("lp-a")));
    assert.ok(q.one(w.d.db, "SELECT seq FROM audit_logs WHERE action = 'retention.file_delete_failed'"));
    const i1 = await checkIntegrity(w.d); assert.equal(i1.ok, false); assert.deepEqual(i1.attachments.purgedButPresent, ["lp-a"]);
    fail = false;
    const r2 = await runRetention(w.d, { execute: true, actor: "cli:uji" });
    assert.equal(r2.purged.files, 0); assert.equal(r2.fileDeleteErrors.length, 0);
    assert.equal(await store.get("land/lp-a"), null);
    assert.equal((await checkIntegrity(w.d)).ok, true, "tidak ada orphan setelah coba ulang");
  } finally { cleanup(); }
});

test("RS-INVENTORY: inventaris dry-run = rencana eksekusi = hasil eksekusi; dry-run tidak mengubah data", async () => {
  const { w, cleanup } = await world();
  try {
    const rep = retentionReport(w.d).sources.find((s) => s.source === "land_photo")!;
    assert.equal(rep.liveFiles, 2); assert.equal(rep.wouldBeAffectedUnderApproved, planRetention(w.d).fileSources.land_photo.candidates);
    const dry = await runRetention(w.d, { execute: false, actor: "cli:uji" });
    assert.equal(dry.plan.files.length, rep.wouldBeAffectedUnderApproved);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM land_photos WHERE purged_at IS NOT NULL")!.n, 0);
    assert.equal((await runRetention(w.d, { execute: true, actor: "cli:uji" })).purged.files, rep.wouldBeAffectedUnderApproved);
  } finally { cleanup(); }
});

test("RS-BACKUP: register keputusan, legal hold, dan trigger append-only bertahan melalui backup → restore", async () => {
  const { w, dir, s1, cleanup } = await world();
  const out = mkdtempSync(join(tmpdir(), "ipit-rs-bk-"));
  try {
    placeHold(w.d.db, { scope: "farmer", scopeId: s1.f.id, reason: "Hold sebelum backup" }, "cli:uji", w.clock.t);
    await backupEncrypted(w.d, w.d.cfg.keyring, join(out, "bk"));
    const store2 = new EncryptedFileStore(new LocalFileStore(join(out, "files")), w.d.cfg.keyring);
    await restoreEncrypted(w.d.cfg.keyring, join(out, "bk"), join(out, "restored.sqlite"), store2);
    const db2 = openDb(join(out, "restored.sqlite")); migrate(db2);
    try {
      assert.equal(currentDecision(db2, "DEC-06")?.status, "approved");
      assert.equal(effectiveDecision({ db: db2, cfg: w.d.cfg }, "DEC-06").status, "approved", "persetujuan tetap terverifikasi (MAC) setelah restore dengan kunci yang sama");
      assert.equal(effectiveDecision({ db: db2, cfg: { ...w.d.cfg, keyring: new KeyRing(new Map([["k1", randomBytes(32)]]), "k1", null) } }, "DEC-06").status, "invalid", "kunci berbeda → MAC tidak cocok → persetujuan tidak berlaku");
      assert.equal(q.one<{ n: number }>(db2, "SELECT COUNT(*) AS n FROM legal_holds WHERE released_at IS NULL")!.n, 1);
      assert.throws(() => q.run(db2, "UPDATE owner_decision_records SET status = 'draft'"), /append-only/);
      assert.throws(() => q.run(db2, "DELETE FROM legal_holds"), /release/);
    } finally { db2.close(); }
    void dir;
  } finally { rmSync(out, { recursive: true, force: true }); cleanup(); }
});

test("REG-CONSISTENCY: DEC-01..18 konsisten antara kode (CLI & preflight memakai DECISIONS) dan docs/PILOT-OWNER-DECISION-REGISTER.md", () => {
  const md = readFileSync(join(import.meta.dirname, "..", "..", "docs", "PILOT-OWNER-DECISION-REGISTER.md"), "utf8");
  const rows = [...md.matchAll(/^\| (DEC-\d{2}) \| ([^|]+) \|.*\| (PENDING OWNER[^|]*|APPROVED[^|]*|DRAFT[^|]*) \|/gm)].map((m) => ({ id: m[1]!, status: m[3]!.trim() }));
  assert.deepEqual(rows.map((r) => r.id), DECISIONS.map((d) => d.id), "ID & urutan sama");
  for (const d of DECISIONS) {
    const r = rows.find((x) => x.id === d.id)!;
    assert.equal(/tidak wajib Gate B/.test(r.status), !d.gateB, `${d.id}: penanda wajib Gate B konsisten`);
    assert.ok(!/^APPROVED/.test(r.status), `${d.id}: dokumen tidak boleh menyatakan APPROVED tanpa catatan DB`);
  }
});

test("REG-TRANSITION: approved hanya dapat di-supersede (versi baru berkuorum) atau di-revoke (dengan alasan); aturan sama di aplikasi & DB", async () => {
  const w = await makeWorld(); const db = w.d.db;
  const { approvers } = await approveDecision(w, "DEC-05", {}, { summary: "SOP-01..12 versi 1 (sintetis)" });
  await approveDecision(w, "DEC-05", {}, { summary: "SOP-01..12 revisi 2 (sintetis)" });
  assert.deepEqual(q.all<{ status: string }>(db, "SELECT status FROM owner_decision_records WHERE decision_id = 'DEC-05' ORDER BY rowid").map((r) => r.status), ["approved", "superseded", "approved"], "setiap perubahan = baris baru (versi & histori)");
  await assert.rejects(revokeDecision(w.d, approvers[0]!, "DEC-05", { reason: "x", password: PW, otp: otpFor(w, approvers[0]!) }), /Alasan/);
  await revokeDecision(w.d, approvers[0]!, "DEC-05", { reason: "Dicabut pemilik program (sintetis)", password: PW, otp: otpFor(w, approvers[0]!) });
  assert.equal(effectiveDecision(w.d, "DEC-05").status, "revoked");
  await assert.rejects(revokeDecision(w.d, approvers[0]!, "DEC-05", { reason: "Dicabut dua kali (sintetis)", password: PW, otp: otpFor(w, approvers[0]!) }), /tidak sedang/);
  // Lewat SQL langsung (melewati aplikasi/CLI): trigger DB menegakkan aturan yang sama.
  assert.throws(() => q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,recorded_by,recorded_at) VALUES ('s0','DEC-05','superseded','sql','2026-01-01')"), /transisi tidak sah/);
  await approveDecision(w, "DEC-06", { days: 30 });
  assert.throws(() => q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,recorded_by,recorded_at) VALUES ('s1','DEC-06','draft','sql','2026-01-01')"), /transisi tidak sah/);
  assert.throws(() => q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at) VALUES ('s2','DEC-02','approved','a','b','2026-01-01','c','BUKAN-HEX','sql','2026-01-01')"), /evidence_sha256|kuorum/);
});
