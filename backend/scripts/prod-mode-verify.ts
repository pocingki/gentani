/**
 * VERIFIKASI MODE PRODUKSI LOKAL (BUKAN STAGING) — data SINTETIS, direktori sementara, localhost.
 *   tsx scripts/prod-mode-verify.ts [--out hasil.json] [--keep]
 * Menjalankan PROSES server nyata dengan NODE_ENV=production dan konfigurasi mirip produksi, lalu memeriksa:
 * fail-fast konfigurasi, migrasi, health, header keamanan, cookie, RBAC, alur persetujuan governance (CLI penunjukan + MFA TOTP + API kuorum),
 * emergency stop (CLI on/off), backup → verify → restore ke lokasi terpisah, jangkar audit (mode restore), preflight,
 * readiness, X-Request-Id, log JSON, graceful shutdown (drain), migrasi eksplisit, potret restore + sidik jari kunci.
 * Yang TIDAK dibuktikan: TLS/reverse proxy/DNS, enkripsi disk, host terpisah, jaringan seluler, perangkat Android. Lihat docs/STAGING-VERIFICATION-STATUS.md.
 */
import { totp } from "../src/mfa";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { openDb, migrate } from "../src/db";
import { createUser } from "../src/auth";

const args = process.argv.slice(2); const out = args[args.indexOf("--out") + 1] && args.includes("--out") ? args[args.indexOf("--out") + 1] : undefined;
type Row = { id: string; status: "PASS" | "FAIL"; detail: string };
const rows: Row[] = []; const add = (id: string, ok: boolean, detail: string) => { rows.push({ id, status: ok ? "PASS" : "FAIL", detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(22)} ${detail}`); };
const root = mkdtempSync(join(tmpdir(), "ipit-prodmode-")); const BACKEND = join(import.meta.dirname, "..");
const k = () => randomBytes(32).toString("base64");
const PORT = String(41000 + Math.floor(Math.random() * 2000));
mkdirSync(join(root, "anchor"), { recursive: true }); mkdirSync(join(root, "mirror"), { recursive: true }); mkdirSync(join(root, "run"), { recursive: true });
const env: Record<string, string> = { ...process.env as Record<string, string>, NODE_ENV: "production", PORT, DATABASE_PATH: join(root, "data", "ipit.sqlite"), DATA_DIR: join(root, "data", "files"),
  NIK_ENC_KEY: k(), HMAC_KEY: k(), DATA_ENC_KEYS: `stg1:${k()}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://app-staging.contoh.invalid", TRUST_PROXY: "false",
  AI_PROVIDER: "none", CONSENT_NOTICE_VERSION: "draft-0.1", AUDIT_ANCHOR_FILE: join(root, "anchor", "a.jsonl"), AUDIT_ANCHOR_MIRROR_FILE: join(root, "mirror", "a.jsonl"), AUDIT_ANCHOR_INTERVAL_MIN: "60",
  EMERGENCY_STOP_FILE: join(root, "run", "STOP"), GOVERNANCE_REQUIRED_APPROVALS: "2", IPIT_OPERATOR: "verifikasi-lokal", SHUTDOWN_DRAIN_MS: "1500", IPIT_RELEASE: "verif-lokal" };
delete env.LOG_FORMAT; delete env.LOG_ACCESS; // default produksi: log JSON + access log
delete env.OPENAI_API_KEY;
const PW = "Sandi-Verifikasi-" + randomBytes(6).toString("hex");
const cli = (...a: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: BACKEND, env, encoding: "utf8" });
const base = `http://127.0.0.1:${PORT}`;
const call = async (method: string, path: string, o: { token?: string; body?: unknown; form?: FormData; headers?: Record<string, string> } = {}) => {
  const h: Record<string, string> = { ...(o.headers ?? {}) }; if (o.token) h.authorization = `Bearer ${o.token}`; let body: string | FormData | undefined;
  if (o.form) body = o.form; else if (o.body !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(o.body); }
  const r = await fetch(base + path, { method, headers: h, body }); const t = await r.text(); let json: any = null; try { json = t ? JSON.parse(t) : null; } catch { /* */ } return { status: r.status, json, headers: r.headers };
};
const token = async (email: string) => (await call("POST", "/ipit/auth/token", { body: { email, password: PW } })).json?.token as string;

