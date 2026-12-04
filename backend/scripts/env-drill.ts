/**
 * DRILL LINGKUNGAN (STAGING/TEST SAJA) — pemeriksaan HTTP READ-ONLY terhadap server yang sudah di-deploy.
 *   tsx scripts/env-drill.ts --base https://staging.contoh.invalid --allowed-origin https://app-staging.contoh.invalid --i-confirm-staging
 *       [--burst]            uji batas laju anonim (mengirim ~RATE_API_PER_MIN+5 permintaan GET /ipit/health) — hanya staging
 *       [--log berkas.log]   pindai log server untuk kebocoran data (NIK 16 digit, token Bearer, kata sandi, email)
 *       [--out hasil.json]
 * Tidak membuat akun, tidak menulis data, tidak login. Tanpa --i-confirm-staging skrip menolak berjalan.
 * TLS: fetch Node menolak sertifikat tidak valid → kegagalan koneksi HTTPS dilaporkan FAIL.
 */
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const base = opt("--base")?.replace(/\/$/, ""); const allowed = opt("--allowed-origin"); const logFile = opt("--log"); const out = opt("--out");
if (!args.includes("--i-confirm-staging") || !base) {
  console.error("Pemakaian: tsx scripts/env-drill.ts --base <url-staging> [--allowed-origin <origin>] [--burst] [--log <berkas>] --i-confirm-staging\nDrill hanya untuk lingkungan staging/test.");
  process.exit(2);
}
type Row = { id: string; status: "PASS" | "FAIL" | "SKIP" | "MANUAL"; detail: string };
const rows: Row[] = []; const add = (id: string, status: Row["status"], detail: string) => { rows.push({ id, status, detail }); console.log(`${status.padEnd(6)} ${id.padEnd(16)} ${detail}`); };

async function main() {
  // 1. TLS & HTTPS
  let health: Response | null = null;
  try { health = await fetch(`${base}/ipit/health`); add("TLS", base!.startsWith("https://") ? "PASS" : "FAIL", base!.startsWith("https://") ? `Koneksi HTTPS berhasil (${health.status}); sertifikat diterima Node.` : `URL bukan HTTPS: ${base}`); }
  catch (e) { add("TLS", "FAIL", `Koneksi gagal: ${(e as Error).message}`); }
  if (!health) return;
  // 2. Health
  const h = await health.json().catch(() => null) as Record<string, any> | null;
  add("HEALTH", h?.status === "ok" && h?.database === true ? "PASS" : "FAIL", `status=${h?.status} db=${h?.database} env=${h?.env} ai=${h?.ai?.provider} emergencyStop=${h?.emergencyStop}`);
  add("ENV-PROD-MODE", h?.env === "production" ? "PASS" : "FAIL", `env=${h?.env} (staging sebaiknya berjalan dengan NODE_ENV=production agar pengaman produksi ikut diuji).`);
  add("AI-DEFAULT", h?.ai?.provider === "none" ? "PASS" : "MANUAL", `AI provider=${h?.ai?.provider}; selain none butuh validasi live AI (MANUAL).`);
  add("EMERGENCY-OFF", h?.emergencyStop === false ? "PASS" : h?.emergencyStop === true ? "FAIL" : "FAIL", "emergencyStop harus false saat operasi normal (dan field harus ada = EMERGENCY_STOP_FILE dikonfigurasi).");
  // 3. Header keamanan
  const hs = health.headers;
  add("HSTS", /max-age=\d+/.test(hs.get("strict-transport-security") ?? "") ? "PASS" : "FAIL", hs.get("strict-transport-security") ?? "tidak ada");
  add("NOSNIFF", hs.get("x-content-type-options") === "nosniff" ? "PASS" : "FAIL", hs.get("x-content-type-options") ?? "tidak ada");
  add("NO-STORE", (hs.get("cache-control") ?? "").includes("no-store") ? "PASS" : "FAIL", hs.get("cache-control") ?? "tidak ada");
  // 4. CORS
  const evil = await fetch(`${base}/ipit/health`, { method: "OPTIONS", headers: { origin: "https://bukan-asal-sah.invalid", "access-control-request-method": "POST" } });
  const evilAllow = evil.headers.get("access-control-allow-origin");
  add("CORS-DENY", !evilAllow || evilAllow === "null" ? "PASS" : "FAIL", `Origin asing → allow-origin=${evilAllow ?? "(tidak ada)"}`);
  if (allowed) {
    const ok = await fetch(`${base}/ipit/health`, { method: "OPTIONS", headers: { origin: allowed, "access-control-request-method": "POST" } });
    add("CORS-ALLOW", ok.headers.get("access-control-allow-origin") === allowed ? "PASS" : "FAIL", `Origin sah → allow-origin=${ok.headers.get("access-control-allow-origin") ?? "(tidak ada)"}`);
  } else add("CORS-ALLOW", "SKIP", "--allowed-origin tidak diberikan.");
  // 5. Endpoint terlindungi
  const prot = await fetch(`${base}/ipit/farmers/search`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  add("AUTH-REQUIRED", prot.status === 401 ? "PASS" : "FAIL", `POST /ipit/farmers/search tanpa sesi → ${prot.status}`);
  // 6. Proxy / IP klien: XFF palsu tidak boleh memengaruhi apa pun yang terlihat — diverifikasi lewat burst bila diminta
  if (args.includes("--burst")) {
    let first429 = -1;
    for (let i = 0; i < 400 && first429 < 0; i++) { const r = await fetch(`${base}/ipit/health`, { headers: { "x-forwarded-for": `203.0.113.${i % 250}` } }); if (r.status === 429) first429 = i + 1; }
    add("RATE-LIMIT", first429 > 0 ? "PASS" : "FAIL", first429 > 0 ? `429 setelah ${first429} permintaan anonim walau XFF diganti-ganti (XFF palsu tidak mem-bypass).` : "Tidak ada 429 dalam 400 permintaan: periksa TRUST_PROXY & RATE_API_PER_MIN.");
  } else add("RATE-LIMIT", "SKIP", "Jalankan dengan --burst (staging saja).");
  // 7. Redaksi log
  if (logFile) {
    const txt = readFileSync(logFile, "utf8");
    const hits = { nik16: (txt.match(/(?<!\d)\d{16}(?!\d)/g) ?? []).length, bearer: (txt.match(/Bearer\s+[A-Za-z0-9._-]{16,}/g) ?? []).length,
      password: (txt.match(/"?password"?\s*[:=]/gi) ?? []).length, email: (txt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).length };
    const bad = hits.nik16 + hits.bearer + hits.password;
    add("LOG-REDACTION", bad ? "FAIL" : "PASS", `NIK16=${hits.nik16} bearer=${hits.bearer} password=${hits.password} email=${hits.email} (email = tinjau manual; mis. alamat operator di log startup).`);
  } else add("LOG-REDACTION", "SKIP", "--log tidak diberikan.");
  add("RESTORE-SEPARATE", "MANUAL", "Jalankan npm run db:restore ke instance terpisah lalu pilot:preflight di instance itu; lampirkan keluaran.");
  add("ANCHOR-VERIFY", "MANUAL", "Jalankan npm run db:verify-anchor di server staging; lampirkan keluaran.");
}

await main();
const summary = rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {} as Record<string, number>);
console.log(`\nRingkasan: ${JSON.stringify(summary)} — drill ini BUKAN bukti produksi; simpan hasil sebagai bukti staging.`);
if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), base, rows, summary }, null, 2));
process.exit(rows.some((r) => r.status === "FAIL") ? 1 : 0);
