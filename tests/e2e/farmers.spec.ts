import { test, expect } from "@playwright/test";

/**
 * Data Petani — deployment TANPA alamat server (NEXT_PUBLIC_IPIT_API_URL kosong).
 * Dulu berkas ini menguji mode demo (store di browser); mode itu sudah dihapus. Kini memastikan modul TIDAK menampilkan data/angka
 * pengganti dan menampilkan galat konfigurasi yang jujur. Alur nyata modul ini diuji di tests/e2e-live/field-flow.spec.ts.
 */
test("data petani: tanpa server → galat konfigurasi, tanpa daftar/data/angka", async ({ page }) => {
  for (const path of ["/ipit/dashboard/petani","/ipit/dashboard/petani/tambah"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Sesi tidak dapat diperiksa" }), path).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "belum dikonfigurasi" })).toBeVisible();
    await expect(page.locator("table, [data-testid$='-list'], [data-testid$='-row']")).toHaveCount(0);
    expect(await page.locator("body").innerText(), path).not.toMatch(/(demo|contoh|DEMO-)/i);
  }
});
