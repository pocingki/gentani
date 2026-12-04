import { test, expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * STATUS: dijalankan terhadap Next.js + backend nyata (lihat docs/PILOT-BLOCKER-CLOSURE-REPORT.md). Koreksi run pertama: label "Password"
 * memuat penanda wajib "*", sehingga getByLabel(exact) tidak cocok → memakai #password. Asersi rute tujuan tetap longgar.
 * Cakupan: login, kredensial salah, akses tanpa sesi. Alur farmer/land/unit/aktivitas/unggah/review/ledger/audit: lihat field-flow.spec.ts.
 */
async function login(page: Page, who: string) {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
}

test("login valid → keluar dari halaman login", async ({ page }) => {
  await login(page, "admin");
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 15_000 });
});
test("login salah → tetap di halaman login dan menampilkan pesan", async ({ page }) => {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill("admin@demo.ipit.local");
  await page.locator("#password").fill("salah-salah-1");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/ipit\/login/);
  await expect(page.getByRole("alert").first()).toBeVisible();
});
test("tanpa sesi: halaman dashboard tidak menampilkan data operasional", async ({ page }) => {
  await page.goto("/ipit/dashboard/tinjauan");
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/\d{16}/);
});
