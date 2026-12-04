// Pemeriksaan pra-pilot: read-only; memisahkan teknis/pemilik/manual; keputusan DRAFT tetap DECISION (sistem tidak memutuskan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeWorld, farmerFor, demoRule } from "./helpers";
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
  assert.equal(status(r, "DB-MIGRATIONS"), "PASS"); assert.equal(status(r, "DB-INTEGRITY"), "PASS"); assert.equal(status(r, "GOV-AUDIT"), "PASS");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs")!.n, before, "read-only: tidak ada entri audit baru");
});

test("PREFLIGHT: konfigurasi mirip produksi + DB bersih → tanpa FAIL teknis; semua keputusan pemilik DECISION; kategori terpisah", async () => {
  const cfg = loadConfig({ NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64"),
    DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://ipit.contoh.invalid",
    AUDIT_ANCHOR_FILE: "/var/anchor/ipit.jsonl", AUDIT_ANCHOR_INTERVAL_MIN: "60", EMERGENCY_STOP_FILE: "/run/ipit/STOP", CONSENT_NOTICE_VERSION: "draft-0.1" });
  const w = await makeWorld({ cfg });
  q.run(w.d.db, "DELETE FROM users WHERE email LIKE '%@t.id' AND role <> 'super_admin'");
  const r = await pilotPreflight({ ...w.d, cfg: { ...cfg, keyring: w.d.cfg.keyring } }, { migrationsDir: MIG });
  const fails = r.checks.filter((c) => c.status === "FAIL").map((c) => c.id);
  assert.deepEqual(fails, [], JSON.stringify(r.checks.filter((c) => c.status === "FAIL")));
  const owner = r.checks.filter((c) => c.category === "owner");
  assert.equal(owner.filter((c) => /^DEC-\d{2}$/.test(c.id)).length, 18); assert.ok(owner.every((c) => c.status === "DECISION"), "tidak ada keputusan yang dianggap disetujui");
  assert.equal(r.checks.find((c) => c.id === "GOV-APPROVERS")?.status, "DECISION", "belum ada approver yang ditunjuk → keputusan pemilik");
  assert.ok(r.checks.filter((c) => c.category === "manual").every((c) => c.status === "MANUAL"));
  assert.equal(r.ready, false); assert.ok(r.gateBDecisionsOpen.includes("DEC-01") && r.gateBDecisionsOpen.includes("DEC-05"));
});
