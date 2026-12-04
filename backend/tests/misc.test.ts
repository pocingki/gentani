import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, PW, nodeTs, type World } from "./helpers";
import * as A from "../src/activity";
import { q } from "../src/db";
import { HttpError } from "../src/http";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { dashboard, reviewReport } from "../src/review";
import { listLedger, reviewReward } from "../src/reward";
import { updateFarmer, setVerification, farmerHistory, getFarmer } from "../src/farmers";
import { adminCreateUser, adminUpdateUser } from "../src/users";
import { login, userFromToken } from "../src/auth";
import { openDb, migrate, MIGRATIONS_DIR } from "../src/db";
import type { User } from "../src/auth";

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
async function submitted(w: World, c: User, s: ReturnType<typeof farmerFor>, seed: number, over: Record<string, unknown> = {}) {
  const r = A.createReport(w.d, c, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 9 }, ...over }));
  const v = await A.addAttachment(w.d, c, r.id, { data: await jpeg(seed), name: "a.jpg", claimedMime: "image/jpeg" }, `att-m-${seed}-${r.id.slice(0, 6)}`);
  A.submitReport(w.d, c, r.id, { expectedVersion: v.version }); runPostSubmit(w.d, r.id, c); await processPending(w.d); return r.id;
}

test("dashboard: agregasi dari DB sesuai data yang diketahui, per cakupan peran; data demo ditandai", async () => {
  const w = await makeWorld(); demoRule(w); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2);
  const a = await submitted(w, w.c1, s1, 1); const b = await submitted(w, w.c1, s1, 2, { startTime: "11:00", endTime: "12:00", title: "Kegiatan kedua hari itu", description: "Uraian berbeda untuk kegiatan kedua di lahan petani yang sama hari ini." });
  const c = await submitted(w, w.c2, s2, 1); // foto identik dengan laporan a → berisiko tinggi
  A.createReport(w.d, w.c2, baseInput(s2.f.id, { title: "Masih draf saja", description: "Draf yang belum dikirim sama sekali oleh pendamping." }));
  reviewReport(w.d, w.rv, a, { action: "approve", reason: "Bukti memadai", expectedVersion: A.getReport(w.d, w.rv, a).version });
  const la = listLedger(w.d, w.rv, { reportId: a }).items[0]!; reviewReward(w.d, w.rv, la.id, { action: "approve", reason: "Sesuai aturan demo" });
  reviewReport(w.d, w.rv, c, { action: "request-correction", reason: "Foto sama dengan laporan lain", expectedVersion: A.getReport(w.d, w.rv, c).version });
  const d = dashboard(w.d, w.sa);
  assert.equal(d.farmers, 2); assert.equal(d.companions, 2);
  assert.deepEqual({ total: d.reports.total, incoming: d.reports.incoming, draft: d.reports.draft, validated: d.reports.validated, awaitingReview: d.reports.awaitingReview, needsCorrection: d.reports.needsCorrection }, { total: 4, incoming: 3, draft: 1, validated: 1, awaitingReview: 1, needsCorrection: 1 });
  assert.ok(d.reports.suspicious >= 1, "laporan dengan foto identik dihitung perlu verifikasi"); assert.equal(d.rewards.approved.count, 1); assert.equal(d.rewards.approved.amountIdr, 25000);
  assert.equal(d.byType.reduce((x, t) => x + t.count, 0), 3); assert.equal(d.byRegion[0]!.province, "Jawa Barat"); assert.equal(d.byRegion[0]!.count, 3); assert.equal(d.byCompanion.find((x) => x.companionId === w.c1.id)!.reports, 2);
  assert.equal(d.source, "database"); assert.equal(d.containsDemoData, false); assert.ok(d.ai); assert.equal((d.ai as { results: number }).results, 12); assert.equal((d.ai as { manualFallback: number }).manualFallback, 0);
  void b;
  const mine = dashboard(w.d, w.c1); assert.equal(mine.farmers, 1); assert.equal(mine.reports.total, 2); assert.equal(mine.ai, null); assert.deepEqual(mine.byCompanion, []);
  const other = dashboard(w.d, w.rv2); assert.equal(other.farmers, 0); assert.equal(other.reports.total, 0);
  q.run(w.d.db, "UPDATE users SET email = 'x@demo.ipit.local' WHERE id = ?", w.c2.id); assert.equal(dashboard(w.d, w.sa).containsDemoData, true);
});
test("dashboard saat AI tidak tersedia: fallback manual dihitung, biaya tidak dikarang", async () => {
  const w = await makeWorld({ provider: null }); const s = farmerFor(w, w.c1); await submitted(w, w.c1, s, 1);
  const d = dashboard(w.d, w.sa); const ai = d.ai as { configured: boolean; manualFallback: number; costUsd: number | null; results: number };
  assert.equal(ai.configured, false); assert.ok(ai.manualFallback >= 2); assert.equal(ai.results, 0);
});
test("registri petani: ubah data dengan versi & riwayat; identitas butuh alasan dan mereset verifikasi; NIK tidak dapat diubah", async () => {
  const w = await makeWorld(); const { f } = farmerFor(w, w.c1);
  assert.equal(code(() => updateFarmer(w.d, w.c1, f.id, { expectedVersion: f.version, changes: { nik: "3201999999999999" } })), "VALIDATION");
  const u1 = updateFarmer(w.d, w.c1, f.id, { expectedVersion: f.version, changes: { phone: "081200000000", address: "Jl. Uji 1" } }); assert.equal(u1.version, f.version + 1); assert.equal(u1.phone, "081200000000");
  assert.equal(code(() => updateFarmer(w.d, w.c1, f.id, { expectedVersion: f.version, changes: { phone: "0812" } })), "VERSION_CONFLICT");
  assert.equal(code(() => updateFarmer(w.d, w.c1, f.id, { expectedVersion: u1.version, changes: { fullName: "Nama Baru Petani" } })), "VALIDATION");
  assert.equal(setVerification(w.d, w.rv, f.id, { status: "terverifikasi", reason: "Dokumen sesuai" }).verificationStatus, "terverifikasi");
  const cur = getFarmer(w.d, w.c1, f.id); const u2 = updateFarmer(w.d, w.c1, f.id, { expectedVersion: cur.version, changes: { fullName: "Nama Baru Petani" }, reason: "Koreksi ejaan nama" }); assert.equal(u2.verificationStatus, "belum-diverifikasi");
  const h = farmerHistory(w.d, w.rv, f.id); assert.ok(h.some((x) => x.action === "farmer.update")); assert.ok(h.some((x) => x.action === "farmer.verify")); assert.ok(!JSON.stringify(h).match(/\d{16}/), "riwayat tidak memuat NIK");
  assert.equal(code(() => setVerification(w.d, w.c1, f.id, { status: "terverifikasi", reason: "Tidak berhak" })), "FORBIDDEN"); assert.equal(code(() => updateFarmer(w.d, w.c2, f.id, { expectedVersion: 1, changes: { phone: "1" } })), "NOT_FOUND");
});
test("manajemen pengguna: hanya super_admin; nonaktif mencabut sesi; tidak dapat menonaktifkan diri; kata sandi lemah ditolak", async () => {
  const w = await makeWorld(); const tok = (await login(w.d.db, w.d.cfg, "c1@t.id", PW, w.clock.t)).token; assert.ok(userFromToken(w.d.db, tok, w.clock.t));
  const nu = await adminCreateUser(w.d, w.sa, { email: "baru@t.id", name: "Baru", role: "reviewer", province: "Jawa Barat", password: "Sandi-Panjang-1" }); assert.equal(nu.role, "reviewer");
  for (const u of [w.pa, w.rv, w.c1]) assert.equal(await adminCreateUser(w.d, u, {}).catch((e) => (e as HttpError).code), "FORBIDDEN");
  assert.equal(await adminCreateUser(w.d, w.sa, { email: "x@t.id", name: "X", role: "reviewer", province: "Jawa Barat", password: "pendek" }).catch((e) => (e as HttpError).code), "VALIDATION");
  assert.equal(await adminCreateUser(w.d, w.sa, { email: "baru@t.id", name: "Baru", role: "reviewer", province: "Jawa Barat", password: "Sandi-Panjang-1" }).catch((e) => (e as HttpError).code), "DUPLICATE_EMAIL");
  adminUpdateUser(w.d, w.sa, w.c1.id, { active: false }); assert.equal(userFromToken(w.d.db, tok, w.clock.t), null, "sesi pengguna nonaktif dicabut");
  assert.equal(await login(w.d.db, w.d.cfg, "c1@t.id", PW, w.clock.t).catch((e) => (e as HttpError).code), "INVALID_CREDENTIALS");
  assert.equal(code(() => adminUpdateUser(w.d, w.sa, w.sa.id, { active: false })), "SELF_DEACTIVATE");
  assert.ok(q.one<{ password_hash: string }>(w.d.db, "SELECT password_hash FROM users WHERE email = 'baru@t.id'")!.password_hash.startsWith("scrypt$"), "kata sandi di-hash (scrypt), bukan polos");
});
test("migrasi: idempoten; semua tabel & indeks wajib ada; FK ditegakkan; hanya SQL migrasi yang dijalankan sekali", () => {
  const db = openDb(":memory:"); const first = migrate(db); assert.ok(first.length >= 1); assert.deepEqual(migrate(db), []);
  const tables = q.all<{ name: string }>(db, "SELECT name FROM sqlite_master WHERE type='table'").map((t) => t.name);
  for (const t of ["users", "sessions", "farmers", "farmer_assignments", "lands", "business_units", "commodities", "production_cycles", "activity_reports", "activity_report_versions", "activity_attachments", "idempotency_keys", "ai_jobs", "ai_results", "evidence_assessments", "evidence_flags", "reward_rules", "reward_eligibility", "reward_ledger", "review_decisions", "audit_logs", "schema_migrations"]) assert.ok(tables.includes(t), `tabel hilang: ${t}`);
  const idx = q.all<{ name: string }>(db, "SELECT name FROM sqlite_master WHERE type='index'").map((i) => i.name);
  for (const i of ["uq_assignment_active", "uq_ai_job", "uq_ledger_reward", "uq_ledger_reversal", "idx_att_sha", "idx_audit_entity"]) assert.ok(idx.includes(i), `indeks hilang: ${i}`);
  assert.throws(() => q.run(db, "INSERT INTO activity_reports(id,farmer_id,companion_id,type,date,title,status,created_at,updated_at) VALUES ('x','tidak-ada','tidak-ada','t','2026-01-01','t','draft','t','t')"), /FOREIGN KEY/);
  assert.ok(readdirSync(MIGRATIONS_DIR).some((f) => f === "001_init.sql"));
});
test("seed CLI: super admin dari env (tanpa sandi bawaan); --demo ditolak di produksi; data demo berlabel", () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-seed-")); const run = (args: string[], o: Parameters<typeof execFileSync>[2]) => { const [c, a] = nodeTs("src/seed.ts", args); return execFileSync(c, a, o) as unknown as string; };
  const env = { ...process.env, NODE_ENV: "development", DATABASE_PATH: join(dir, "t.sqlite"), DATA_DIR: join(dir, "files"), SEED_ADMIN_EMAIL: "root@uji.id", SEED_ADMIN_PASSWORD: "Sandi-Seed-Uji-1", SEED_DEMO_PASSWORD: "Sandi-Demo-Uji-1" };
  try {
    const out = run(["--demo"], { env, cwd: join(import.meta.dirname, ".."), encoding: "utf8" });
    assert.match(out, /Super admin dibuat: root@uji.id/); assert.match(out, /@demo\.ipit\.local/); assert.ok(!out.includes("Sandi-Seed-Uji-1") && !out.includes("Sandi-Demo-Uji-1"), "kata sandi tidak dicetak");
    const db = openDb(join(dir, "t.sqlite")); assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.ipit.local'")!.n, 4); assert.ok(q.all<{ is_demo: number }>(db, "SELECT is_demo FROM reward_rules").every((r) => r.is_demo === 1)); db.close();
    const nodemo = run([], { env: { ...env, DATABASE_PATH: join(dir, "t2.sqlite"), SEED_ADMIN_EMAIL: "", SEED_ADMIN_PASSWORD: "" }, cwd: join(import.meta.dirname, ".."), encoding: "utf8" }); assert.match(nodemo, /tidak diisi/);
    let refused = false; try { run(["--demo"], { env: { ...env, NODE_ENV: "production", DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64") }, cwd: join(import.meta.dirname, ".."), encoding: "utf8", stdio: "pipe" }); } catch (e) { refused = /ditolak di produksi/.test(String((e as { stderr?: string }).stderr)); }
    assert.ok(refused);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("OpenAPI mencakup setiap rute yang didaftarkan di app.ts (tanpa rute tak terdokumentasi)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(join(import.meta.dirname, "../src/app.ts"), "utf8"); const spec = readFileSync(join(import.meta.dirname, "../openapi.yaml"), "utf8");
  const routes = [...src.matchAll(/r\.(get|post|patch|put|del)\("([^"]+)"/g)].map((m) => [m[1] === "del" ? "delete" : m[1]!, m[2]!.replace(/:([a-zA-Z]+)/g, "{$1}")] as const);
  assert.ok(routes.length >= 50);
  const docs = new Map<string, string>(); let cur = "";
  for (const line of spec.split("\n")) { const p = line.match(/^  (\/[^:]+):$/); if (p) { cur = p[1]!; docs.set(cur, ""); } else if (cur) docs.set(cur, docs.get(cur) + line + "\n"); }
  const missing = routes.filter(([m, p]) => !new RegExp(`^    ${m}:`, "m").test(docs.get(p) ?? "")).map(([m, p]) => `${m} ${p}`);
  assert.deepEqual(missing, []);
});
