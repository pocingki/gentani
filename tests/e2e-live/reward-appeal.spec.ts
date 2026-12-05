import { test, expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * Pengaturan reward (Super Admin) + banding reward — Next.js SUNGGUHAN + backend SUNGGUHAN, akun uji sintetis @demo.ipit.local.
 * Berjalan setelah field-flow.spec.ts (urutan berkas; workers=1): memakai entri ledger "Menunggu" dari laporan uji di sana.
 */
const API = "http://localhost:4010";
test.beforeEach(({ }, ti) => test.skip(ti.project.name !== "desktop", "alur dijalankan sekali (desktop)"));

async function login(page: Page, who: string) {
  await page.context().clearCookies();
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}
async function token(page: Page, who: string) {
  const r = await page.request.post(`${API}/ipit/auth/token`, { data: { email: `${who}@demo.ipit.local`, password: SEED_PASSWORD } });
  expect(r.status()).toBe(200); return (await r.json()).token as string;
}

test("BANDING: reward ditolak reviewer → pendamping mengajukan banding dari Reward Saya → Admin Provinsi (independen) menangani & mengabulkan → reward kembali Menunggu", async ({ page }) => {
  const rv = await token(page, "reviewer");
  const led = await (await page.request.get(`${API}/ipit/rewards/ledger?status=pending`, { headers: { authorization: `Bearer ${rv}` } })).json();
  const entry = (led.items as { id: string; reportTitle: string }[])[0];
  test.skip(!entry, "tidak ada entri reward Menunggu (jalankan bersama field-flow.spec.ts)");
  const rej = await page.request.post(`${API}/ipit/rewards/${entry!.id}/decision`, { headers: { authorization: `Bearer ${rv}` }, data: { action: "reject", reason: "Bukti kurang (uji E2E banding)" } });
  expect(rej.status()).toBe(200);

  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/ledger-reward");
  const item = page.locator("main li").filter({ hasText: entry!.reportTitle }).filter({ hasText: "Ditolak" }).first();
  await item.getByRole("button", { name: "Ajukan banding" }).click({ timeout: 20_000 });
  await item.getByLabel(/Alasan — Ajukan banding/).fill("Foto bukti sudah lengkap dan sesuai lokasi (uji E2E)");
  await item.getByRole("button", { name: "Konfirmasi: Ajukan banding" }).click();
  await expect(page.getByText("Banding diajukan.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/ipit/dashboard/banding");
  const ap = page.locator("main li").filter({ hasText: entry!.reportTitle }).first();
  await expect(ap).toContainText("Menunggu ditangani", { timeout: 15_000 });
  await expect(ap.getByRole("button", { name: "Tarik banding" })).toBeVisible();
  await expect(ap.getByRole("button", { name: "Mulai tangani" })).toHaveCount(0);

  await login(page, "admin-provinsi");
  await page.goto("/ipit/dashboard/banding");
  const ap2 = page.locator("main li").filter({ hasText: entry!.reportTitle }).first();
  await ap2.getByRole("button", { name: "Mulai tangani" }).click({ timeout: 20_000 });
  await expect(ap2).toContainText("Sedang ditinjau", { timeout: 15_000 });
  await ap2.getByRole("button", { name: "Kabulkan banding" }).click();
  await ap2.getByLabel(/Uraian keputusan/).fill("Bukti foto memadai setelah diperiksa ulang (uji E2E)");
  await ap2.getByRole("button", { name: "Simpan keputusan" }).click();
  await expect(ap2).toContainText("Dikabulkan", { timeout: 15_000 });
  await page.goto("/ipit/dashboard/ledger-reward");
  await expect(page.locator("main li").filter({ hasText: entry!.reportTitle }).first()).toContainText(/Menunggu|Ditahan/, { timeout: 15_000 });
});

test("PENGATURAN REWARD: Super Admin menetapkan nominal seragam lewat UI (validasi, riwayat); Reviewer tidak dapat membuka halaman", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/ipit/dashboard/pengaturan-reward");
  await expect(page.getByRole("heading", { name: "Pengaturan Reward" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Simpan nominal" }).click();
  await expect(page.getByRole("alert").first()).toContainText("Isi nominal");
  await page.getByLabel("Nominal per laporan (Rp)").fill("50000");
  await page.getByLabel("Dasar keputusan", { exact: true }).fill("SK-UJI/E2E/2026");
  await page.getByLabel("Alasan perubahan").fill("Penetapan nominal uji E2E");
  await page.getByRole("button", { name: "Simpan nominal" }).click();
  await expect(page.locator("main")).toContainText(/Rp\s?50\.000/, { timeout: 15_000 });
  await expect(page.locator("main")).toContainText("SK-UJI/E2E/2026");
  await expect(page.locator("main")).toContainText("Berlaku");
  const set = await (await page.request.get(`${API}/ipit/reward-settings`)).json();
  expect(set.current.amountIdr).toBe(50000);

  await login(page, "reviewer");
  await page.goto("/ipit/dashboard/pengaturan-reward");
  await expect(page.getByRole("heading", { name: "Halaman di luar kewenangan Anda" })).toBeVisible();
});

test("PERSETUJUAN PETANI: pendamping mencabut persetujuan lewat UI → status Dicabut & penambahan data ditolak server → catat persetujuan baru → Berlaku", async ({ page }) => {
  const t = await token(page, "pendamping-1");
  const res = await (await page.request.post(`${API}/ipit/farmers/search`, { headers: { authorization: `Bearer ${t}` }, data: { pageSize: 50 } })).json();
  const f = (res.items as { id: string }[])[0];
  test.skip(!f, "tidak ada petani dampingan (jalankan bersama field-flow.spec.ts)");
  await login(page, "pendamping-1");
  await page.goto(`/ipit/dashboard/petani/${encodeURIComponent(f!.id)}`);
  await page.getByRole("tab", { name: "Dokumen dan persetujuan" }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel).toContainText("Berlaku", { timeout: 15_000 });
  await panel.getByRole("button", { name: "Cabut persetujuan" }).click();
  await panel.getByRole("button", { name: "Simpan: Cabut persetujuan" }).click();
  await expect(panel.getByRole("alert")).toContainText("Pilih cara");
  await panel.getByLabel("Cara disampaikan").selectOption("lisan-direkam");
  await panel.getByLabel(/Alasan pencabutan/).fill("Petani meminta datanya tidak diolah lagi (uji E2E)");
  await panel.getByRole("button", { name: "Simpan: Cabut persetujuan" }).click();
  await expect(panel).toContainText("Dicabut", { timeout: 15_000 });
  const blocked = await page.request.post(`${API}/ipit/land`, { headers: { authorization: `Bearer ${t}` }, data: { farmerId: f!.id, name: "Lahan setelah cabut" } });
  expect(blocked.status()).toBe(409); expect((await blocked.json()).code).toBe("CONSENT_REQUIRED");
  await panel.getByRole("button", { name: "Catat persetujuan baru" }).click();
  await panel.getByLabel("Cara disampaikan").selectOption("tertulis");
  await panel.getByRole("button", { name: "Simpan: Catat persetujuan baru" }).click();
  await expect(panel).toContainText("Berlaku", { timeout: 15_000 });
});
