// SIKLUS HIDUP PROSES NYATA untuk job pemeriksaan pendaftaran: server backend sungguhan (src/server.ts, NODE_ENV=production, SQLite berkas + WAL),
// OCR lokal sungguhan (Tesseract; foto sintetis acak → semua percobaan OCR dijalankan, ±25–35 dtk per job), proses dimatikan PAKSA (SIGKILL /
// TerminateProcess) atau dihentikan rapi (pesan IPC "shutdown" = jalur SIGTERM yang sama; Windows tidak dapat menangkap SIGTERM), lalu dimulai ulang.
// Data SINTETIS di direktori sementara. Lambat (±3 menit) → dijalankan terpisah: npm run test:lifecycle
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { openDb, migrate } from "../../src/db";

const BACKEND = join(import.meta.dirname, "..", "..");
const root = mkdtempSync(join(tmpdir(), "ipit-jobs-lifecycle-"));
after(() => rmSync(root, { recursive: true, force: true }));
const k = () => randomBytes(32).toString("base64");
const KEYS = { NIK_ENC_KEY: k(), HMAC_KEY: k(), DATA_ENC_KEYS: `lc1:${k()}` };

function envFor(dir: string, port: number, extra: Record<string, string>) {
  const env: Record<string, string> = { ...process.env as Record<string, string>, NODE_ENV: "production", PORT: String(port), HOST: "127.0.0.1", DATABASE_PATH: join(dir, "data", "ipit.sqlite"), DATA_DIR: join(dir, "data", "files"),
    ...KEYS, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://app.contoh.invalid", TRUST_PROXY: "false", AI_PROVIDER: "none", CONSENT_NOTICE_VERSION: "draft-0.1",
    AUDIT_ANCHOR_FILE: join(dir, "anchor", "anchor.jsonl"), AUDIT_ANCHOR_MIRROR_FILE: join(dir, "mirror", "anchor.jsonl"), AUDIT_ANCHOR_INTERVAL_MIN: "60", EMERGENCY_STOP_FILE: join(dir, "STOP"),
    PILOT_SIGNOFFS_REQUIRED: "2", MFA_REQUIRED: "true", IPIT_OPERATOR: "uji-siklus-hidup", SHUTDOWN_DRAIN_MS: "0", LOG_FORMAT: "json",
    REG_CHECK_LEASE_MS: "4000", REG_CHECK_POLL_MS: "250", REG_CHECK_CONCURRENCY: "2", ...extra };
  delete env.OPENAI_API_KEY; return env;
}
function scenarioDir(name: string) {
  const dir = join(root, name); for (const sub of ["data/files", "anchor", "mirror"]) mkdirSync(join(dir, sub), { recursive: true });
  const db = openDb(join(dir, "data", "ipit.sqlite")); migrate(db); db.close(); return dir;
}
type Srv = { p: ChildProcess; port: number; log: () => string; exited: Promise<number | null> };
async function start(dir: string, extra: Record<string, string> = {}): Promise<Srv> {
  const port = 43000 + Math.floor(Math.random() * 2000);
  const p = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: BACKEND, env: envFor(dir, port, extra), stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let log = ""; p.stdout!.on("data", (b) => { log += b; }); p.stderr!.on("data", (b) => { log += b; });
  const exited = new Promise<number | null>((r) => p.on("exit", (c) => r(c)));
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/ipit/health`)).ok) return { p, port, log: () => log, exited }; } catch { /* belum siap */ } await sleep(250); }
  p.kill("SIGKILL"); throw new Error(`server tidak siap:\n${log}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function stopGracefully(s: Srv, ms = 180_000) { s.p.send!("shutdown"); return Promise.race([s.exited, sleep(ms).then(() => -1)]); }
function sql<T>(dir: string, query: string, ...p: unknown[]): T[] { const db = new DatabaseSync(join(dir, "data", "ipit.sqlite")); try { return db.prepare(query).all(...(p as never[])) as T[]; } finally { db.close(); } }
const jobs = (dir: string) => sql<{ registration_id: string; status: string; attempts: number; lease_owner: string | null; check_id: string | null }>(dir, "SELECT registration_id, status, attempts, lease_owner, check_id FROM registration_check_jobs ORDER BY rowid");
const checkCount = (dir: string, regId: string) => sql<{ n: number }>(dir, "SELECT COUNT(*) AS n FROM registration_checks WHERE registration_id = ?", regId)[0]!.n;
const appliedCount = (dir: string, regId: string) => sql<{ n: number }>(dir, "SELECT COUNT(*) AS n FROM registration_checks WHERE registration_id = ? AND (applied = 1 OR skip_note IS NOT NULL)", regId)[0]!.n;
async function until(cond: () => boolean, ms: number, what: string) { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error(`batas waktu: ${what}`); await sleep(200); } }
/** Baris log level error / penolakan promise tak tertangani (harus nol pada shutdown yang rapi). */
const errorLines = (log: string) => log.split(/\r?\n/).filter((l) => /"level":"error"|UnhandledRejection|unhandled/i.test(l));

