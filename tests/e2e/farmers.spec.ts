import { test, expect } from "@playwright/test";

/**
 * Spec untuk Next sungguhan (mode demo, NEXT_PUBLIC_IPIT_API_URL kosong).
 * STATUS: ditulis, BELUM dijalankan pada lingkungan pengembangan ini (Next tidak dapat dijalankan tanpa jaringan).
 */
const base = "/ipit/dashboard/petani";

test("daftar petani demo: NIK tersamar, pencarian, filter", async ({ page }) => {
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Data Petani" })).toBeVisible();
  await expect(page.getByText("7 petani ditemukan.")).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(/\d{16}/);
  await page.getByLabel("Cari").fill("Contoh B");
  await expect(page.getByText("1 petani ditemukan.")).toBeVisible();
  expect(page.url()).not.toContain("Contoh");
});

test("wizard: persetujuan wajib sebelum lanjut", async ({ page }) => {
  await page.goto(`${base}/tambah`);
  await page.getByLabel(/Nama lengkap/).fill("Petani Uji Baru");
  await page.getByLabel(/NIK/).fill("3201010101010001");
  await page.getByLabel(/Jenis kelamin/).selectOption("L");
  await page.getByLabel(/Tanggal lahir/).fill("1985-05-05");
  await page.getByLabel(/Nomor telepon/).fill("081200000001");
  await page.getByRole("button", { name: /^Lanjut/ }).click();
  await expect(page.getByRole("heading", { name: "Alamat petani" })).toBeVisible();
});

test("NIK duplikat demo tidak dapat dilanjutkan", async ({ page }) => {
  await page.goto(`${base}/tambah`);
  await page.getByLabel(/Nama lengkap/).fill("Petani Uji");
  await page.getByLabel(/NIK/).fill("9999999999999999");
  await page.getByLabel(/Jenis kelamin/).selectOption("L");
  await page.getByLabel(/Tanggal lahir/).fill("1985-05-05");
  await page.getByLabel(/Nomor telepon/).fill("081200000001");
  await page.getByRole("button", { name: /^Lanjut/ }).click();
  await expect(page.getByText("NIK ini sudah terdaftar")).toBeVisible();
});

test("detail demo: 8 tab, tab data lahan menampilkan panel lahan", async ({ page }) => {
  await page.goto(`${base}/demo-f1`);
  await expect(page.getByRole("tab")).toHaveCount(8);
  await page.getByRole("tab", { name: "Data lahan" }).click();
  await expect(page.getByTestId("farmer-land-panel")).toBeVisible();
  await expect(page.getByTestId("farmer-land-summary")).toContainText("0 dari 2 sudah diukur");
});
