import { test, expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * Dashboard & menu PER PERAN — Next.js SUNGGUHAN + backend SUNGGUHAN (akun uji sintetis @demo.ipit.local dari seed E2E; bukan data operasional).
 * Membuktikan: login → dashboard peran masing-masing; menu berbeda; URL terlarang ditolak (halaman tidak dirender);
 * endpoint terlarang ditolak server (403) walau dipanggil langsung dengan sesi yang sah.
 */
const API = "http://localhost:4010";
async function login(page: Page, who: string) {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}
const menu = (page: Page) => page.locator("aside[aria-label='Menu dashboard'] nav a");
async function menuHrefs(page: Page) { await expect(menu(page).first()).toBeAttached(); return menu(page).evaluateAll((as) => as.map((a) => a.getAttribute("href"))); }
async function denied(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Halaman di luar kewenangan Anda" }), path).toBeVisible();
}
const api = (page: Page, path: string) => page.request.get(`${API}${path}`);

test("Super Admin: login → Dashboard Nasional; menu nasional lengkap termasuk pilot; API nasional 200", async ({ page }) => {
  // Super Admin kedua (fixture uji): menyebar login antar akun — batas laju login 10/menit per akun tetap berlaku.
  await login(page, "admin-2");
  await expect(page).toHaveURL(/\/ipit\/dashboard\/nasional$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Dashboard Nasional" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rincian per provinsi" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Provinsi Demo — tampilkan di peta/ })).toBeVisible();
  // Peta seluruh Indonesia + lahan terverifikasi
  await expect(page.getByRole("heading", { name: "Peta lahan terverifikasi" })).toBeVisible();
  await expect(page.getByTestId("national-land-summary")).toContainText("lahan terverifikasi", { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Peta Indonesia: lokasi lahan terverifikasi" })).toBeVisible({ timeout: 20_000 });
  const lm = await api(page, "/ipit/dashboard/national/lands"); expect(lm.status()).toBe(200);
  for (const it of (await lm.json()).items as { geometry: { type: string } }[]) expect(it.geometry.type).toBe("Polygon");
  const h = await menuHrefs(page);
  for (const p of ["nasional", "pengguna", "pendamping", "jejak-audit", "pilot", "keamanan", "pengaturan-reward", "pengaturan-ai", "banding"]) expect(h, p).toContain(`/ipit/dashboard/${p}`);
  expect(h).not.toContain("/ipit/dashboard/lapangan");
  expect((await api(page, "/ipit/dashboard/national")).status()).toBe(200);
  // Super Admin dapat membuka satu provinsi dari tabel nasional
  // Klik nama provinsi → peta di atas menyorot & memperbesar ke lahan terverifikasi provinsi itu
  await page.getByRole("button", { name: /^Provinsi Demo — tampilkan di peta/ }).click();
  await expect(page.getByTestId("map-focus")).toContainText("Provinsi Demo");
  await expect(page.getByRole("button", { name: /^Provinsi Demo — tampilkan di peta/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Tampilkan seluruh Indonesia" }).click();
  await expect(page.getByTestId("map-focus")).toHaveCount(0);
  // Tautan "Dasbor" tetap membuka dasbor provinsi
  await page.getByRole("link", { name: "Dasbor provinsi Provinsi Demo" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard Provinsi Provinsi Demo" })).toBeVisible();
  await denied(page, "/ipit/dashboard/lapangan");
});

test("Admin Provinsi: login → Dashboard Provinsi; tanpa menu Super Admin; URL & API Super Admin/pilot ditolak", async ({ page }) => {
  await login(page, "admin-provinsi");
  await expect(page).toHaveURL(/\/ipit\/dashboard\/provinsi$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Dashboard Provinsi Provinsi Demo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pemuda pendamping" })).toBeVisible();
  const h = await menuHrefs(page);
  for (const p of ["provinsi", "pendamping", "petani", "tinjauan", "pendaftaran"]) expect(h, p).toContain(`/ipit/dashboard/${p}`);
  for (const p of ["nasional", "pengguna", "jejak-audit", "pilot", "diagnostik-perangkat", "pengaturan-reward", "pengaturan-ai"]) expect(h, p).not.toContain(`/ipit/dashboard/${p}`);
  for (const p of ["/ipit/dashboard/nasional", "/ipit/dashboard/pengguna", "/ipit/dashboard/jejak-audit", "/ipit/dashboard/pilot", "/ipit/dashboard/pilot/S-01", "/ipit/dashboard/lapangan", "/ipit/dashboard/pengaturan-reward"]) await denied(page, p);
  for (const p of ["/ipit/dashboard/national", "/ipit/pilot/workflow", "/ipit/admin/users", "/ipit/audit", "/ipit/dashboard/province?province=Provinsi%20Lain"]) expect((await api(page, p)).status(), p).toBe(403);
  expect((await api(page, "/ipit/companions")).status()).toBe(200);
});

test("Pemuda Pendamping: login → Beranda Lapangan; menu lapangan saja; fitur Admin Provinsi/Super Admin ditolak (URL & API)", async ({ page }) => {
  await login(page, "pendamping-1");
  await expect(page).toHaveURL(/\/ipit\/dashboard\/lapangan$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Laporan yang perlu dikoreksi" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lahan yang perlu disurvei / diukur GPS" })).toBeVisible();
  const h = await menuHrefs(page);
  expect(h).toEqual(["/ipit/dashboard/lapangan", "/ipit/dashboard/petani", "/ipit/dashboard/lahan", "/ipit/dashboard/unit-usaha", "/ipit/dashboard/laporan", "/ipit/dashboard/ledger-reward", "/ipit/dashboard/banding", "/ipit/dashboard/notifikasi", "/ipit/dashboard/keamanan", "/ipit/dashboard/profil"]);
  for (const p of ["/ipit/dashboard/nasional", "/ipit/dashboard/provinsi", "/ipit/dashboard/pendamping", "/ipit/dashboard/pendaftaran", "/ipit/dashboard/tinjauan", "/ipit/dashboard/operasi", "/ipit/dashboard/pilot", "/ipit/dashboard/pengguna"]) await denied(page, p);
  for (const p of ["/ipit/dashboard/national", "/ipit/dashboard/province", "/ipit/companions", "/ipit/dashboard/operations", "/ipit/pilot/workflow", "/ipit/registrations", "/ipit/review/queue"]) expect((await api(page, p)).status(), p).toBe(403);
  expect((await api(page, "/ipit/dashboard/field")).status()).toBe(200);
});

test("Reviewer: login → antrean tinjauan; tanpa dasbor nasional/provinsi/lapangan & pilot", async ({ page }) => {
  await login(page, "reviewer");
  await expect(page).toHaveURL(/\/ipit\/dashboard\/tinjauan$/, { timeout: 20_000 });
  for (const p of ["/ipit/dashboard/nasional", "/ipit/dashboard/provinsi", "/ipit/dashboard/lapangan", "/ipit/dashboard/pilot"]) await denied(page, p);
});
