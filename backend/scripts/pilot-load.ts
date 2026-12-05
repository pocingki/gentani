/**
 * UJI BEBAN PILOT (data SINTETIS): N pendamping virtual dari SATU IP (skenario NAT/Wi-Fi bersama) menjalankan alur lapangan lengkap
 * secara bersamaan terhadap server backend NYATA (proses terpisah, SQLite di disk, berkas terenkripsi, AI_PROVIDER=none, batas laju BAWAAN).
 *   tsx scripts/pilot-load.ts [--companions 30] [--rounds 1] [--reviewers 3] [--out hasil.json] [--keep]
 * Alur per pendamping: login → buat petani (payload wizard) → buka layar (cari/detail/dashboard) → lahan → survei poligon → foto lahan →
 * unit usaha → laporan aktivitas → unggah foto bukti → kirim. Reviewer membuka antrean & detail secara paralel.
 * Keterbatasan: satu mesin (klien & server berbagi CPU), jaringan loopback (tanpa latensi seluler), bukan uji perangkat lapangan.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { openDb, migrate } from "../src/db";
import { createUser } from "../src/auth";

const args = process.argv.slice(2);
const opt = (k: string, d: number) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const N = opt("--companions", 30), ROUNDS = opt("--rounds", 1), REVIEWERS = opt("--reviewers", 3);
const outI = args.indexOf("--out"); const keep = args.includes("--keep");
const sharp = createRequire(import.meta.url)("sharp") as (...a: unknown[]) => { jpeg: (o: unknown) => { toBuffer: () => Promise<Buffer> } };
const PW = "Beban-Sintetis-12345!"; const PROV = "Provinsi Beban"; const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;

async function jpeg(seed: number) {
  const size = 256, px = Buffer.alloc(size * size * 3); let st = (seed * 2654435761) >>> 0;
  for (let i = 0; i < px.length; i += 48) { st = (st * 1664525 + 1013904223) >>> 0; for (let k = 0; k < 48 && i + k < px.length; k++) px[i + k] = (st >>> (8 * (k % 3))) & 255; }
  return sharp(px, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 80 }).toBuffer();
}

const lat: Record<string, number[]> = {}; const statuses: Record<string, number> = {}; const failures: string[] = [];
async function call(step: string, method: string, path: string, o: { token?: string; json?: unknown; form?: FormData; headers?: Record<string, string> } = {}) {
  const h: Record<string, string> = { ...(o.headers ?? {}) }; if (o.token) h.authorization = `Bearer ${o.token}`;
  let body: string | FormData | undefined; if (o.form) body = o.form; else if (o.json !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(o.json); }
  const t = performance.now(); let res: Response;
  try { res = await fetch(BASE + path, { method, headers: h, body }); } catch (e) { failures.push(`${step}: jaringan ${(e as Error).message}`); statuses["network"] = (statuses["network"] ?? 0) + 1; return { status: 0, json: null as any }; }
  const txt = await res.text(); (lat[step] ??= []).push(performance.now() - t);
  statuses[String(res.status)] = (statuses[String(res.status)] ?? 0) + 1;
  let json: any = null; try { json = txt ? JSON.parse(txt) : null; } catch { /* bukan JSON */ }
  if (res.status >= 400) failures.push(`${step}: ${res.status} ${json?.code ?? ""} ${String(json?.message ?? "").slice(0, 80)}`);
  return { status: res.status, json };
}

