#!/usr/bin/env node
// Validasi STATIS konfigurasi deployment staging (tanpa Docker/nginx/jaringan). Dipakai preflight.sh dan tes backend (deploy-config.test.ts).
//   node deploy/validate-deploy.mjs [--json]
// Memeriksa properti keamanan yang mudah rusak saat berkas diedit: port publik, rahasia, XFF, TLS, header, readiness, shutdown,
// placeholder domain, skrip (set -Eeuo pipefail, tanpa --insecure). BUKAN pengganti uji staging nyata (S-01..S-15).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DEPLOY = dirname(fileURLToPath(import.meta.url));

/** Membagi compose YAML menjadi blok per layanan (indentasi 2 di bawah `services:`) — cukup untuk berkas compose repo ini. */
export function composeServices(text) {
  const lines = text.split(/\r?\n/); const out = {}; let inServices = false; let cur = null;
  for (const l of lines) {
    if (/^services:\s*$/.test(l)) { inServices = true; continue; }
    if (inServices && /^\S/.test(l)) { inServices = false; cur = null; }
    if (!inServices) continue;
    const m = /^ {2}([a-z0-9_-]+):\s*$/.exec(l);
    if (m) { cur = m[1]; out[cur] = ""; continue; }
    if (cur) out[cur] += l + "\n";
  }
  return out;
}

