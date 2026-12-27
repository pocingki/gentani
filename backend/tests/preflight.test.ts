// Pemeriksaan pra-pilot: read-only; memisahkan teknis/pemilik/manual; keputusan DRAFT tetap DECISION (sistem tidak memutuskan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeWorld, farmerFor, demoRule, enrollMfa, PW } from "./helpers";
import { loadConfig } from "../src/config";
import { pilotPreflight } from "../src/preflight";
import { q } from "../src/db";
import { createUser } from "../src/auth";

const MIG = join(import.meta.dirname, "..", "migrations");
const status = (r: Awaited<ReturnType<typeof pilotPreflight>>, id: string) => r.checks.find((c) => c.id === id)?.status;

test("PREFLIGHT: lingkungan uji dengan aturan DEMO & akun demo → BELUM SIAP; tidak mengubah data", async () => {
  const w = await makeWorld(); farmerFor(w, w.c1); demoRule(w);
  await createUser(w.d.db, { email: "x@demo.ipit.local", name: "demo", password: "Sandi-Uji-12345", role: "reviewer", province: "Jawa Barat" }, w.clock.t);
  const before = q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs")!.n;
  const r = await pilotPreflight(w.d, { migrationsDir: MIG });
  assert.equal(r.ready, false);
  assert.equal(status(r, "CFG-ENV"), "FAIL"); assert.equal(status(r, "DATA-DEMO-USERS"), "FAIL"); assert.equal(status(r, "DATA-REWARD-RULES"), "FAIL");
  assert.equal(status(r, "DB-MIGRATIONS"), "PASS"); assert.equal(status(r, "DB-INTEGRITY"), "PASS"); assert.equal(status(r, "DB-APPEND-ONLY"), "PASS");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs")!.n, before, "read-only: tidak ada entri audit baru");
});

test("PREFLIGHT: konfigurasi mirip produksi + DB bersih + 2 penanda tangan ber-MFA → tanpa FAIL; tidak ada butir keputusan pemilik; kategori terpisah", async () => {
  const cfg = loadConfig({ NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64"),
    DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://ipit.contoh.invalid",
    AUDIT_ANCHOR_FILE: "/var/anchor/ipit.jsonl", AUDIT_ANCHOR_INTERVAL_MIN: "60", EMERGENCY_STOP_FILE: "/run/ipit/STOP", CONSENT_NOTICE_VERSION: "draft-0.1" });
  const w = await makeWorld({ cfg });
  // Fixture: buang akun uji non-super-admin. Aplikasi tidak pernah menghapus akun/KTA; tes ini melepas pengaman KTA khusus untuk fixture.
  q.run(w.d.db, "DROP TRIGGER trg_member_cards_no_delete");
  q.run(w.d.db, "DELETE FROM member_cards WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@t.id' AND role <> 'super_admin')");
  q.run(w.d.db, "DELETE FROM users WHERE email LIKE '%@t.id' AND role <> 'super_admin'");
  // Penanda tangan pilot = Super Admin (dua akun berbeda ber-MFA)
  const pa = await createUser(w.d.db, { email: "sa2@t.id", name: "sa2", password: PW, role: "super_admin" }, w.clock.t);
  await enrollMfa(w, w.sa); await enrollMfa(w, pa);
  const r = await pilotPreflight({ ...w.d, cfg: { ...cfg, keyring: w.d.cfg.keyring } }, { migrationsDir: MIG });
  const fails = r.checks.filter((c) => c.status === "FAIL").map((c) => c.id);
  assert.deepEqual(fails, [], JSON.stringify(r.checks.filter((c) => c.status === "FAIL")));
  assert.ok(r.checks.every((c) => c.category === "technical" || c.category === "manual"), "tidak ada kategori keputusan pemilik");
  assert.ok(!r.checks.some((c) => /^DEC-|^GOV-/.test(c.id))); assert.equal(r.checks.find((c) => c.id === "SEC-MFA")?.status, "PASS");
  assert.equal(r.checks.find((c) => c.id === "CFG-CONSENT-VERSION")?.status, "MANUAL", "versi draft → bukti manual, bukan keputusan DEC");
  assert.ok(r.checks.filter((c) => c.category === "manual").every((c) => c.status === "MANUAL"));
  assert.equal(r.ready, true, "ready ditentukan oleh tidak adanya FAIL (butir MANUAL tetap wajib dibuktikan)");
});
