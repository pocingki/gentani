import { defineConfig } from "@playwright/test";

/**
 * E2E "LIVE": Next.js SUNGGUHAN + backend HTTP SUNGGUHAN + data seed SINTETIS (akun @demo.ipit.local). Tanpa mock API.
 * Server backend dijalankan lewat backend/scripts/e2e-server.ts (portabel; menghapus .e2e lalu seed + start).
 * Hasil run terakhir: lihat docs/PILOT-BLOCKER-CLOSURE-REPORT.md.
 *   npm install && (cd backend && npm install) && npx playwright install chromium && npm run test:e2e:live
 * Kata sandi seed hanya untuk uji lokal; jangan dipakai di lingkungan bersama.
 */
// localhost (bukan 127.0.0.1): Next 16 dev memblokir aset dev dari origin lain (allowedDevOrigins) → halaman tidak ter-hydrate;
// API & web pada host yang sama juga membuat cookie sesi SameSite=Lax terkirim (same-site, beda port).
const API = "http://localhost:4010", WEB = "http://localhost:3100";
export const SEED_PASSWORD = "E2E-Sintetis-12345!";
const env = { DATABASE_PATH: ".e2e/ipit.sqlite", DATA_DIR: ".e2e/data", PORT: "4010", NODE_ENV: "development", CORS_ORIGINS: WEB, AI_PROVIDER: "none",
  NIK_ENC_KEY: "e2e".padEnd(64, "0"), HMAC_KEY: "e2e".padEnd(64, "1"),
  // Kunci enkripsi at-rest KHUSUS E2E (bukan rahasia). Persetujuan tetap wajib (seed --demo mencatat persetujuan sintetis).
  DATA_ENC_KEYS: `e2e:${Buffer.alloc(32, 7).toString("base64")}`, CONSENT_NOTICE_VERSION: "draft-0.1",
  // Batas laju BAWAAN dipakai (tanpa override): semua peran dari satu IP membuktikan batas per pengguna bekerja (docs/PILOT-OPERATIONS-HARDENING.md).
  SEED_ADMIN_EMAIL: "admin@demo.ipit.local", SEED_ADMIN_PASSWORD: SEED_PASSWORD, SEED_DEMO_PASSWORD: SEED_PASSWORD };
export default defineConfig({
  testDir: "./tests/e2e-live", workers: 1, retries: 0, timeout: 60_000,
  // Kamera palsu Chromium (pola uji) untuk foto laporan yang wajib dari kamera aplikasi.
  use: { baseURL: WEB, trace: "retain-on-failure", launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } },
  projects: [{ name: "desktop", use: { viewport: { width: 1280, height: 800 } } }, { name: "mobile", use: { viewport: { width: 390, height: 844 } } }],
  webServer: [
    { command: "node --import tsx scripts/e2e-server.ts", cwd: "./backend", url: `${API}/ipit/health`, env, reuseExistingServer: !!process.env.PW_REUSE, timeout: 120_000 },
    { command: "npm run dev -- -p 3100", url: `${WEB}/ipit/login`, env: { NEXT_PUBLIC_IPIT_API_URL: API }, reuseExistingServer: !!process.env.PW_REUSE, timeout: 180_000 },
  ],
});