async function noise(seed: number, width: number, height: number) {
  const px = Buffer.alloc(width * height * 3); let st = seed * 2654435761 >>> 0;
  for (let i = 0; i < px.length; i += 3 * 16) { st = (st * 1664525 + 1013904223) >>> 0; for (let j = 0; j < 48 && i + j < px.length; j++) px[i + j] = (st >>> (8 * (j % 3))) & 255; }
  return sharp(px, { raw: { width, height, channels: 3 } }).jpeg({ quality: 80 }).toBuffer();
}
let seq = 0;
async function register(s: Srv): Promise<string> {
  const n = ++seq; const nik = `32730103020101${String(n).padStart(2, "0")}`;
  const f = new FormData();
  const v: Record<string, string> = { fullName: `Pemuda Siklus ${n}`, nik, birthPlace: "Bandung", birthDate: "2001-02-03", gender: "L", whatsapp: "081234500009", email: `siklus${n}@contoh.invalid`, provinceId: "32", provinceName: "Jawa Barat",
    regencyId: "3273", regencyName: "Kota Bandung", districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh",
    occupation: "mahasiswa", motivation: "Membantu petani di desa.", consentTruth: "true", consentData: "true", consentProgram: "true" };
  for (const [key, x] of Object.entries(v)) f.set(key, x);
  f.set("profilePhoto", new Blob([new Uint8Array(await noise(1000 + n, 320, 320))], { type: "image/jpeg" }), "foto.jpg");
  f.set("idPhoto", new Blob([new Uint8Array(await noise(2000 + n, 960, 600))], { type: "image/jpeg" }), "ktp.jpg");
  const t = Date.now(); const r = await fetch(`http://127.0.0.1:${s.port}/ipit/registrations`, { method: "POST", body: f }); const j = await r.json() as { registrationNumber: string };
  assert.equal(r.status, 201, JSON.stringify(j)); assert.ok(Date.now() - t < 10_000, `respons tidak menunggu OCR (${Date.now() - t} ms)`);
  return sql<{ id: string }>(scenarioDirOf.get(s)!, "SELECT id FROM youth_registrations WHERE registration_number = ?", j.registrationNumber)[0]!.id;
}
const scenarioDirOf = new Map<Srv, string>();
async function startIn(dir: string, extra: Record<string, string> = {}) { const s = await start(dir, extra); scenarioDirOf.set(s, dir); return s; }

