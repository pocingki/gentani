import { test, expect, type Page } from "@playwright/test";

/**
 * Deployment TANPA alamat server (NEXT_PUBLIC_IPIT_API_URL kosong) + situs publik.
 * Mode demo sudah dihapus: tanpa server, aplikasi menampilkan galat konfigurasi yang jujur — tidak ada data, angka, atau sesi pengganti.
 * Alur operasional dengan backend sungguhan diuji di tests/e2e-live.
 */
const BANNED = /(demo|dummy|mock|sample data|fake data|coming soon|segera hadir|prototipe|prototype|simulasi|data contoh|modul dalam pengembangan)/i;
async function bodyText(page: Page) { return (await page.locator("body").innerText()).replace(/s+/g, " "); }

test("halaman publik: tanpa istilah demo/contoh/segera hadir, tanpa modul yang tidak tersedia", async ({ page }) => {
  for (const path of ["/", "/ipit", "/ipit/register", "/ipit/login", "/ipit/application-status"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.locator("aside[aria-label='Menu dashboard']")).toHaveCount(0);
    const text = await bodyText(page);
    expect(text, path).not.toMatch(BANNED);
    expect(text, path).not.toMatch(/AGRI Market|Academy|Insentif dan Penarikan/);
  }
});

test("login tanpa server: peringatan konfigurasi tampil, tidak ada tombol masuk pratinjau", async ({ page }) => {
  await page.goto("/ipit/login");
  await expect(page.getByRole("alert").filter({ hasText: "Server IPIT belum dikonfigurasi" })).toBeVisible();
  await expect(page.getByRole("button", { name: /pratinjau|demo/i })).toHaveCount(0);
});

test("dashboard tanpa server: gerbang sesi menampilkan galat nyata — tanpa data, menu, atau angka pengganti", async ({ page }) => {
  for (const path of ["/ipit/dashboard", "/ipit/dashboard/nasional", "/ipit/dashboard/provinsi", "/ipit/dashboard/lapangan", "/ipit/dashboard/pendamping", "/ipit/dashboard/notifikasi", "/ipit/dashboard/profil", "/ipit/dashboard/pengguna"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Sesi tidak dapat diperiksa" }), path).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "belum dikonfigurasi" })).toBeVisible();
    await expect(page.locator("aside[aria-label='Menu dashboard']")).toHaveCount(0);
    expect(await bodyText(page)).not.toMatch(/Petani Aktif|Mode demo/);
  }
});

test("rute modul tanpa backend sudah dihapus (404), bukan halaman 'dalam pengembangan'", async ({ page }) => {
  for (const path of ["/ipit/dashboard/academy", "/ipit/dashboard/agri-market", "/ipit/dashboard/insentif", "/ipit/dashboard/kebutuhan"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(404);
  }
});