async function companion(i: number, round: number) {
  const tok = (await call("login", "POST", "/ipit/auth/token", { json: { email: `beban${i}@sintetis.invalid`, password: PW } })).json?.token as string | undefined;
  if (!tok) return;
  const nik = `7777${String(round).padStart(2, "0")}${String(i).padStart(10, "0")}`;
  const screen = async () => { await call("layar.sesi", "GET", "/ipit/auth/session", { token: tok }); await call("layar.dashboard", "GET", "/ipit/dashboard/overview", { token: tok }); await call("layar.notifikasi", "GET", "/ipit/notifications/unread-count", { token: tok }); };
  await screen();
  const f = (await call("petani.buat", "POST", "/ipit/farmers", { token: tok, headers: { "Idempotency-Key": `f-${round}-${i}` }, json: {
    fullName: `Petani Beban ${round}-${i}`, nik, birthDate: "1980-01-01", gender: "L", phone: "081200000000", email: "", occupation: "Petani",
    address: { provinceName: PROV, regencyName: "Kabupaten Beban", districtName: "Kecamatan Beban", villageName: "Desa Beban", address: "Jl. Sintetis", postalCode: "" },
    sectors: ["pertanian"], mainSector: "pertanian", consent: { informed: true, given: true, consentDate: "2026-11-01", method: "tertulis", methodNote: null, textVersion: "draft-0.1" } } })).json;
  if (!f?.id) return;
  await screen();
  await call("petani.cari", "POST", "/ipit/farmers/search", { token: tok, json: { query: "Beban", page: 1, pageSize: 20 } });
  await call("petani.detail", "GET", `/ipit/farmers/${f.id}`, { token: tok });
  await call("petani.riwayat", "GET", `/ipit/farmers/${f.id}/history`, { token: tok });
  const land = (await call("lahan.buat", "POST", "/ipit/land", { token: tok, headers: { "Idempotency-Key": `l-${round}-${i}` }, json: { farmerId: f.id, name: `Sawah Beban ${i}`,
    location: { provinceName: PROV, regencyName: "Kabupaten Beban", districtName: "Kecamatan Beban", villageName: "Desa Beban", detail: "" }, usages: ["sawah"], mainUsage: "sawah",
    commodity: "Padi", tenure: "milik-sendiri", tenureNote: "", hasFormalTitle: null, accessConditions: "", notes: "" } })).json;
  if (!land?.id) return;
  const x = 107 + (i % 50) * 0.01, y = -7 - round * 0.01 - Math.floor(i / 50) * 0.01;
  const ring = [[x, y], [x + 0.001, y], [x + 0.001, y + 0.001], [x, y + 0.001], [x, y]];
  await call("lahan.survei_mulai", "POST", `/ipit/land/${land.id}/survey/start`, { token: tok });
  await call("lahan.survei_kirim", "POST", `/ipit/land/${land.id}/survey/submit`, { token: tok, headers: { "Idempotency-Key": `s-${round}-${i}` }, json: {
    draftId: `d-${round}-${i}`, baseRevision: 0, geometry: { type: "Polygon", coordinates: [ring] }, method: "gps-keliling", surveyedAt: new Date().toISOString(), lowAccuracyAcknowledged: true, reason: "", photos: [],
    vertices: ring.slice(0, 4).map(([lng, lat2]) => ({ lng, lat: lat2, accuracyM: 4, recordedAt: new Date().toISOString(), lowAccuracy: false })) } });
  const pf = new FormData(); pf.set("file", new Blob([new Uint8Array(await jpeg(round * 10_000 + i))], { type: "image/jpeg" }), "batas.jpg"); pf.set("metadata", JSON.stringify({ id: `p-${round}-${i}`, category: "batas-1" }));
  await call("lahan.foto", "POST", `/ipit/land/${land.id}/photos`, { token: tok, form: pf });
  await call("lahan.detail", "GET", `/ipit/land/${land.id}`, { token: tok });
  const unit = (await call("unit.buat", "POST", "/ipit/business-units", { token: tok, headers: { "Idempotency-Key": `u-${round}-${i}` }, json: { farmerId: f.id, name: `Unit Beban ${round}-${i}`, description: "", sector: "pertanian",
    businessType: "Budidaya padi", startYear: 2024, operationalStatus: "aktif", location: { provinceName: PROV, regencyName: "Kabupaten Beban", districtName: "", villageName: "", address: "" }, coordinates: null,
    infrastructure: { inputs: "", infrastructure: "", equipment: "", conditionNotes: "" }, productionCapacity: null, productionCapacityUnit: "", notes: "", landParcelIds: [land.id] } })).json;
  await screen();
  const rep = (await call("laporan.buat", "POST", "/ipit/activity-reports", { token: tok, json: { farmerId: f.id, type: "pendampingan-budidaya", date: new Date().toISOString().slice(0, 10), startTime: "08:00", endTime: "09:30",
    title: `Pendampingan budidaya ${round}-${i}`, description: "Pendampingan teknik budidaya padi, pengecekan pertumbuhan tanaman dan pengaturan air di lahan petani (data sintetis uji beban).",
    provinceName: PROV, regencyName: "Kabupaten Beban", landParcelId: land.id, businessUnitId: unit?.id ?? null, commodityId: null, cycleId: null, coordinates: { lat: y + 0.0005, lng: x + 0.0005, accuracyM: 4 }, outcome: "Petani memahami jadwal pengairan.", followUp: "" } })).json;
  if (!rep?.id) return;
  const af = new FormData(); const img = await jpeg(round * 10_000 + i + 5000);
  af.set("file", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "bukti.jpg"); af.set("metadata", JSON.stringify({ id: `att-beban-${round}-${i}`, fileName: "bukti.jpg", mimeType: "image/jpeg", sizeBytes: img.length,
    capture: { source: "camera", lat: y + 0.0005, lng: x + 0.0005, accuracyM: 4, capturedAt: new Date().toISOString() } })); // bukti lapangan: jepretan kamera aplikasi di dalam lahan
  const up = (await call("laporan.unggah", "POST", `/ipit/activity-reports/${rep.id}/attachments`, { token: tok, form: af })).json;
  await call("laporan.kirim", "POST", `/ipit/activity-reports/${rep.id}/submit`, { token: tok, headers: { "Idempotency-Key": `r-${round}-${i}` }, json: { expectedVersion: up?.version ?? rep.version } });
  await call("laporan.daftar", "POST", "/ipit/activity-reports/search", { token: tok, json: {} });
}

