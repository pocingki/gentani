// Governance closure: register keputusan pemilik program (append-only, teraudit), legal hold, retensi semua sumber berkas
// yang TERKUNCI pada keputusan APPROVED, emergency stop, dan preflight yang tidak dapat dilewati lewat env.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { makeWorld, farmerFor, q, approveDecision } from "./helpers";
import { startApi } from "./http-helper";
import { loadConfig } from "../src/config";
import { DECISIONS, approvedDays, currentDecision, decisionsWithoutAudit, placeHold, releaseHold } from "../src/decisions";
import { proposeDecision } from "../src/governance-approval";
import { planRetention, retentionReport, runRetention } from "../src/retention";
import { pilotPreflight } from "../src/preflight";
import { verifyAuditChain } from "../src/audit";

const MIG = join(import.meta.dirname, "..", "migrations");

test("GOV-DEC1 proposal keputusan wajib ringkasan, tanggal, rujukan & dokumen bukti; nilai divalidasi; tidak ada nilai bawaan; APPROVED hanya setelah kuorum", async () => {
  const w = await makeWorld(); const db = w.d.db;
  const P = (id: string, b: Record<string, unknown>, file: Buffer | null = Buffer.from("dok")) => proposeDecision(w.d, w.sa, id, { summary: "Keputusan sintetis uji", decidedOn: "2026-06-01", evidenceRef: "NOTULEN-SINTETIS-001", ...b }, file ? { data: file } : null);
  assert.equal(approvedDays(w.d, "DEC-06"), null, "tanpa keputusan tidak ada masa retensi");
  await assert.rejects(() => P("DEC-06", { value: { days: 365 } }, null), /belum valid/, "tanpa dokumen bukti");
  await assert.rejects(() => P("DEC-06", { value: { days: 0 } }), /belum valid/);
  await assert.rejects(() => P("DEC-06", { value: { days: 30 }, decidedOn: "2099-01-01" }), /belum valid/);
  await assert.rejects(() => P("DEC-03", { value: { noticeVersion: "draft-0.2" } }), /belum valid/);
  await assert.rejects(() => P("DEC-99", {}), /tidak ditemukan/);
  const { proposal } = await approveDecision(w, "DEC-06", { days: 365 });
  assert.equal(approvedDays(w.d, "DEC-06"), 365);
  const rec = currentDecision(db, "DEC-06")!; assert.equal(rec.status, "approved"); assert.equal(rec.proposalId, proposal.id);
  assert.ok(q.one(db, "SELECT seq FROM audit_logs WHERE action = 'owner_decision.record' AND entity_id = ?", rec.id), "tercatat di rantai audit");
  assert.equal(verifyAuditChain(db), null);
  assert.equal(DECISIONS.length, 18);
});

test("GOV-DEC2 register append-only: UPDATE/DELETE ditolak DB; sisipan langsung tanpa audit terdeteksi preflight; approved langsung via SQL ditolak", async () => {
  const w = await makeWorld(); const db = w.d.db;
  await approveDecision(w, "DEC-10", { maxActiveFarmers: 25 }); const rec = currentDecision(db, "DEC-10")!;
  assert.throws(() => q.run(db, "UPDATE owner_decision_records SET status = 'draft' WHERE id = ?", rec.id), /append-only/);
  assert.throws(() => q.run(db, "DELETE FROM owner_decision_records WHERE id = ?", rec.id), /append-only/);
  q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,recorded_by,recorded_at) VALUES ('palsu','DEC-01','draft','{}','sql','2026-01-01')");
  assert.deepEqual(decisionsWithoutAudit(db), ["palsu"]);
  const r = await pilotPreflight(w.d, { migrationsDir: MIG });
  assert.equal(r.checks.find((c) => c.id === "GOV-AUDIT")?.status, "FAIL");
  // DB: approved tanpa bukti / tanpa proposal berkuorum ditolak bahkan lewat SQL langsung.
  assert.throws(() => q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,recorded_by,recorded_at) VALUES ('x2','DEC-02','approved','sql','2026-01-01')"), /CHECK|evidence_sha256|kuorum/);
  assert.throws(() => q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at) VALUES ('x3','DEC-02','approved','{}','x','y','2026-01-01','z','" + "b".repeat(64) + "','sql','2026-01-01')"), /kuorum/);
});

