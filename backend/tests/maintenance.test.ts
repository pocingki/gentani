import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeWorld, farmerFor, baseInput, jpeg, q, nodeTs, BACKEND_DIR } from "./helpers";
import * as A from "../src/activity";
import { backupDb, checkIntegrity } from "../src/maintenance";
import { migrate, migrateDown, openDb, MIGRATIONS_DIR } from "../src/db";
import { MemoryFileStore } from "../src/storage";
import { readdirSync } from "node:fs";

async function withAttachment() {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(21), name: "a.jpg", claimedMime: "image/jpeg" }, "att-maint-0001"); return w;
}
test("cek integritas: basis sehat lolos; berkas hilang/terubah dan rantai audit rusak terdeteksi", async () => {
  const w = await withAttachment(); const ok = await checkIntegrity(w.d); assert.equal(ok.ok, true, ok.problems.join()); assert.equal(ok.attachments.total, 1);
  const store = w.d.store as MemoryFileStore; const key = [...store.m.keys()][0]!; const orig = store.m.get(key)!;
  store.m.set(key, Buffer.concat([orig, Buffer.from("x")])); const bad = await checkIntegrity(w.d); assert.equal(bad.ok, false); assert.equal(bad.attachments.hashMismatch.length, 1);
  store.m.delete(key); const gone = await checkIntegrity(w.d); assert.equal(gone.attachments.missingFile.length, 1); store.m.set(key, orig);
  for (const x of q.all<{ name: string }>(w.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'")) w.d.db.exec(`DROP TRIGGER ${x.name}`);
  q.run(w.d.db, "UPDATE audit_logs SET action='x' WHERE seq = 1"); const chain = await checkIntegrity(w.d); assert.equal(chain.ok, false); assert.equal(chain.audit.firstBrokenSeq, 1);
});
test("cadangan: salinan konsisten dapat dibuka, lolos pemeriksaan, berisi data yang sama; tujuan yang sudah ada tidak ditimpa", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-bk-")); const file = join(dir, "live.sqlite");
  try {
    const live = openDb(file); migrate(live); const store = new MemoryFileStore();
    const w = await makeWorld({ cfg: {} }); void w; q.run(live, "INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES ('u1','a@b.id','A','x','reviewer','2026-01-01')");
    const dest = join(dir, "bk", "copy.sqlite"); backupDb(live, dest); assert.ok(existsSync(dest)); assert.throws(() => backupDb(live, dest), /sudah ada/);
    const copy = openDb(dest); assert.equal(q.one<{ n: number }>(copy, "SELECT COUNT(*) AS n FROM users")!.n, 1); const rep = await checkIntegrity({ db: copy, store }); assert.equal(rep.ok, true, rep.problems.join()); copy.close(); live.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("rollback migrasi: down membatalkan migrasi terakhir, up ulang berhasil; tiap migrasi punya pasangan .down.sql; FK konsisten", () => {
  const ups = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql"));
  for (const u of ups) assert.ok(existsSync(join(MIGRATIONS_DIR, u.replace(/\.sql$/, ".down.sql"))), `pasangan down hilang: ${u}`);
  const db = openDb(":memory:"); migrate(db); assert.ok(q.one(db, "SELECT 1 AS x FROM sqlite_master WHERE name='reward_ledger'"));
  assert.deepEqual(migrateDown(db, ups.length), [...ups].sort().reverse()); assert.equal(q.all(db, "SELECT name FROM sqlite_master WHERE type IN ('table','trigger','index') AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'").length, 0, "tidak ada sisa objek");
  assert.deepEqual(migrate(db), ups.sort()); assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
});
test("migrasi dua langkah di direktori sementara: kegagalan di tengah membatalkan migrasi itu saja (atomik)", () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-mig-"));
  try {
    writeFileSync(join(dir, "001_a.sql"), "CREATE TABLE a(x INT);"); writeFileSync(join(dir, "001_a.down.sql"), "DROP TABLE a;");
    writeFileSync(join(dir, "002_b.sql"), "CREATE TABLE b(x INT); INSERT INTO tidak_ada VALUES (1);"); writeFileSync(join(dir, "002_b.down.sql"), "DROP TABLE b;");
    const db = openDb(":memory:"); assert.throws(() => migrate(db, dir));
    assert.ok(q.one(db, "SELECT 1 AS x FROM sqlite_master WHERE name='a'"), "migrasi 001 tetap terpasang"); assert.equal(q.one(db, "SELECT 1 AS x FROM sqlite_master WHERE name='b'"), null, "tabel b dibatalkan");
    assert.deepEqual(q.all<{ name: string }>(db, "SELECT name FROM schema_migrations").map((r) => r.name), ["001_a.sql"]);
    mkdirSync(join(dir, "x")); assert.throws(() => migrateDown(openDb(":memory:"), 1, join(dir, "x")) , /no such table/); // tanpa tabel schema_migrations → galat jelas
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("proses server nyata: start bersih, melayani /health, berhenti rapi (SIGTERM; IPC 'shutdown' di Windows) → kode 0, basis lolos cek integritas", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-proc-")); const port = 20000 + Math.floor(Math.random() * 20000);
  const env = { ...process.env, NODE_ENV: "development", PORT: String(port), DATABASE_PATH: join(dir, "p.sqlite"), DATA_DIR: join(dir, "files"), AI_PROVIDER: "none" };
  const [cmd, args] = nodeTs("src/server.ts");
  const p = spawn(cmd, args, { cwd: BACKEND_DIR, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let out = ""; p.stdout!.on("data", (b) => (out += b)); p.stderr!.on("data", (b) => (out += b));
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/ipit/health`); up = r.status === 200; if (up) { const j = await r.json() as { ai?: { configured?: boolean } }; assert.ok(j) } } catch { await new Promise((r) => setTimeout(r, 250)); } }
    assert.ok(up, `server tidak naik: ${out}`);
    // Windows tidak mengirim SIGTERM yang dapat ditangkap (TerminateProcess) → pakai kanal IPC 'shutdown' (jalur yang sama di server.ts).
    const code = await new Promise<number | null>((res) => { p.on("exit", (c) => res(c)); if (process.platform === "win32") p.send("shutdown"); else p.kill("SIGTERM"); }); assert.equal(code, 0, out);
    const db = openDb(join(dir, "p.sqlite")); const rep = await checkIntegrity({ db, store: new MemoryFileStore() }); assert.equal(rep.ok, true, rep.problems.join()); db.close();
    assert.ok(!/error|Error/.test(out.replace(/ExperimentalWarning[^\n]*/g, "")), `log awal bersih: ${out}`);
  } finally { p.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); }
});
