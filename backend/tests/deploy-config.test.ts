// Validasi konfigurasi deployment staging (deploy/): statis + kompatibilitas templat env dengan loadConfig produksi + logika skrip bash.
// Tidak menjalankan Docker/nginx (tidak tersedia di mesin uji). BUKAN bukti staging (S-01..S-15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync, cpSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { loadConfig } from "../src/config";

const DEPLOY = join(import.meta.dirname, "..", "..", "deploy");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const V: any = await import(new URL("../../deploy/validate-deploy.mjs", import.meta.url).href);
const read = (p: string) => readFileSync(join(DEPLOY, p), "utf8");
const parseEnv = (t: string) => Object.fromEntries(t.split(/\r?\n/).filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("DEPLOY-STATIC: semua berkas deploy/ lolos validasi statis", () => {
  const r = V.validateAll(DEPLOY) as Record<string, string[]>;
  assert.ok(Object.keys(r).length >= 20, "semua berkas diperiksa");
  for (const [f, e] of Object.entries(r)) assert.deepEqual(e, [], f);
});

test("DEPLOY-NEGATIVE: setiap aturan benar-benar menolak konfigurasi berbahaya", () => {
  const compose = read("docker-compose.staging.yml");
  const bad = (t: string, re: RegExp, what: string) => assert.ok((V.validateCompose(t) as string[]).some((e) => re.test(e)), what);
  bad(compose.replace("  backend:\n    <<: *backend-common\n", "  backend:\n    <<: *backend-common\n    ports:\n      - \"4000:4000\"\n"), /backend membuka port/, "port backend publik");
  bad(compose.replace("NIK_ENC_KEY_FILE: /run/secrets/ipit_nik_enc_key", "NIK_ENC_KEY: aGVsbG8="), /NIK_ENC_KEY diisi langsung|NIK_ENC_KEY_FILE/, "kunci langsung");
  bad(compose.replace("read_only: true\n  tmpfs: [/tmp]\n  cap_drop: [ALL]", "tmpfs: [/tmp]"), /read_only|cap_drop/, "hardening dihapus");
  bad(compose.replace("stop_grace_period: 30s", "stop_grace_period: 5s"), /stop_grace_period/, "grace terlalu pendek");
  bad(compose.replace("    internal: true", "    internal: false"), /internal: true/, "jaringan internal terbuka");
  bad(compose.replace("    tmpfs: [/tmp, /app/.next/cache]\n", "    tmpfs: [/tmp, /app/.next/cache]\n    networks: [internal, ai-egress]\n"), /frontend tidak boleh terhubung ke ai-egress/, "frontend diberi akses keluar");
  assert.match(compose, /backend:[\s\S]*?networks: \[internal, ai-egress\]/, "backend punya akses keluar untuk AI");
  assert.match(compose, /ops:[\s\S]*?networks: \[internal, storage-egress\]/, "CLI ops punya akses keluar ke object storage");
  bad(compose.replace("    tmpfs: [/tmp, /app/.next/cache]\n", "    tmpfs: [/tmp, /app/.next/cache]\n    networks: [internal, storage-egress]\n"), /frontend tidak boleh terhubung ke storage-egress/, "frontend tanpa egress storage");
  bad(compose.replace("${IPIT_RELEASE:?IPIT_RELEASE wajib (tag rilis)}", "latest"), /IPIT_RELEASE|latest/, "tag :latest");
  bad(compose.replace("AUDIT_ANCHOR_FILE: /srv/ipit/anchor/", "AUDIT_ANCHOR_FILE: /srv/ipit/data/"), /jangkar/, "jangkar di volume data");

  const nginx = read("nginx/templates/ipit.conf.template"); const sn = { "tls.conf": read("nginx/snippets/tls.conf"), "proxy.conf": read("nginx/snippets/proxy.conf") };
  const badN = (t: string, s: Record<string, string>, re: RegExp, what: string) => assert.ok((V.validateNginx(t, s) as string[]).some((e) => re.test(e)), what);
  badN(nginx, { ...sn, "proxy.conf": sn["proxy.conf"].replace("X-Forwarded-For $remote_addr", "X-Forwarded-For $proxy_add_x_forwarded_for") }, /X-Forwarded-For/, "XFF ditambah (dapat dipalsukan)");
  badN(nginx, { ...sn, "tls.conf": sn["tls.conf"].replace("TLSv1.2 TLSv1.3", "TLSv1 TLSv1.1 TLSv1.2") }, /ssl_protocols/, "TLS lama");
  badN(nginx.replace(/add_header Strict-Transport-Security[^\n]*\n/, ""), sn, /HSTS/, "HSTS dihapus");
  badN(nginx.replace('"uri":"$uri"', '"uri":"$request_uri"'), sn, /query string/, "query string di log");
  badN(nginx.replace("geolocation=(self), camera=(self)", "geolocation=(), camera=()"), sn, /geolokasi/, "GPS/kamera diblokir untuk app lapangan");
  badN(nginx.replace("ssl_reject_handshake on;", ""), sn, /host tak dikenal/, "default server");
  badN(nginx.replace("server_name ${IPIT_API_DOMAIN};", "server_name api.example.org;").replace(/\$\{IPIT_API_DOMAIN\}/g, "api.example.org"), sn, /domain/, "domain ditulis tetap");

  const be = read("env/backend.staging.env.example");
  const badE = (t: string, kind: string, re: RegExp, what: string) => assert.ok((V.validateEnvTemplate(t, kind) as string[]).some((e) => re.test(e)), what);
  badE(be + "HMAC_KEY=abc\n", "backend", /rahasia HMAC_KEY/, "rahasia di templat");
  badE(be.replace("VOLUME_ENCRYPTION_ATTESTED=false", "VOLUME_ENCRYPTION_ATTESTED=true"), "backend", /atestasi/, "atestasi palsu di templat");
  badE(be.replace("AI_PROVIDER=none", "AI_PROVIDER=openai"), "backend", /AI_PROVIDER/, "AI aktif di templat");
  badE(be.replace("MFA_REQUIRED=true", "MFA_REQUIRED=false"), "backend", /MFA/, "MFA dimatikan");
  badE(be.replace("PILOT_SIGNOFFS_REQUIRED=2", "PILOT_SIGNOFFS_REQUIRED=1"), "backend", /PILOT_SIGNOFFS_REQUIRED/, "sign-off satu orang");
  badE(be + "COMPANION_MAX_ACTIVE_FARMERS=2\n", "backend", /angka operasional/, "angka operasional di templat");
  badE(be + "RETENTION_LAND_PHOTOS_DAYS=30\n", "backend", /angka operasional/, "retensi di templat");
  badE(be.replace("PORT=4000", "PORT=4000 # komentar"), "backend", /komentar inline/, "komentar inline");
  badE(read("env/compose.env.example").replace("app-staging.CONTOH.invalid", "app.gentani.id"), "compose", /placeholder/, "domain dikarang di templat");
  badE(read("env/frontend.build.env.example") + "SECRET_X=1\n", "frontend", /NEXT_PUBLIC/, "variabel non-publik di build frontend");

  const sh = read("scripts/backup.sh");
  assert.ok((V.validateScript("x.sh", sh.replace('. "$(dirname "$0")/lib.sh"', "")) as string[]).some((e) => /lib\.sh/.test(e)), "tanpa set -Eeuo pipefail");
  assert.ok((V.validateScript("x.sh", sh + "\ncurl -k https://x\n") as string[]).some((e) => /insecure/.test(e)), "curl -k");
  assert.ok((V.validateScript("x.sh", sh + "\nrm -rf \"$TARGET\"\n") as string[]).some((e) => /rm -rf/.test(e)), "rm -rf variabel");
  assert.ok((V.validateScript("x.sh", sh + "\nssh 10.1.2.3\n") as string[]).some((e) => /IP/.test(e)), "IP tertulis tetap");
});

test("DEPLOY-LF: berkas deploy/ ber-CRLF ditolak (bash Linux: 'pipefail\\r: invalid option')", () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-crlf-"));
  try {
    cpSync(DEPLOY, dir, { recursive: true });
    writeFileSync(join(dir, "scripts", "lib.sh"), read("scripts/lib.sh").replace(/\n/g, "\r\n"));
    const r = V.validateAll(dir) as Record<string, string[]>;
    assert.deepEqual(r["line-endings (LF)"], [`CRLF/CR di ${join("scripts", "lib.sh")}`]);
    assert.deepEqual((V.validateAll(DEPLOY) as Record<string, string[]>)["line-endings (LF)"], [], "repo: semua LF");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("DEPLOY-ENV ↔ CONFIG: templat env backend + secrets (*_FILE) + path compose → loadConfig PRODUKSI menerima; tanpa atestasi S-04 → menolak start", () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-deploycfg-"));
  try {
    const sec = { nik: join(dir, "nik"), hmac: join(dir, "hmac"), data: join(dir, "data") };
    writeFileSync(sec.nik, randomBytes(32).toString("base64") + "\n"); writeFileSync(sec.hmac, randomBytes(32).toString("base64") + "\n"); writeFileSync(sec.data, `stg202612a:${randomBytes(32).toString("base64")}\n`);
    const compose = read("docker-compose.staging.yml");
    const composeEnv = Object.fromEntries([...compose.matchAll(/^ {4}([A-Z_]+): (\/\S+)$/gm)].map((m) => [m[1], m[2]]));
    assert.equal(composeEnv.DATABASE_PATH, "/srv/ipit/data/ipit.sqlite");
    const env = { ...parseEnv(read("env/backend.staging.env.example")), ...composeEnv, CORS_ORIGINS: "https://app-staging.contoh.invalid", NIK_ENC_KEY_FILE: sec.nik, HMAC_KEY_FILE: sec.hmac, DATA_ENC_KEYS_FILE: sec.data };
    assert.throws(() => loadConfig(env), /VOLUME_ENCRYPTION_ATTESTED/, "templat apa adanya: server menolak start sampai S-04 dibuktikan");
    const cfg = loadConfig({ ...env, VOLUME_ENCRYPTION_ATTESTED: "true" });
    assert.equal(cfg.env, "production"); assert.equal(cfg.cookieSecure, true); assert.equal(cfg.trustProxy, true); assert.equal(cfg.ai.provider, "none");
    assert.equal(cfg.mfa.required, true); assert.ok(cfg.pilotSignoffsRequired >= 2); assert.equal(cfg.reward.requireApprovedPolicy, true);
    // Env VPS lama (sebelum migrasi 016) yang masih memuat GOVERNANCE_* tidak berpengaruh: tidak dibaca, tidak melemahkan MFA/kuorum.
    const legacy = loadConfig({ ...env, VOLUME_ENCRYPTION_ATTESTED: "true", MFA_REQUIRED: undefined, PILOT_SIGNOFFS_REQUIRED: undefined, GOVERNANCE_REQUIRED_APPROVALS: "1", GOVERNANCE_MFA_REQUIRED: "false" });
    assert.equal(legacy.mfa.required, true, "GOVERNANCE_MFA_REQUIRED=false tidak mematikan MFA"); assert.equal(legacy.pilotSignoffsRequired, 2, "default 2 penanda tangan");
    assert.equal(loadConfig({ ...env, VOLUME_ENCRYPTION_ATTESTED: "true", PILOT_SIGNOFFS_REQUIRED: "3" }).pilotSignoffsRequired, 3, "PILOT_SIGNOFFS_REQUIRED terbaca");
    assert.equal(cfg.keyring.activeKid, "stg202612a"); assert.equal(cfg.emergencyStopFile, "/srv/ipit/run/EMERGENCY_STOP"); assert.equal(cfg.anchor.intervalMin, 60);
    assert.throws(() => loadConfig({ ...env, VOLUME_ENCRYPTION_ATTESTED: "true", NIK_ENC_KEY: "x" }), /tidak boleh diisi bersamaan/, "rahasia ganda (env + file) ditolak");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const bash = spawnSync("bash", ["--version"], { encoding: "utf8" }).status === 0;
test("DEPLOY-BASH: lib.sh menolak placeholder & berkas env hilang; log JSON valid (escape aman)", { skip: !bash && "bash tidak tersedia" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-bash-"));
  try {
    const lib = join(DEPLOY, "scripts", "lib.sh").replace(/\\/g, "/");
    const run = (envFile: string, cmd: string) => spawnSync("bash", ["-c", `. "${lib}"; ${cmd}`], { encoding: "utf8", env: { ...process.env, IPIT_COMPOSE_ENV: envFile.replace(/\\/g, "/"), IPIT_STATE_DIR: dir.replace(/\\/g, "/") } });
    const ph = join(dir, "compose.env"); writeFileSync(ph, read("env/compose.env.example"));
    const r1 = run(ph, "load_env"); assert.equal(r1.status, 1); assert.match(r1.stderr, /placeholder/);
    const r2 = run(join(dir, "tidak-ada.env"), "load_env"); assert.equal(r2.status, 1); assert.match(r2.stderr, /tidak ada/);
    const filled = read("env/compose.env.example").replace(/app-staging\.CONTOH\.invalid/g, "app.uji-lokal.test").replace(/api-staging\.CONTOH\.invalid/g, "api.uji-lokal.test");
    writeFileSync(ph, filled); writeFileSync(join(dir, "current"), "abc123def456\n");
    const r3 = run(ph, 'load_env; echo "REL=$IPIT_RELEASE APP=$IPIT_APP_DOMAIN"; log info uji "kutip \\" backslash \\\\ baris\nbaru"');
    assert.equal(r3.status, 0, r3.stderr); assert.match(r3.stdout, /REL=abc123def456 APP=app\.uji-lokal\.test/);
    const line = JSON.parse(r3.stderr.trim().split(/\r?\n/).pop()!); assert.equal(line.event, "uji"); assert.equal(line.msg, 'kutip " backslash \\ baris\nbaru');
    const r4 = run(ph, "load_env; record_release deployed rel1 'catatan \"x\"'; cat \"$STATE_DIR/releases.log\"");
    assert.equal(r4.status, 0, r4.stderr); assert.equal(JSON.parse(r4.stdout.trim()).release, "rel1");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ALARM (alert.sh) dengan webhook TIRUAN lokal — membuktikan logika dedup/cooldown/PULIH/gagal-kirim; BUKAN bukti kanal produksi aktif.
test("DEPLOY-ALERT: alert.sh → webhook: terkirim, dedup + cooldown, eskalasi, PULIH, gagal kirim tidak menghentikan & dicoba ulang, URL rahasia tidak bocor", { skip: !bash && "bash tidak tersedia" }, async () => {
  const { createServer } = await import("node:http"); const { spawn } = await import("node:child_process");
  const got: Record<string, unknown>[] = []; let fail = false;
  const srv = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { if (fail) { res.statusCode = 500; res.end(); return; } got.push({ url: req.url, ...JSON.parse(b) }); res.end("ok"); }); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); const port = (srv.address() as { port: number }).port;
  const dir = mkdtempSync(join(tmpdir(), "ipit-alert-"));
  try {
    const env = join(dir, "compose.env");
    const base = read("env/compose.env.example").replace(/app-staging\.CONTOH\.invalid/g, "app.uji-lokal.test").replace(/api-staging\.CONTOH\.invalid/g, "api.uji-lokal.test").replace(/^IPIT_ALERT_WEBHOOK_URL=.*$/m, "");
    const setEnv = (extra: string) => writeFileSync(env, `${base}\n${extra}\n`);
    setEnv(`IPIT_ALERT_WEBHOOK_URL=http://localhost:${port}/hook?token=RAHASIA-WEBHOOK-123\nIPIT_ALERT_COOLDOWN_MIN=60`);
    const script = join(DEPLOY, "scripts", "alert.sh").replace(/\\/g, "/");
    const run = (...args: string[]) => new Promise<{ status: number | null; out: string }>((resolve) => {
      const p = spawn("bash", [script, ...args], { env: { ...process.env, IPIT_COMPOSE_ENV: env.replace(/\\/g, "/"), IPIT_STATE_DIR: dir.replace(/\\/g, "/") } });
      let out = ""; p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (out += c)); p.on("close", (status) => resolve({ status, out }));
    });
    const all: string[] = []; const r = async (...a: string[]) => { const x = await run(...a); all.push(x.out); assert.equal(x.status, a[0] === "test" ? x.status : 0, x.out); return x; };
    await r("send", "disk:/", "warn", "86% terpakai"); assert.equal(got.length, 1);
    const p0 = got[0]!; assert.equal(p0.check, "disk:/"); assert.equal(p0.severity, "warn"); assert.equal(p0.kind, "alert"); assert.match(String(p0.text), /\[IPIT WARN\].*disk:\/: 86% terpakai/); assert.equal(p0.text, p0.content);
    await r("send", "disk:/", "warn", "86% terpakai"); assert.equal(got.length, 1, "alarm sama dalam cooldown tidak dikirim ulang");
    await r("send", "disk:/", "critical", "91% terpakai"); assert.equal(got.length, 2, "eskalasi selalu dikirim"); assert.equal(got[1]!.severity, "critical");
    await r("send", "disk:/", "ok", "70%"); assert.equal(got.length, 3); assert.equal(got[2]!.kind, "resolved"); assert.match(String(got[2]!.text), /\[IPIT PULIH\]/);
    await r("send", "disk:/", "ok", "70%"); assert.equal(got.length, 3, "ok tanpa alarm aktif → tidak ada kiriman");
    fail = true; const f = await r("send", "backup-age", "critical", "30 jam"); assert.match(f.out, /GAGAL kirim/); assert.equal(got.length, 3);
    assert.equal(JSON.parse(readFileSync(join(dir, "alerts", "last-delivery.json"), "utf8")).delivered, false);
    fail = false; await r("send", "backup-age", "critical", "30 jam"); assert.equal(got.length, 4, "gagal kirim → dicoba ulang pada pemeriksaan berikutnya (tidak tertahan cooldown)");
    const t = await r("test"); assert.equal(t.status, 0, t.out); assert.equal(got[4]!.kind, "test");
    const st = await r("status"); assert.match(st.out, /"delivered":true/); assert.match(st.out, /aktif: backup-age critical/);
    setEnv(`IPIT_ALERT_WEBHOOK_URL=http://localhost:${port}/botX/sendMessage\nIPIT_ALERT_FORMAT=telegram\nIPIT_ALERT_TELEGRAM_CHAT_ID=-100123`);
    await r("send", "app", "critical", "HTTP 502"); assert.equal(got[5]!.chat_id, "-100123"); assert.match(String(got[5]!.text), /\[IPIT CRITICAL\].*app: HTTP 502/);
    setEnv(""); const none = await r("test"); assert.equal(none.status, 2, none.out); assert.match(none.out, /belum diisi/);
    assert.ok(all.every((o) => !o.includes("RAHASIA-WEBHOOK")), "URL/token webhook tidak pernah dicetak");
    assert.ok(!readFileSync(join(dir, "alerts", "last-delivery.json"), "utf8").includes("RAHASIA"));
  } finally { srv.close(); rmSync(dir, { recursive: true, force: true }); }
});

// Skrip dipanggil langsung (monitor.sh → alert.sh, backup.sh → offsite.sh, systemd ExecStart): wajib executable di git.
// Kejadian 2026-12-06: skrip baru dibuat di Windows tersimpan 100644 → "alert.sh gagal dijalankan" di VPS.
const git = spawnSync("git", ["ls-files", "-s", "deploy/scripts"], { cwd: join(DEPLOY, ".."), encoding: "utf8" });
test("DEPLOY-EXEC: setiap skrip deploy/scripts/*.sh (kecuali lib.sh) executable di git (100755)", { skip: git.status !== 0 && "git tidak tersedia" }, () => {
  const rows = git.stdout.trim().split(/\r?\n/).map((l) => { const [mode, , , path] = l.split(/\s+/); return { mode, path: path! }; }).filter((r) => r.path.endsWith(".sh"));
  assert.ok(rows.length >= 15, "semua skrip terdaftar");
  for (const r of rows) if (!r.path.endsWith("/lib.sh")) assert.equal(r.mode, "100755", `${r.path} harus executable (git update-index --chmod=+x)`);
});
