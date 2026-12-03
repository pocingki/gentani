import { defineConfig } from "@playwright/test";

/** Menjalankan `next dev` lalu menguji rute. NEXT_PUBLIC_IPIT_API_URL harus kosong (mode demo). */
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
});
