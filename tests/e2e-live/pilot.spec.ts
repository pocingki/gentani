import { test, expect, type Browser, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * Workflow Controlled Pilot — Next.js SUNGGUHAN + backend SUNGGUHAN (data sintetis). Membuktikan alur UI pencatatan evidence + verifikasi pihak kedua,
 * dan bahwa evidence otomatis (Playwright = lingkungan "ci") TIDAK menjadi PASS. Ini BUKAN evidence pilot: tidak ada uji staging/perangkat nyata di sini.
 */
async function login(page: Page, who: string) {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}
async function as(browser: Browser, who: string) { const ctx = await browser.newContext(); const page = await ctx.newPage(); await login(page, who); return { ctx, page }; }

test("pilot: 9 tahap tampil dengan status terhitung; MFA penanda tangan BLOCKED; reward produksi DISABLED; pilot belum selesai", async ({ page }) => {
  // Super Admin kedua (fixture uji) untuk tampilan baca: menyebar login antar akun (batas laju 10/menit per akun tetap berlaku).
  await login(page, "admin-2");
  await page.goto("/ipit/dashboard/pilot");
  await expect(page.getByRole("heading", { name: "Pilot Terkendali (Controlled Pilot)" })).toBeVisible();
  await expect(page.locator("[data-testid^=stage-]")).toHaveCount(9);
  await expect(page.getByTestId("stage-mfa").getByTestId("pilot-status").first()).toHaveText("BLOCKED");
  await expect(page.getByTestId("pilot-complete")).toHaveText("TIDAK");
  await expect(page.getByText("DISABLED", { exact: true })).toBeVisible();
});

test("pilot: evidence CI + verifikasi pihak kedua tetap NOT VERIFIED; BLOCKED dengan alasan tercatat", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "alur mutasi sekali; proyek mobile memeriksa tampilan");
  const sa = await as(browser, "admin");
  const p = sa.page;
  await p.goto("/ipit/dashboard/pilot/S-07");
  await expect(p.getByRole("heading", { name: /S-07 — Preflight mode produksi/ })).toBeVisible();
  await p.locator("#ev-env").selectOption("ci");
  await p.locator("#ev-target").fill("e2e-localhost");
  await p.locator("#ev-operator").fill("Playwright (otomatis)");
  await p.locator("#ev-appVersion").fill("e2e-lokal");
  await p.locator("#ev-result").selectOption("PASS");
  await p.locator("#ev-actual").fill("Preflight lokal e2e — bukan staging (sintetis).");
  await p.locator("#ev-files").setInputFiles({ name: "preflight.txt", mimeType: "text/plain", buffer: Buffer.from("preflight e2e: 0 FAIL teknis (sintetis, lokal)") });
  await p.getByRole("button", { name: "Simpan evidence" }).click();
  await expect(p.getByText("Evidence tercatat (append-only)")).toBeVisible();
  await expect(p.getByTestId("evidence-item")).toHaveCount(1);
  // pencatat tidak dapat memverifikasi sendiri
  await p.getByRole("button", { name: "Terima evidence" }).click();
  await expect(p.getByText(/pihak kedua, bukan pencatat/)).toBeVisible();
  // Super Admin LAIN menerima → tetap NOT VERIFIED karena lingkungan otomatis
  const pa = await as(browser, "admin-2");
  await pa.page.goto("/ipit/dashboard/pilot/S-07");
  await pa.page.getByRole("button", { name: "Terima evidence" }).click();
  await expect(pa.page.getByText("Verifikasi tercatat.")).toBeVisible();
  await pa.page.reload();
  await expect(pa.page.getByTestId("pilot-status").first()).toHaveText("NOT VERIFIED");
  await expect(pa.page.getByText(/bukan lingkungan nyata/).first()).toBeVisible();
  // BLOCKED dengan alasan
  await p.goto("/ipit/dashboard/pilot/INF-01");
  await p.locator("#ev-target").fill("host-kedua");
  await p.locator("#ev-operator").fill("Operator Uji");
  await p.locator("#ev-appVersion").fill("e2e-lokal");
  await p.locator("#ev-actual").fill("Host kedua untuk restore belum tersedia.");
  await p.locator("#ev-reason").fill("Menunggu pengadaan host kedua (sintetis e2e).");
  await p.getByRole("button", { name: "Simpan evidence" }).click();
  await expect(p.getByText("Evidence tercatat (append-only)")).toBeVisible();
  await expect(p.getByTestId("pilot-status").first()).toHaveText("BLOCKED");
  await sa.ctx.close(); await pa.ctx.close();
});