async function main() {
  // 1. Fail-fast konfigurasi produksi (proses nyata)
  const ff = (extra: Record<string, string | undefined>) => spawnSync(process.execPath, ["--import", "tsx", "-e", "import('./src/config.ts').then(m=>m.loadConfig(process.env))"], { cwd: BACKEND, env: { ...env, ...extra } as Record<string, string>, encoding: "utf8" });
  add("CFG-FAILFAST-VOLUME", ff({ VOLUME_ENCRYPTION_ATTESTED: "false" }).status !== 0, "produksi tanpa atestasi enkripsi volume menolak start");
  add("CFG-FAILFAST-QUORUM", ff({ GOVERNANCE_REQUIRED_APPROVALS: "1" }).status !== 0, "produksi dengan kuorum persetujuan 1 menolak start");
  add("CFG-FAILFAST-MFA", ff({ GOVERNANCE_MFA_REQUIRED: "false" }).status !== 0, "produksi dengan MFA governance dimatikan menolak start");
  add("CFG-FAILFAST-KEYS", ff({ DATA_ENC_KEYS: "" }).status !== 0, "produksi tanpa DATA_ENC_KEYS menolak start");

  // 2. DB sintetis: migrasi + akun (tanpa akun demo)
  mkdirSync(join(root, "data"), { recursive: true });
  const db = openDb(env.DATABASE_PATH!); const applied = migrate(db);
  for (const [email, role, prov] of [["sa@verif.invalid", "super_admin", null], ["ap1@verif.invalid", "reviewer", "Jawa Barat"], ["ap2@verif.invalid", "provincial_admin", "Jawa Barat"], ["c1@verif.invalid", "youth_companion", "Jawa Barat"]] as const)
    await createUser(db, { email, name: email.split("@")[0]!, password: PW, role, province: prov });
  db.close();
  add("DB-MIGRATE", applied.length >= 10 && applied.includes("009_governance_approval.sql") && applied.includes("010_mfa_governance_ui.sql"), `${applied.length} migrasi diterapkan (termasuk 009 & 010)`);

  // 3. Server nyata
  add("MIGRATE-STATUS", cli("migrate", "--status").status === 0, "tidak ada migrasi tertunda sebelum server start (langkah deploy eksplisit)");
  const srv = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: BACKEND, env, stdio: ["ignore", "pipe", "pipe", "ipc"] }); let log = "";
  const exited = new Promise<number | null>((res) => srv.on("exit", (c) => res(c)));
  srv.stdout!.on("data", (b) => { log += b; }); srv.stderr!.on("data", (b) => { log += b; });
  try {
    let up = false; for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(`${base}/ipit/health`)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    const h = await call("GET", "/ipit/health");
    add("HEALTH", up && h.json?.status === "ok" && h.json?.database === true && h.json?.env === "production" && h.json?.emergencyStop === false, `env=${h.json?.env} db=${h.json?.database} ai=${h.json?.ai?.provider} emergencyStop=${h.json?.emergencyStop}`);
    add("HEADERS", !!h.headers.get("strict-transport-security") && h.headers.get("x-content-type-options") === "nosniff" && h.headers.get("cache-control") === "no-store" && h.headers.get("x-frame-options") === "DENY", "HSTS, nosniff, no-store, X-Frame-Options");
    const rd = await call("GET", "/ipit/ready", { headers: { "x-request-id": "verif-req-00000001" } });
    add("READY", rd.status === 200 && rd.json?.ready === true && rd.json?.release === "verif-lokal" && Object.values(rd.json?.checks ?? { x: "fail" }).every((v) => v === "ok"), `ready=${rd.json?.ready} checks=${JSON.stringify(rd.json?.checks)} release=${rd.json?.release}`);
    add("REQUEST-ID", rd.headers.get("x-request-id") === "verif-req-00000001", "X-Request-Id dari proxy diteruskan ke respons & log");
    const cors = await fetch(`${base}/ipit/health`, { headers: { origin: "https://jahat.contoh.invalid" } });
    add("CORS-DENY", !cors.headers.get("access-control-allow-origin"), "origin asing tidak diberi Access-Control-Allow-Origin");
    const lg = await call("POST", "/ipit/auth/login", { body: { email: "c1@verif.invalid", password: PW } }); const ck = lg.headers.get("set-cookie") ?? "";
    add("COOKIE", lg.status === 200 && /HttpOnly/i.test(ck) && /Secure/i.test(ck) && /SameSite=Lax/i.test(ck), "cookie sesi HttpOnly; Secure; SameSite=Lax");
    const cookie = ck.split(";")[0]!;
    add("CSRF", (await call("POST", "/ipit/farmers", { headers: { cookie }, body: {} })).status === 403, "mutasi ber-cookie tanpa X-IPIT-CSRF → 403");
    const bad = await call("POST", "/ipit/auth/token", { body: { email: "c1@verif.invalid", password: "salah" } });
    add("AUTH-GENERIC", bad.status === 401 && bad.json?.code === "INVALID_CREDENTIALS", "kredensial salah → 401 seragam");
    const tc = await token("c1@verif.invalid"), tsa = await token("sa@verif.invalid");
    add("RBAC", (await call("GET", "/ipit/admin/users", { token: tc })).status === 403 && (await call("GET", "/ipit/admin/users", { token: tsa })).status === 200 && (await call("GET", "/ipit/governance/decisions", { token: tc })).status === 403, "pendamping 403 ke admin & governance; super admin 200");

    // 4. Governance: penunjukan via CLI (SK sintetis) → proposal (super admin) → persetujuan 2 approver → APPROVED terverifikasi
    const sk = join(root, "sk.txt"); writeFileSync(sk, "SURAT PENUNJUKAN SINTETIS — BUKAN DOKUMEN NYATA");
    const g1 = cli("approver-grant", "--email", "ap1@verif.invalid", "--decisions", "DEC-13", "--title", "Approver Sintetis 1", "--appointment-ref", "SK-SINTETIS-1", "--appointment-file", sk);
    const g2 = cli("approver-grant", "--email", "ap2@verif.invalid", "--decisions", "DEC-13", "--title", "Approver Sintetis 2", "--appointment-ref", "SK-SINTETIS-1", "--appointment-file", sk);
    add("GOV-DESIGNATE", g1.status === 0 && g2.status === 0, "approver-grant via CLI (proses terpisah) untuk DEC-13 saja");
    const f = new FormData(); f.set("payload", JSON.stringify({ value: {}, summary: "Proposal SINTETIS untuk verifikasi mode produksi", decidedOn: new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10), evidenceRef: "NOTULEN-SINTETIS" }));
    f.set("file", new Blob([new Uint8Array(Buffer.from("dokumen keputusan sintetis"))], { type: "text/plain" }), "keputusan.txt");
    const pr = await call("POST", "/ipit/governance/decisions/DEC-13/proposals", { token: tsa, form: f });
    const ok = { contentSha256: pr.json?.contentSha256, password: PW, confirmOwnerApproved: true };
    const selfSa = await call("POST", `/ipit/governance/proposals/${pr.json?.id}/approve`, { token: tsa, body: ok });
    // MFA: approver tanpa MFA ditolak; daftar TOTP lewat API (kata sandi → rahasia → kode pertama); OTP berikutnya = langkah waktu +1 (anti-replay)
    const tap1 = await token("ap1@verif.invalid"), tap2 = await token("ap2@verif.invalid");
    const noMfa = await call("POST", `/ipit/governance/proposals/${pr.json?.id}/approve`, { token: tap1, body: ok });
    const secrets: string[] = []; let enrolled = true;
    for (const t of [tap1, tap2]) {
      const st = await call("POST", "/ipit/auth/mfa/enroll", { token: t, body: { password: PW } }); secrets.push(st.json?.secret ?? "");
      const ac = await call("POST", "/ipit/auth/mfa/activate", { token: t, body: { code: totp(st.json?.secret ?? "", new Date()) } }); enrolled &&= ac.status === 200 && ac.json?.recoveryCodes?.length === 10;
    }
    add("GOV-MFA-ENROLL", noMfa.json?.code === "MFA_ENROLLMENT_REQUIRED" && enrolled, `approver tanpa MFA → ${noMfa.json?.code}; pendaftaran TOTP 2 approver ${enrolled ? "ok" : "GAGAL"}`);
    const badOtp = await call("POST", `/ipit/governance/proposals/${pr.json?.id}/approve`, { token: tap1, body: { ...ok, otp: "000000" === totp(secrets[0]!, new Date(Date.now() + 30000)) ? "000001" : "000000" } });
    const next = () => new Date(Date.now() + 30000);
    const a1 = await call("POST", `/ipit/governance/proposals/${pr.json?.id}/approve`, { token: tap1, body: { ...ok, otp: totp(secrets[0]!, next()) } });
    const a2 = await call("POST", `/ipit/governance/proposals/${pr.json?.id}/approve`, { token: tap2, body: { ...ok, otp: totp(secrets[1]!, next()) } });
    add("GOV-APPROVE", pr.status === 201 && selfSa.status === 403 && badOtp.json?.code === "MFA_INVALID" && a1.status === 200 && a1.json?.finalized === false && a2.json?.finalized === true, `proposal ${pr.status}; super admin (tidak ditunjuk) ${selfSa.status}; OTP salah ${badOtp.json?.code}; approver1 ${a1.status}; approver2 finalized=${a2.json?.finalized}`);
    const rec = cli("decision-record", "--id", "DEC-13", "--status", "approved");
    const ver = cli("decision-verify");
    add("GOV-CLI-CLOSED", rec.status === 1 && /tidak lagi tersedia/.test(rec.stderr), "CLI tidak dapat menyetujui");
    add("GOV-VERIFY", ver.status === 0 && JSON.parse(ver.stdout).ok === true, "decision-verify: semua APPROVED sah");

    // 5. Emergency stop (proses CLI terpisah → server berjalan)
    const on = cli("emergency-stop", "on", "--reason", "drill verifikasi lokal"); await new Promise((r) => setTimeout(r, 2300));
    const w1 = await call("POST", "/ipit/farmers", { token: tc, body: {} }); const r1 = await call("GET", "/ipit/auth/session", { token: tc });
    const off = cli("emergency-stop", "off", "--reason", "drill selesai"); await new Promise((r) => setTimeout(r, 2300));
    const w2 = await call("POST", "/ipit/farmers", { token: tc, body: {} });
    add("EMERGENCY-STOP", on.status === 0 && w1.status === 503 && r1.status === 200 && off.status === 0 && w2.status !== 503, `on→POST ${w1.status}, GET ${r1.status}; off→POST ${w2.status}`);
    add("LOG-NO-SECRETS", !log.includes(PW) && !/Bearer [A-Za-z0-9_-]{20,}/.test(log) && !log.includes(env.HMAC_KEY!) && !secrets.some((x) => x && log.includes(x)), "log server tanpa kata sandi/token/kunci/rahasia TOTP");
    // Graceful shutdown NYATA: pesan IPC "shutdown" (Windows tidak dapat menangkap SIGTERM; di Linux/Docker jalurnya SIGTERM yang sama).
    srv.send("shutdown"); await new Promise((r) => setTimeout(r, 300));
    const during = await call("GET", "/ipit/ready").catch(() => ({ status: 0, json: null }));
    const code = await Promise.race([exited, new Promise<number | null>((r) => setTimeout(() => r(-1), 20_000))]);
    add("GRACEFUL-SHUTDOWN", during.status === 503 && during.json?.checks?.accepting === "fail" && code === 0 && /"event":"shutdown".*selesai/.test(log), `selama drain /ipit/ready=${during.status}; exit=${code}`);
    const lines = log.split(/\r?\n/).filter((l) => l.trim());
    const parsed = lines.map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return null; } });
    add("LOG-JSON", lines.length > 0 && parsed.every((x) => x && typeof x.ts === "string" && typeof x.event === "string") && parsed.some((x) => x?.event === "http" && x.reqId === "verif-req-00000001"),
      `${lines.length} baris log, semuanya JSON terstruktur; access log memuat reqId`);
  } finally { if (srv.exitCode === null) srv.kill(); await new Promise((r) => setTimeout(r, 500)); }

  // 6. Backup → verify → restore ke lokasi terpisah → jangkar (mode restore) → preflight
  const bk = cli("backup", join(root, "backup")); const vb = cli("verify-backup", join(root, "backup"));
  const rs = cli("restore", join(root, "backup"), join(root, "restored", "ipit.sqlite"), join(root, "restored", "files"));
  const rj = rs.status === 0 ? JSON.parse(rs.stdout) : null;
  add("BACKUP-RESTORE", bk.status === 0 && vb.status === 0 && rs.status === 0 && rj?.integrity?.ok === true && rj?.auditHeadMatchesManifest === true, `backup ${bk.status}, verify ${vb.status}, restore ${rs.status}, integritas=${rj?.integrity?.ok}, kepala audit cocok=${rj?.auditHeadMatchesManifest}`);
  add("RESTORE-SNAPSHOT", rj?.snapshot?.ok === true && Object.values(rj?.keys ?? { x: "MISSING" }).every((v) => v === "match"), `potret tabel/legal hold cocok=${rj?.snapshot?.ok}; sidik jari kunci=${JSON.stringify(rj?.keys)}; durasi restore=${rj?.durationMs} ms`);
  add("ANCHOR", existsSync(env.AUDIT_ANCHOR_FILE!) && existsSync(env.AUDIT_ANCHOR_MIRROR_FILE!) && cli("verify-anchor").status === 0, "jangkar + cermin ditulis penjadwal; verify-anchor lulus");
  const pf = cli("pilot-preflight", "--verify-files", "--json"); const pj = JSON.parse(pf.stdout) as { checks: { id: string; status: string; category: string }[]; ready: boolean };
  const techFail = pj.checks.filter((c) => c.category === "technical" && c.status === "FAIL").map((c) => c.id);
  add("PREFLIGHT", pj.ready === false && techFail.length === 0 && pj.checks.find((c) => c.id === "GOV-APPROVAL-INTEGRITY")?.status === "PASS" && pj.checks.find((c) => c.id === "DEC-13")?.status === "PASS",
    `ready=${pj.ready} (keputusan pemilik terbuka); FAIL teknis: ${techFail.join(",") || "-"}; DEC-13 sintetis=PASS`);
}
main().catch((e) => add("RUN", false, (e as Error).message)).finally(() => {
  const fail = rows.filter((r) => r.status === "FAIL").length;
  const res = { kind: "VERIFIKASI MODE PRODUKSI LOKAL — BUKAN STAGING", at: new Date().toISOString(), node: process.version, platform: process.platform, rows, summary: { pass: rows.length - fail, fail } };
  if (out) writeFileSync(out, JSON.stringify(res, null, 2));
  console.log(`\nRingkasan: ${res.summary.pass} PASS, ${fail} FAIL — ${res.kind}`);
  if (!args.includes("--keep")) rmSync(root, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
});
