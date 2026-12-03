import { test, expect } from "@playwright/test";

/**
 * Spesifikasi E2E untuk Next.js sungguhan (mode demo, tanpa NEXT_PUBLIC_IPIT_API_URL).
 * CATATAN: berkas ini BELUM pernah dijalankan terhadap server Next (Next.js tidak tersedia di
 * lingkungan penulisan). Logika yang sama diuji pada harness bundel-browser; lihat README.
 */
test("dashboard menampilkan ringkasan demo", async ({ page }) => {
  await page.goto("/ipit/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Pemuda Pendamping (Demo)");
  await expect(page.getByText("Mode demo.")).toBeVisible();
});

test("menu aktif dan placeholder modul", async ({ page }) => {
  await page.goto("/ipit/dashboard");
  await page.getByRole("link", { name: "Data Petani", exact: true }).click();
  await expect(page).toHaveURL(/\/ipit\/dashboard\/petani$/);
  await expect(page.getByRole("heading", { name: "Modul dalam pengembangan" })).toBeVisible();
  await expect(page.locator('[aria-current="page"]')).toHaveText("Data Petani");
});

test("rute Phase 01/02 tetap berfungsi dan tanpa shell dashboard", async ({ page }) => {
  for (const path of ["/", "/ipit", "/ipit/register", "/ipit/login", "/ipit/application-status"]) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("aside[aria-label='Menu dashboard']")).toHaveCount(0);
  }
});

test("status akun demo ditangguhkan tidak membuka dashboard", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("ipit.demo.accountStatus", "ditangguhkan"));
  await page.goto("/ipit/dashboard");
  await expect(page.getByRole("heading", { name: /ditangguhkan/ })).toBeVisible();
  await expect(page.getByText("Petani Aktif")).toHaveCount(0);
});
