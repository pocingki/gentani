// Operasional data: retensi semua sumber berkas (masa dari env operator; kosong = tidak di-purge), legal hold (append-only, teraudit),
// emergency stop, dan preflight nilai operasional.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { makeWorld, farmerFor, q } from "./helpers";
import { startApi } from "./http-helper";
import { loadConfig } from "../src/config";
import { placeHold, releaseHold } from "../src/legal-hold";
import { planRetention, retentionReport, runRetention } from "../src/retention";
import { pilotPreflight } from "../src/preflight";

const MIG = join(import.meta.dirname, "..", "migrations");

test("RET-FILES retensi sumber berkas: env kosong → tidak ada purge; setelah RETENTION_LAND_PHOTOS_DAYS diisi purge sesuai masa; legal hold mengecualikan; laporan read-only & HIPOTETIS berlabel", async () => {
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
  let plan = planRetention(w.d); assert.equal(plan.files.length, 0, "env retensi kosong → tidak ada yang di-purge");
  assert.equal(plan.fileSources.land_photo.days, null); assert.ok(plan.notes.some((n) => n.includes("RETENTION_LAND_PHOTOS_DAYS")));
  const rep = retentionReport(w.d, { land_photo: 365 }); const lp = rep.sources.find((x) => x.source === "land_photo")!;
  assert.equal(rep.readOnly, true); assert.equal(lp.liveFiles, 2); assert.equal(lp.ageBuckets[">=365"], 2); assert.equal(lp.wouldBeAffectedUnderConfigured, null);
  assert.equal(lp.hypothetical?.wouldBeAffected, 2); assert.match(lp.hypothetical!.label, /HIPOTETIS/);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM land_photos WHERE purged_at IS NOT NULL")!.n, 0, "laporan tidak mengubah data");
  w.d.cfg.retentionDays = { ...w.d.cfg.retentionDays, landPhotos: 365 };
  const hold = placeHold(db, { scope: "farmer", scopeId: s2.f.id, reason: "Sengketa sintetis", reference: "KASUS-1" }, "cli:uji", w.clock.t);
  plan = planRetention(w.d); assert.deepEqual(plan.files.map((f) => f.id), ["lp1"], "foto petani di bawah legal hold dikecualikan; bukti consent (env kosong) tidak disentuh");
  const ex = await runRetention(w.d, { execute: true, actor: "cli:uji" });
  assert.equal(ex.purged.files, 1); assert.equal(await w.d.store.get("k/lp1"), null); assert.ok(await w.d.store.get("k/lp2")); assert.ok(await w.d.store.get("k/ce1"));
  assert.ok(q.one(db, "SELECT purged_at FROM land_photos WHERE id = 'lp1' AND purged_at IS NOT NULL"));
  assert.throws(() => q.run(db, "DELETE FROM legal_holds WHERE id = ?", hold), /release/);
  releaseHold(db, hold, "Sengketa selesai (sintetis)", "cli:uji", w.clock.t);
  assert.deepEqual(planRetention(w.d).files.map((f) => f.id), ["lp2"]);
  assert.ok(q.one(db, "SELECT seq FROM audit_logs WHERE action = 'legal_hold.release' AND entity_id = ?", hold));
});

test("RET-ATTACH produksi: RETENTION_ATTACHMENTS_DAYS dipakai langsung (tanpa syarat keputusan lain); kosong → tidak di-purge", async () => {
  const w = await makeWorld(); w.d.cfg.env = "production";
  assert.equal(planRetention(w.d).cutoffs.attachments, null, "kosong → tidak ada purge lampiran");
  w.d.cfg.retentionDays = { ...w.d.cfg.retentionDays, attachments: 30 };
  const p = planRetention(w.d); assert.ok(p.cutoffs.attachments, "nilai env berlaku"); assert.ok(!p.notes.some((n) => /DEC-/.test(n)));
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

test("PREFLIGHT-OPS nilai operasional dari env: versi consent kosong → FAIL, draft → MANUAL, final → PASS; kapasitas kosong → MANUAL; AI aktif → MANUAL; tidak ada butir DEC", async () => {
  const base = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64"),
    DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://ipit.contoh.invalid", AUDIT_ANCHOR_FILE: "/var/anchor/ipit.jsonl",
    AUDIT_ANCHOR_INTERVAL_MIN: "60", EMERGENCY_STOP_FILE: "/run/ipit/STOP" };
  // Versi consent dipasang langsung pada cfg: loadConfig produksi menolak versi yang berbeda dari teks di aplikasi (lihat consent-version.test.ts);
  // yang diuji di sini hanya klasifikasi preflight draft → MANUAL, final → PASS.
  const run = async (env: Record<string, string>, consentVersion?: string) => {
    const c0 = loadConfig({ ...base, ...env }); const cfg = consentVersion ? { ...c0, consent: { ...c0.consent, noticeVersion: consentVersion } } : c0; const w = await makeWorld({ cfg });
    const r = await pilotPreflight({ ...w.d, cfg: { ...cfg, keyring: w.d.cfg.keyring } }, { migrationsDir: MIG });
    return { r, s: (id: string) => r.checks.find((c) => c.id === id)?.status };
  };
  let { r, s } = await run({});
  assert.equal(s("CFG-CONSENT-VERSION"), "FAIL"); assert.equal(s("CFG-CAPACITY"), "MANUAL"); assert.equal(s("CFG-AI"), "PASS"); assert.equal(s("DB-MIGRATIONS"), "PASS");
  assert.ok(!r.checks.some((c) => /^DEC-|^GOV-/.test(c.id)), "tidak ada butir keputusan pemilik"); assert.ok(!("gateBDecisionsOpen" in r));
  ({ s } = await run({}, "draft-0.2")); assert.equal(s("CFG-CONSENT-VERSION"), "MANUAL");
  ({ s } = await run({ COMPANION_MAX_ACTIVE_FARMERS: "25", AI_PROVIDER: "openai", OPENAI_API_KEY: "sk-sintetis", AI_MODEL_REPORT: "m", AI_MODEL_PHOTO: "m", AI_MODEL_CONSISTENCY: "m", AI_MODEL_REWARD: "m" }, "v1.0"));
  assert.equal(s("CFG-CONSENT-VERSION"), "PASS"); assert.equal(s("CFG-CAPACITY"), "PASS"); assert.equal(s("CFG-AI"), "MANUAL");
});