export function validateCompose(text) {
  const errors = []; const svc = composeServices(text);
  for (const s of ["backend", "frontend", "nginx", "ops"]) if (!svc[s]) errors.push(`layanan ${s} tidak ada`);
  for (const [name, body] of Object.entries(svc)) if (name !== "nginx" && /^\s{4}ports:/m.test(body)) errors.push(`${name} membuka port ke host (hanya nginx yang boleh)`);
  if (!/"80:80"/.test(svc.nginx ?? "") || !/"443:443"/.test(svc.nginx ?? "")) errors.push("nginx harus membuka 80 & 443");
  for (const k of ["NIK_ENC_KEY", "HMAC_KEY", "DATA_ENC_KEYS", "OPENAI_API_KEY"]) {
    if (new RegExp(`^\\s+${k}:\\s*\\S`, "m").test(text)) errors.push(`${k} diisi langsung (harus ${k}_FILE dari secrets)`);
    if (k !== "OPENAI_API_KEY" && !new RegExp(`${k}_FILE:\\s*/run/secrets/`).test(text)) errors.push(`${k}_FILE harus menunjuk /run/secrets/*`);
  }
  if (!/^secrets:\s*$/m.test(text) || !/file:\s*\$\{IPIT_SECRETS_DIR/.test(text)) errors.push("secrets harus dibaca dari berkas di IPIT_SECRETS_DIR");
  const common = text.slice(text.indexOf("x-backend-common"), text.indexOf("services:"));
  for (const [re, msg] of [[/read_only:\s*true/, "read_only"], [/cap_drop:\s*\[ALL\]/, "cap_drop ALL"], [/no-new-privileges:true/, "no-new-privileges"], [/networks:\s*\[internal\]/, "hanya jaringan internal"]])
    if (!re.test(common)) errors.push(`backend: ${msg} wajib`);
  if (!/\/ipit\/ready/.test(svc.backend ?? "")) errors.push("backend healthcheck harus memakai /ipit/ready");
  const grace = /stop_grace_period:\s*(\d+)s/.exec(svc.backend ?? ""); if (!grace || Number(grace[1]) < 20) errors.push("backend stop_grace_period ≥ 20s (drain + timeout)");
  if (!/internal:\s*\n\s+internal:\s*true/.test(text)) errors.push("jaringan internal harus internal: true");
  // Akses keluar (AI) hanya untuk backend; layanan lain tidak boleh terhubung ke ai-egress.
  // Akses keluar ke object storage hanya untuk CLI ops (backend sudah punya egress lewat ai-egress).
  for (const [name, body] of Object.entries(svc)) if (name !== "ops" && /storage-egress/.test(body ?? "")) errors.push(`${name} tidak boleh terhubung ke storage-egress (hanya ops)`);
  for (const [name, body] of Object.entries(svc)) if (name !== "backend" && /ai-egress/.test(body ?? "")) errors.push(`${name} tidak boleh terhubung ke ai-egress (akses keluar hanya backend)`);
  if (!/condition:\s*service_healthy/.test(svc.nginx ?? "")) errors.push("nginx harus menunggu backend/frontend healthy");
  for (const v of ["IPIT_RELEASE", "IPIT_BACKEND_ENV_FILE", "IPIT_DATA_ROOT", "IPIT_BACKUP_ROOT", "IPIT_ANCHOR_DIR", "IPIT_ANCHOR_MIRROR_DIR", "IPIT_SECRETS_DIR", "IPIT_APP_DOMAIN", "IPIT_API_DOMAIN"])
    if (!new RegExp(`\\$\\{${v}:\\?`).test(text)) errors.push(`${v} harus wajib (\${${v}:?...})`);
  if (/EMERGENCY_STOP_FILE:\s*\/srv\/ipit\/run\//.test(text) === false) errors.push("EMERGENCY_STOP_FILE harus di volume run/ (dapat ditulis operator, dibaca backend)");
  if (/AUDIT_ANCHOR_FILE:\s*\/srv\/ipit\/(data|files)\//.test(text)) errors.push("jangkar audit tidak boleh di volume data");
  if (/:latest\b/.test(svc.backend ?? "") || /:latest\b/.test(svc.frontend ?? "")) errors.push("image aplikasi harus bertag rilis, bukan :latest");
  return errors;
}

export function validateNginx(text, snippets = {}) {
  const errors = []; const all = text + "\n" + Object.values(snippets).join("\n");
  if (/proxy_add_x_forwarded_for/.test(all)) errors.push("X-Forwarded-For DITAMBAH (harus ditimpa $remote_addr)");
  if (!/proxy_set_header X-Forwarded-For \$remote_addr;/.test(all)) errors.push("X-Forwarded-For harus ditimpa $remote_addr");
  if (!/proxy_set_header X-Request-Id \$request_id;/.test(all)) errors.push("X-Request-Id harus diteruskan");
  const proto = /ssl_protocols\s+([^;]+);/.exec(all); if (!proto || /TLSv1(\.0|\.1)?\b(?!\.)/.test(proto[1].replace(/TLSv1\.[23]/g, ""))) errors.push("ssl_protocols hanya TLSv1.2/1.3");
  if (!/ssl_session_tickets off;/.test(all)) errors.push("ssl_session_tickets off");
  if (!/return 301 https:\/\/\$host\$request_uri;/.test(text)) errors.push("HTTP harus dialihkan ke HTTPS");
  if (!/\.well-known\/acme-challenge/.test(text)) errors.push("lokasi ACME challenge tidak ada");
  if (!/ssl_reject_handshake on;/.test(text)) errors.push("server default HTTPS harus menolak host tak dikenal");
  if (!/Strict-Transport-Security "max-age=\d{8,}/.test(text)) errors.push("HSTS (≥ 1 tahun) wajib pada frontend");
  if (!/Permissions-Policy "geolocation=\(self\), camera=\(self\)/.test(text)) errors.push("Permissions-Policy harus mengizinkan geolokasi & kamera (self) untuk aplikasi lapangan");
  if (!/client_max_body_size 10m;/.test(text)) errors.push("client_max_body_size API 10m (unggahan 9 MB)");
  if (!/server_tokens off;/.test(text)) errors.push("server_tokens off");
  if (/\$request_uri/.test((/log_format[^;]+;/s.exec(text) ?? [""])[0]) || /\$args|\$query_string/.test((/log_format[^;]+;/s.exec(text) ?? [""])[0])) errors.push("log akses tidak boleh memuat query string");
  if (!/\$\{IPIT_API_DOMAIN\}/.test(text) || !/\$\{IPIT_APP_DOMAIN\}/.test(text)) errors.push("domain harus dari variabel IPIT_*_DOMAIN (bukan ditulis tetap)");
  if (/proxy_pass http:\/\/(?!ipit_backend|ipit_frontend)/.test(text)) errors.push("proxy_pass hanya ke upstream internal");
  return errors;
}

/** Templat env: tanpa nilai rahasia, nilai aman produksi, tanpa komentar inline (parser env Compose). */
export function validateEnvTemplate(text, kind) {
  const errors = []; const kv = {};
  for (const [i, l] of text.split(/\r?\n/).entries()) {
    if (!l.trim() || l.startsWith("#")) continue;
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(l); if (!m) { errors.push(`baris ${i + 1} bukan KEY=VALUE`); continue; }
    if (/\s#/.test(m[2])) errors.push(`baris ${i + 1}: komentar inline (${m[1]})`);
    kv[m[1]] = m[2];
  }
  for (const k of ["NIK_ENC_KEY", "HMAC_KEY", "DATA_ENC_KEYS", "OPENAI_API_KEY", "SEED_ADMIN_PASSWORD", "SEED_DEMO_PASSWORD"]) if (kv[k]) errors.push(`nilai rahasia ${k} di templat`);
  if (kind === "backend") {
    const want = { NODE_ENV: "production", AI_PROVIDER: "none", MFA_REQUIRED: "true", REQUIRE_CONSENT: "true", TRUST_PROXY: "true", REWARD_REQUIRE_APPROVED_POLICY: "true", LOG_FORMAT: "json" };
    for (const [k, v] of Object.entries(want)) if (kv[k] !== v) errors.push(`${k} harus ${v}`);
    if (!(Number(kv.PILOT_SIGNOFFS_REQUIRED) >= 2)) errors.push("PILOT_SIGNOFFS_REQUIRED ≥ 2");
    if (!(Number(kv.MFA_RECOVERY_HOLD_HOURS) >= 1)) errors.push("MFA_RECOVERY_HOLD_HOURS ≥ 1");
    if (kv.VOLUME_ENCRYPTION_ATTESTED === "true") errors.push("templat tidak boleh mengatestasi enkripsi volume (hanya operator setelah S-04)");
    for (const k of ["COMPANION_MAX_ACTIVE_FARMERS", "RETENTION_ATTACHMENTS_DAYS", "RETENTION_LAND_PHOTOS_DAYS", "RETENTION_CONSENT_EVIDENCE_DAYS", "RETENTION_REGISTRATION_DOCUMENTS_DAYS"]) if (kv[k]) errors.push(`${k}: templat tidak menetapkan angka operasional (diisi operator di server)`);
    if (!/^https:\/\//.test(kv.CORS_ORIGINS ?? "")) errors.push("CORS_ORIGINS harus https://");
  }
  if (kind === "compose") for (const k of ["IPIT_APP_DOMAIN", "IPIT_API_DOMAIN"]) if (!/\.invalid$/.test(kv[k] ?? "")) errors.push(`${k} di templat harus placeholder .invalid (tidak mengarang domain)`);
  if (kind === "frontend") { if (!/\.invalid$/.test(kv.NEXT_PUBLIC_IPIT_API_URL ?? "")) errors.push("NEXT_PUBLIC_IPIT_API_URL templat harus placeholder"); for (const k of Object.keys(kv)) if (!k.startsWith("NEXT_PUBLIC_")) errors.push(`${k}: hanya NEXT_PUBLIC_* (publik) di argumen build frontend`); }
  return errors;
}

export function validateScript(name, text) {
  const errors = [];
  if (!text.startsWith("#!/usr/bin/env bash")) errors.push(`${name}: shebang bash`);
  if (name === "lib.sh") { if (!/^set -Eeuo pipefail$/m.test(text)) errors.push("lib.sh: set -Eeuo pipefail"); }
  else if (!/^\. "\$\(dirname "\$0"\)\/lib\.sh"$/m.test(text)) errors.push(`${name}: harus source lib.sh (set -Eeuo pipefail, umask 077)`);
  if (/curl[^\n]*(\s-k\b|--insecure)/.test(text)) errors.push(`${name}: curl --insecure dilarang`);
  // Setiap rm -rf ber-variabel harus salah satu bentuk aman yang sudah ditinjau (path hasil find terbatas / direktori sertifikat sementara).
  const SAFE_RM = [/^rm -rf -- "\$d"/, /^rm -rf "\$\(live "\$dom"\)" "\$IPIT_TLS_DIR\/archive\/\$dom" "\$IPIT_TLS_DIR\/renewal\/\$dom\.conf"/];
  for (const m of text.matchAll(/rm -rf[^\n]*/g)) if (/\$/.test(m[0]) && !SAFE_RM.some((re) => re.test(m[0]))) errors.push(`${name}: rm -rf dengan variabel tanpa pengaman: ${m[0].slice(0, 60)}`);
  if (/(echo|printf)[^\n]*\$\(cat [^)]*secrets/.test(text)) errors.push(`${name}: mencetak isi berkas rahasia`);
  if (/\b(\d{1,3}\.){3}\d{1,3}\b/.test(text.replace(/127\.0\.0\.1|0\.0\.0\.0/g, ""))) errors.push(`${name}: alamat IP tertulis tetap`);
  return errors;
}

export function validateAll(root = DEPLOY) {
  const r = {};
  // CRLF merusak bash di Linux ("set: pipefail\r: invalid option") dan parser env/nginx → wajib LF untuk SEMUA berkas deploy/.
  const crlf = [];
  (function walk(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (readFileSync(p).includes(13)) crlf.push(p.slice(root.length + 1)); } })(root);
  r["line-endings (LF)"] = crlf.map((f) => `CRLF/CR di ${f}`);
  r["docker-compose.staging.yml"] = validateCompose(readFileSync(join(root, "docker-compose.staging.yml"), "utf8"));
  const sn = Object.fromEntries(readdirSync(join(root, "nginx", "snippets")).map((f) => [f, readFileSync(join(root, "nginx", "snippets", f), "utf8")]));
  r["nginx/templates/ipit.conf.template"] = validateNginx(readFileSync(join(root, "nginx", "templates", "ipit.conf.template"), "utf8"), sn);
  r["env/backend.staging.env.example"] = validateEnvTemplate(readFileSync(join(root, "env", "backend.staging.env.example"), "utf8"), "backend");
  r["env/compose.env.example"] = validateEnvTemplate(readFileSync(join(root, "env", "compose.env.example"), "utf8"), "compose");
  r["env/frontend.build.env.example"] = validateEnvTemplate(readFileSync(join(root, "env", "frontend.build.env.example"), "utf8"), "frontend");
  for (const f of readdirSync(join(root, "scripts")).filter((x) => x.endsWith(".sh"))) r[`scripts/${f}`] = validateScript(f, readFileSync(join(root, "scripts", f), "utf8"));
  for (const f of ["docker/backend.Dockerfile", "docker/frontend.Dockerfile"]) {
    const t = readFileSync(join(root, f), "utf8"); const e = [];
    if (!/^USER node$/m.test(t)) e.push("harus berjalan sebagai USER node (non-root)");
    if (!/tini/.test(t)) e.push("PID 1 harus tini (sinyal SIGTERM diteruskan)");
    if (!/HEALTHCHECK/.test(t)) e.push("HEALTHCHECK wajib");
    if (/COPY[^\n]*\.env(\s|$)/.test(t)) e.push("menyalin .env ke image dilarang");
    r[f] = e;
  }
  const repo = join(root, "..");
  const di = existsSync(join(repo, ".dockerignore")) ? readFileSync(join(repo, ".dockerignore"), "utf8") : "";
  r[".dockerignore"] = ["**/.env", "backend/data", "**/*.sqlite", ".git"].filter((p) => !di.includes(p)).map((p) => `harus mengecualikan ${p}`);
  return r;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = validateAll(); const bad = Object.entries(r).filter(([, e]) => e.length);
  if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else { for (const [f, e] of Object.entries(r)) console.log(`${e.length ? "FAIL" : "PASS"}  ${f}${e.length ? "\n      - " + e.join("\n      - ") : ""}`); }
  console.log(`\n${bad.length ? `${bad.length} berkas bermasalah` : "Semua berkas deploy lolos validasi statis"} (BUKAN bukti staging).`);
  process.exit(bad.length ? 1 : 0);
}
