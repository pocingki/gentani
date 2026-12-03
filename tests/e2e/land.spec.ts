import { test, expect } from "@playwright/test";

/**
 * Spec untuk Next sungguhan (mode demo: NEXT_PUBLIC_IPIT_API_URL kosong; NEXT_PUBLIC_MAP_STYLE_URL kosong).
 * STATUS: ditulis, BELUM dijalankan pada lingkungan pengembangan ini (Next/Playwright tidak dapat dipasang tanpa jaringan).
 * Peta MapLibre nyata tidak diuji di sini; hanya status konfigurasi.
 */
const base = "/ipit/dashboard/lahan";

test("daftar lahan demo: tanpa koordinat/luas karangan, label DEMO", async ({ page }) => {
  await page.goto(base);
  await expect(page.getByRole("heading", { name: /lahan/i }).first()).toBeVisible();
  await expect(page.getByText(/belum diukur/i).first()).toBeVisible();
  await expect(page.getByText(/DEMO/i).first()).toBeVisible();
});

test("detail lahan: arti status, riwayat geometri, unit usaha belum tersedia", async ({ page }) => {
  await page.goto(`${base}/demo-l1`);
  await expect(page.getByText("Arti status saat ini")).toBeVisible();
  await expect(page.getByText(/Belum ada revisi geometri/)).toBeVisible();
  await expect(page.getByText(/belum tersedia/).first()).toBeVisible();
});

test("peta tanpa NEXT_PUBLIC_MAP_STYLE_URL menampilkan status konfigurasi", async ({ page }) => {
  await page.goto(`${base}/demo-l1/peta`);
  await expect(page.getByTestId("map-config-missing")).toBeVisible();
});

test("tambah lahan dari farmerId: petani terisi", async ({ page }) => {
  await page.goto(`${base}/tambah?farmerId=demo-f1`);
  await expect(page.getByTestId("picked-farmer")).toContainText("Petani Contoh A");
});

test.describe("survei GPS (geolocation dipalsukan Playwright)", () => {
  test.use({ permissions: ["geolocation"], geolocation: { latitude: -7, longitude: 110, accuracy: 5 } });
  test("rekam 3 titik lalu tutup poligon", async ({ page, context }) => {
    await page.goto(`${base}/demo-l1/ukur`);
    await page.getByRole("button", { name: "Mulai merekam" }).click();
    for (const [la, lo] of [[-7, 110], [-7, 110.0009], [-7.0009, 110.0009]]) {
      await context.setGeolocation({ latitude: la, longitude: lo, accuracy: 5 });
      await page.waitForTimeout(500);
      await page.getByRole("button", { name: "Catat titik" }).click();
    }
    await expect(page.getByTestId("sv-count")).toHaveText("3");
    await page.getByRole("button", { name: "Tutup poligon" }).click();
    await expect(page.getByTestId("sv-phase")).toContainText("ditutup");
  });
});