test("CRASH: proses dimatikan PAKSA saat OCR berjalan → job tetap tersimpan → restart memulihkan & menerapkan hasil TEPAT SEKALI → restart kedua tidak memproses ulang", async () => {
  const dir = scenarioDir("crash");
  const s1 = await startIn(dir);
  const id = await register(s1);
  await until(() => jobs(dir)[0]?.status === "processing", 30_000, "job diambil worker");
  await sleep(1500); // OCR sedang berjalan
  s1.p.kill("SIGKILL"); await s1.exited;
  let j = jobs(dir)[0]!;
  assert.equal(j.status, "processing", "job ditinggal di tengah proses"); assert.ok(j.lease_owner); assert.equal(checkCount(dir, id), 0, "belum ada hasil");
  assert.equal(sql<{ status: string }>(dir, "SELECT status FROM youth_registrations WHERE id = ?", id)[0]!.status, "menunggu-verifikasi", "pendaftaran tetap di antrean admin");

  const s2 = await startIn(dir);
  await until(() => jobs(dir)[0]?.status === "completed", 150_000, "job dipulihkan & selesai setelah restart");
  j = jobs(dir)[0]!;
  assert.equal(j.attempts, 2, "satu pengambilan oleh proses yang mati + satu pemulihan");
  assert.equal(checkCount(dir, id), 1, "hasil tepat sekali"); assert.equal(appliedCount(dir, id), 1);
  assert.equal(sql<{ n: number }>(dir, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'registration.check_job.recovered' AND entity_id = ?", id)[0]!.n, 1, "pemulihan tercatat di jejak audit");
  assert.match(s2.log(), /pemulihan job pemeriksaan saat start/);
  assert.equal(await stopGracefully(s2), 0);

  const s3 = await startIn(dir);
  await sleep(6000); // > sewa + interval polling
  assert.equal(await stopGracefully(s3), 0);
  j = jobs(dir)[0]!;
  assert.equal(j.status, "completed"); assert.equal(j.attempts, 2, "job selesai tidak diambil lagi"); assert.equal(checkCount(dir, id), 1);
  assert.deepEqual(errorLines(s2.log() + s3.log()), []);
});

test("SHUTDOWN (cukup waktu): SIGTERM/IPC saat SATU lalu BEBERAPA OCR aktif → server menunggu, hasil diterapkan, baru DB ditutup; exit 0 tanpa galat", async () => {
  for (const count of [1, 2]) {
    const dir = scenarioDir(`graceful-${count}`);
    const s = await startIn(dir, { SHUTDOWN_TIMEOUT_MS: "150000" });
    const ids: string[] = []; for (let i = 0; i < count; i++) ids.push(await register(s));
    await until(() => jobs(dir).filter((x) => x.status === "processing").length === count, 30_000, `${count} job aktif`);
    const t = Date.now(); const code = await stopGracefully(s);
    assert.equal(code, 0, s.log());
    assert.ok(Date.now() - t > 2000, "benar-benar menunggu OCR yang berjalan");
    for (const id of ids) { assert.equal(checkCount(dir, id), 1, "hasil ditulis sebelum DB ditutup"); assert.equal(appliedCount(dir, id), 1); }
    assert.deepEqual(jobs(dir).map((x) => x.status), Array(count).fill("completed"));
    const log = s.log();
    assert.match(log, /job pemeriksaan pendaftaran selesai/); assert.ok(log.indexOf("job pemeriksaan pendaftaran selesai") < log.lastIndexOf('"msg":"selesai"'), "job selesai SEBELUM shutdown selesai (DB ditutup)");
    assert.deepEqual(errorLines(log), []);
  }
});

test("SHUTDOWN (batas habis): beberapa OCR aktif, batas waktu pendek → sewa dilepas ke 'pending' (tetap tersimpan), tanpa hasil & tanpa galat → restart menyelesaikannya tanpa duplikasi", async () => {
  const dir = scenarioDir("deadline");
  const s = await startIn(dir, { SHUTDOWN_TIMEOUT_MS: "1000" });
  const ids = [await register(s), await register(s)];
  await until(() => jobs(dir).filter((x) => x.status === "processing").length === 2, 30_000, "2 job aktif");
  const t = Date.now(); const code = await stopGracefully(s, 30_000);
  assert.equal(code, 0, s.log()); assert.ok(Date.now() - t < 15_000, "tidak menunggu OCR sampai selesai");
  for (const j of jobs(dir)) { assert.equal(j.status, "pending"); assert.equal(j.lease_owner, null); assert.equal(j.attempts, 0, "shutdown bukan kegagalan"); }
  for (const id of ids) assert.equal(checkCount(dir, id), 0, "tidak ada hasil yang ditulis setelah dihentikan");
  assert.match(s.log(), /dilepas ke antrean/); assert.deepEqual(errorLines(s.log()), []);

  const s2 = await startIn(dir);
  await until(() => jobs(dir).every((x) => x.status === "completed"), 150_000, "job dilanjutkan setelah restart");
  for (const id of ids) { assert.equal(checkCount(dir, id), 1); assert.equal(appliedCount(dir, id), 1); }
  assert.deepEqual(jobs(dir).map((x) => x.attempts), [1, 1]);
  assert.equal(await stopGracefully(s2), 0); assert.deepEqual(errorLines(s2.log()), []);
});