test("GOV-RET1 retensi sumber baru: tanpa keputusan tidak ada purge; setelah APPROVED purge sesuai masa; legal hold mengecualikan; laporan read-only & HIPOTETIS berlabel", async () => {
  const w = await makeWorld(); const db = w.d.db; const s = farmerFor(w, w.c1, 3); const s2 = farmerFor(w, w.c1, 4);
  const at = w.clock.t.toISOString();
  const put = async (table: string, id: string, extra: string, vals: unknown[]) => {
    await w.d.store.put(`k/${id}`, Buffer.from(id), "image/jpeg");
    if (table === "land_photos") q.run(db, `INSERT INTO land_photos(id,land_id,client_photo_id,category,file_name,mime,size_bytes,storage_key,sha256,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, vals[0], id, "batas-1", "a.jpg", "image/jpeg", 2, `k/${id}`, "0".repeat(64), w.c1.id, at);
    else q.run(db, `INSERT INTO farmer_consent_evidence(id,farmer_id,storage_key,sha256,mime,size_bytes,file_name,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)`, id, vals[0], `k/${id}`, "0".repeat(64), "image/jpeg", 2, "c.jpg", w.c1.id, at);
    void extra;
  };
  await put("land_photos", "lp1", "", [s.land.id]); await put("land_photos", "lp2", "", [s2.land.id]); await put("farmer_consent_evidence", "ce1", "", [s.f.id]);
  w.clock.t = new Date(w.clock.t.getTime() + 400 * 86_400_000);
  let plan = planRetention(w.d); assert.equal(plan.files.length, 0, "tanpa keputusan APPROVED tidak ada yang di-purge");
  assert.equal(plan.fileSources.land_photo.days, null); assert.ok(plan.notes.some((n) => n.includes("DEC-06")));
  const rep = retentionReport(w.d, { land_photo: 365 }); const lp = rep.sources.find((x) => x.source === "land_photo")!;
  assert.equal(rep.readOnly, true); assert.equal(lp.liveFiles, 2); assert.equal(lp.ageBuckets[">=365"], 2); assert.equal(lp.wouldBeAffectedUnderApproved, null);
  assert.equal(lp.hypothetical?.wouldBeAffected, 2); assert.match(lp.hypothetical!.label, /HIPOTETIS/);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM land_photos WHERE purged_at IS NOT NULL")!.n, 0, "laporan tidak mengubah data");
  await approveDecision(w, "DEC-06", { days: 365 });
  const hold = placeHold(db, { scope: "farmer", scopeId: s2.f.id, reason: "Sengketa sintetis", reference: "KASUS-1" }, "cli:uji", w.clock.t);
  plan = planRetention(w.d); assert.deepEqual(plan.files.map((f) => f.id), ["lp1"], "foto petani di bawah legal hold dikecualikan; bukti consent (DEC-08 belum) tidak disentuh");
  const ex = await runRetention(w.d, { execute: true, actor: "cli:uji" });
  assert.equal(ex.purged.files, 1); assert.equal(await w.d.store.get("k/lp1"), null); assert.ok(await w.d.store.get("k/lp2")); assert.ok(await w.d.store.get("k/ce1"));
  assert.ok(q.one(db, "SELECT purged_at FROM land_photos WHERE id = 'lp1' AND purged_at IS NOT NULL"));
  assert.throws(() => q.run(db, "DELETE FROM legal_holds WHERE id = ?", hold), /release/);
  releaseHold(db, hold, "Sengketa selesai (sintetis)", "cli:uji", w.clock.t);
  assert.deepEqual(planRetention(w.d).files.map((f) => f.id), ["lp2"]);
  assert.ok(q.one(db, "SELECT seq FROM audit_logs WHERE action = 'legal_hold.release' AND entity_id = ?", hold));
});

test("GOV-RET2 produksi: RETENTION_ATTACHMENTS_DAYS tanpa keputusan DEC-07 yang sama → lampiran tidak di-purge", async () => {
  const w = await makeWorld(); w.d.cfg.env = "production"; w.d.cfg.retentionDays = { ...w.d.cfg.retentionDays, attachments: 30 };
  const p = planRetention(w.d); assert.equal(p.cutoffs.attachments, null); assert.ok(p.notes[0]!.includes("DEC-07"));
  await approveDecision(w, "DEC-07", { days: 30 });
  assert.ok(planRetention(w.d).cutoffs.attachments, "sesuai keputusan → aktif");
});

test("GOV-STOP emergency stop: berkas penanda menolak penulisan 503; baca, login & pencarian tetap; health melaporkan", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-stop-")); const f = join(dir, "STOP");
  const w = await makeWorld({ env: { EMERGENCY_STOP_FILE: f } }); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id");
    writeFileSync(f, "uji"); await new Promise((r) => setTimeout(r, 2100));
    assert.equal((await api.call("GET", "/ipit/health")).json.emergencyStop, true);
    const cr = await api.call("POST", "/ipit/farmers", { token: t, body: { fullName: "X" } }); assert.equal(cr.status, 503); assert.equal(cr.json.code, "EMERGENCY_STOP");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 200);
    assert.notEqual((await api.call("POST", "/ipit/farmers/search", { token: t, body: {} })).status, 503);
    assert.notEqual((await api.call("POST", "/ipit/auth/token", { body: { email: "c1@t.id", password: "salah" } })).status, 503);
    rmSync(f); await new Promise((r) => setTimeout(r, 2100));
    assert.notEqual((await api.call("POST", "/ipit/farmers", { token: t, body: { fullName: "X" } })).status, 503, "pulih tanpa restart");
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("PREFLIGHT-B env tidak dapat menggantikan keputusan: versi consent/kapasitas/AI di env tanpa keputusan → FAIL; dengan keputusan sesuai → PASS", async () => {
  const base = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64"),
    DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://ipit.contoh.invalid", AUDIT_ANCHOR_FILE: "/var/anchor/ipit.jsonl",
    AUDIT_ANCHOR_INTERVAL_MIN: "60", EMERGENCY_STOP_FILE: "/run/ipit/STOP", CONSENT_NOTICE_VERSION: "v1.0-final", COMPANION_MAX_ACTIVE_FARMERS: "25" };
  const cfg = loadConfig(base); const w = await makeWorld({ cfg });
  q.run(w.d.db, "DELETE FROM users WHERE email LIKE '%@t.id' AND role <> 'super_admin'");
  const st = async () => { const r = await pilotPreflight({ ...w.d, cfg: { ...cfg, keyring: w.d.cfg.keyring } }, { migrationsDir: MIG }); return (id: string) => r.checks.find((c) => c.id === id)?.status; };
  let s = await st();
  assert.equal(s("CFG-CONSENT-VERSION"), "FAIL", "versi final di env tanpa DEC-03"); assert.equal(s("CFG-CAPACITY"), "FAIL", "angka kapasitas tanpa DEC-10");
  await approveDecision(w, "DEC-03", { noticeVersion: "v1.0-final" });
  await approveDecision(w, "DEC-10", { maxActiveFarmers: 25 });
  s = await st(); assert.equal(s("CFG-CONSENT-VERSION"), "PASS"); assert.equal(s("CFG-CAPACITY"), "PASS"); assert.equal(s("DEC-03"), "PASS"); assert.equal(s("DEC-01"), "DECISION");
  const cfgAi = { ...cfg, ai: { ...cfg.ai, provider: "openai" as const }, keyring: w.d.cfg.keyring };
  const r2 = await pilotPreflight({ ...w.d, cfg: cfgAi }, { migrationsDir: MIG }); assert.equal(r2.checks.find((c) => c.id === "CFG-AI")?.status, "FAIL");
  assert.equal(currentDecision(w.d.db, "DEC-14"), null);
});