async function reviewer(i: number, stop: () => boolean) {
  const tok = (await call("login", "POST", "/ipit/auth/token", { json: { email: `reviewer-beban${i}@sintetis.invalid`, password: PW } })).json?.token as string | undefined;
  if (!tok) return;
  while (!stop()) {
    const qd = (await call("tinjau.antrean", "GET", "/ipit/review/queue", { token: tok })).json;
    const first = qd?.items?.[i % Math.max(1, qd.items.length)];
    if (first) await call("tinjau.detail", "GET", `/ipit/review/reports/${first.id}`, { token: tok });
    await call("tinjau.dashboard", "GET", "/ipit/dashboard/operations", { token: tok });
    await new Promise((r) => setTimeout(r, 500));
  }
}

const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! : 0; };

const dir = mkdtempSync(join(tmpdir(), "ipit-load-"));
const env = { ...process.env, NODE_ENV: "development", PORT: String(PORT), DATABASE_PATH: join(dir, "ipit.sqlite"), DATA_DIR: join(dir, "files"), AI_PROVIDER: "none",
  NIK_ENC_KEY: Buffer.alloc(32, 11).toString("base64"), HMAC_KEY: Buffer.alloc(32, 12).toString("base64"), DATA_ENC_KEYS: `beban:${Buffer.alloc(32, 13).toString("base64")}`,
  CONSENT_NOTICE_VERSION: "draft-0.1", CORS_ORIGINS: "", RATE_API_PER_MIN: "", RATE_API_PER_USER_PER_MIN: "", RATE_API_PER_IP_CEILING_PER_MIN: "", RATE_LOGIN_PER_MIN: "" };
for (const k of ["RATE_API_PER_MIN", "RATE_API_PER_USER_PER_MIN", "RATE_API_PER_IP_CEILING_PER_MIN", "RATE_LOGIN_PER_MIN"]) delete (env as Record<string, string | undefined>)[k]; // batas laju BAWAAN
{
  const db = openDb(env.DATABASE_PATH); migrate(db); const now = new Date();
  for (let i = 0; i < N; i++) await createUser(db, { email: `beban${i}@sintetis.invalid`, name: `Pendamping Beban ${i}`, password: PW, role: "youth_companion", province: PROV }, now);
  for (let i = 0; i < REVIEWERS; i++) await createUser(db, { email: `reviewer-beban${i}@sintetis.invalid`, name: `Reviewer Beban ${i}`, password: PW, role: "reviewer", province: PROV, reviewLimitIdr: 0 }, now);
  db.close();
}
const srv = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: join(import.meta.dirname, ".."), env, stdio: ["ignore", "pipe", "pipe"] });
let srvErr = ""; srv.stderr.on("data", (b) => { srvErr += b; });
for (let t = 0; t < 100; t++) { try { if ((await fetch(`${BASE}/ipit/health`)).ok) break; } catch { /* belum siap */ } await new Promise((r) => setTimeout(r, 200)); }
const mem0 = Number((await (await fetch(`${BASE}/ipit/health`)).json()).status === "ok");
const t0 = performance.now(); let done = false;
const revs = Array.from({ length: REVIEWERS }, (_, i) => reviewer(i, () => done));
for (let r = 0; r < ROUNDS; r++) await Promise.all(Array.from({ length: N }, (_, i) => companion(i, r)));
done = true; await Promise.all(revs);
const secs = (performance.now() - t0) / 1000;
srv.kill(); await new Promise((r) => srv.once("exit", r));
if (!keep) rmSync(dir, { recursive: true, force: true });

const steps = Object.entries(lat).map(([k, v]) => ({ step: k, n: v.length, p50: Math.round(pct(v, 50)), p95: Math.round(pct(v, 95)), max: Math.round(Math.max(...v)) })).sort((a, b) => b.p95 - a.p95);
const total = Object.values(statuses).reduce((a, b) => a + b, 0);
const result = { at: new Date().toISOString(), companions: N, rounds: ROUNDS, reviewers: REVIEWERS, sameIp: true, rateLimits: "bawaan", durationSec: Math.round(secs * 10) / 10,
  requests: total, rps: Math.round(total / secs), statuses, rateLimited: statuses["429"] ?? 0, errors5xx: Object.entries(statuses).filter(([s]) => s.startsWith("5")).reduce((a, [, n]) => a + n, 0),
  failuresSample: [...new Set(failures)].slice(0, 15), steps, serverErrors: srvErr.split("\n").filter((l) => l.includes("[server-error]")).slice(0, 5), healthOk: mem0 === 1 };
console.log(JSON.stringify({ ...result, steps: undefined }, null, 2));
console.table(steps);
if (outI >= 0) writeFileSync(args[outI + 1]!, JSON.stringify(result, null, 2));
const ok = result.rateLimited === 0 && result.errors5xx === 0 && failures.length === 0;
console.log(ok ? "BEBAN LULUS: tanpa 429, tanpa 5xx, tanpa kegagalan alur." : "BEBAN GAGAL: lihat failuresSample/statuses.");
process.exit(ok ? 0 : 1);
