// Cakupan emergency stop: SETIAP rute mutasi yang terdaftar di router (bukan daftar manual), worker AI, retensi, dan CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { makeWorld, farmerFor, baseInput, jpeg, q, PW } from "./helpers";
import { startApi } from "./http-helper";
import { buildRouter } from "../src/app";
import { EMERGENCY_ALLOWED_MUTATIONS } from "../src/emergency";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { startWorker } from "../src/ai/queue";
import { runRetention } from "../src/retention";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stopDir = () => { const dir = mkdtempSync(join(tmpdir(), "ipit-es-")); return { dir, file: join(dir, "STOP") }; };

test("ES-ROUTES: saat darurat SEMUA rute mutasi → 503 EMERGENCY_STOP (kecuali allowlist eksplisit); allowlist hanya rute baca/sesi yang ada", async () => {
  const { dir, file } = stopDir(); writeFileSync(file, "uji");
  const w = await makeWorld({ env: { EMERGENCY_STOP_FILE: file } }); const api = await startApi(w);
  const routes = buildRouter(w.d).router.routes.filter((r) => r.method !== "GET" && r.method !== "HEAD");
  const keys = new Set(routes.map((r) => `${r.method} ${r.path}`));
  for (const a of EMERGENCY_ALLOWED_MUTATIONS) assert.ok(keys.has(a), `allowlist merujuk rute yang tidak ada: ${a}`);
  const rows: string[] = []; let blocked = 0;
  try {
    const t = await api.as("sa@t.id");
    for (const r of routes) {
      const path = r.path.replace(/:([a-zA-Z]+)/g, "x-uji");
      const res = await api.call(r.method, path, { token: t, body: {} });
      const allowed = EMERGENCY_ALLOWED_MUTATIONS.has(`${r.method} ${r.path}`);
      if (allowed) assert.notEqual(res.status, 503, `${r.method} ${r.path} seharusnya tetap tersedia`);
      else { assert.equal(res.status, 503, `${r.method} ${r.path} TIDAK diblokir (status ${res.status})`); assert.equal(res.json.code, "EMERGENCY_STOP"); blocked++; }
      rows.push(`${r.method} ${r.path} → ${res.status}${allowed ? " (allowlist)" : ""}`);
    }
    // Tanpa sesi pun mutasi diblokir 503 (dicek sebelum autentikasi; tidak membocorkan apakah rute butuh login).
    assert.equal((await api.call("POST", "/ipit/registrations", { body: {} })).status, 503);
    // Unggahan multipart ditolak SEBELUM isi dibaca.
    const fd = new FormData(); fd.set("file", new Blob([new Uint8Array(await jpeg(1))], { type: "image/jpeg" }), "a.jpg");
    assert.equal((await api.call("POST", "/ipit/land/x-uji/photos", { token: t, form: fd })).status, 503, "unggahan diblokir sebelum isi dibaca");
    // Loop di atas ikut memanggil POST /ipit/auth/logout (allowlist) sehingga sesi t dicabut — login ulang juga harus tetap bisa.
    const lg = await api.call("POST", "/ipit/auth/token", { body: { email: "sa@t.id", password: PW } }); assert.equal(lg.status, 200, "login tetap saat darurat");
    const t2 = lg.json.token as string;
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t2 })).status, 200, "login & baca tetap");
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
  assert.equal(blocked, routes.length - EMERGENCY_ALLOWED_MUTATIONS.size);
  if (process.env.EMIT_ES_MATRIX) writeFileSync(process.env.EMIT_ES_MATRIX, rows.join("\n"));
});

test("ES-WORKER: worker AI tidak memproses antrean selama darurat; lanjut setelah dimatikan", async () => {
  const { dir, file } = stopDir();
  const w = await makeWorld({ env: { EMERGENCY_STOP_FILE: file } }); const s = farmerFor(w, w.c1, 2);
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  const v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(2), name: "a.jpg", claimedMime: "image/jpeg" }, "att-es-worker-0001")).version;
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1);
  const queued = () => q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM ai_jobs WHERE report_id = ? AND status = 'queued'", r.id)!.n;
  const before = queued(); assert.ok(before > 0, "ada pekerjaan AI antre");
  writeFileSync(file, "uji"); await wait(2100);
  const stop = startWorker(w.d, 50);
  try {
    await wait(400); assert.equal(queued(), before, "tidak ada pekerjaan diproses selama darurat");
    rmSync(file); await wait(2300); assert.ok(queued() < before, "diproses setelah darurat dimatikan");
  } finally { stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("ES-RETENTION: retensi --execute ditolak selama darurat (dry-run tetap)", async () => {
  const { dir, file } = stopDir(); writeFileSync(file, "uji");
  const w = await makeWorld({ env: { EMERGENCY_STOP_FILE: file } });
  try {
    await assert.rejects(runRetention(w.d, { execute: true, actor: "cli:uji" }), /mode darurat/);
    assert.equal((await runRetention(w.d, { execute: false, actor: "cli:uji" })).mode, "dry-run");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("ES-CLI: mfa-reset, retention --execute, rollback ditolak (exit 3) selama darurat; legal hold tetap bisa (protektif)", async () => {
  const { dir, file } = stopDir(); writeFileSync(file, "uji"); const k = Buffer.alloc(32, 5).toString("base64");
  const env = { ...process.env, NODE_ENV: "development", DATABASE_PATH: join(dir, "db.sqlite"), DATA_DIR: join(dir, "files"), AI_PROVIDER: "none", NIK_ENC_KEY: k, HMAC_KEY: k, DATA_ENC_KEYS: `t:${k}`, EMERGENCY_STOP_FILE: file };
  const run = (...a: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: join(import.meta.dirname, ".."), env, encoding: "utf8" });
  try {
    assert.equal(run("mfa-reset", "--email", "x@t.id", "--reason", "Perangkat hilang (sintetis)").status, 3);
    assert.equal(run("retention", "--execute").status, 3);
    assert.equal(run("rollback", "--yes-delete-data").status, 3);
    const hold = run("legal-hold-place", "--scope", "farmer", "--scope-id", "f-uji", "--reason", "Sengketa sintetis saat darurat");
    assert.equal(hold.status, 0, hold.stderr); assert.match(hold.stdout, /holdId/);
    assert.ok(existsSync(file));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
