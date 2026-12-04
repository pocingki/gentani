import { defineConfig } from "@playwright/test";

/** Deployment TANPA server (NEXT_PUBLIC_IPIT_API_URL kosong) + situs publik: galat konfigurasi jujur, tanpa data pengganti. Alur nyata: playwright.live.config.ts. */
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000, env: { NEXT_PUBLIC_IPIT_API_URL: "" } },
});
