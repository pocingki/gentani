import { test, expect, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * Pengaturan AI (Super Admin) — Next.js SUNGGUHAN + backend SUNGGUHAN + penyedia AI TIRUAN lokal (format kompatibel-OpenAI, data sintetis).
 * Berkas "zz-" agar berjalan TERAKHIR (urutan berkas; workers=1): setelah disimpan, kanal AI aktif untuk sisa proses E2E.
 * Membuktikan: dua kanal terpisah, validasi, API key tidak pernah tampil lagi (hanya 4 karakter terakhir), uji koneksi sungguhan ke alamat API.
 */
const API = "http://localhost:4010";
test.beforeEach(({ }, ti) => test.skip(ti.project.name !== "desktop", "alur dijalankan sekali (desktop)"));
let fake: Server; let seenAuth: string[] = [];
test.beforeAll(async () => {
  fake = createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
      seenAuth.push(String(req.headers.authorization)); const b = JSON.parse(body || "{}");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ model: b.model, choices: [{ message: { content: JSON.stringify({ ok: true, note: "siap" }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    });
  });
  await new Promise<void>((r) => fake.listen(4099, "127.0.0.1", r));
});
test.afterAll(() => new Promise<void>((r) => fake.close(() => r())));

async function login(page: Page, who: string) {
  await page.context().clearCookies();
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}

test("PENGATURAN AI: Super Admin mengisi AI Teks & AI Gambar (API key berbeda) → aktif → uji koneksi berhasil; kunci tidak tampil lagi; Admin Provinsi ditolak", async ({ page }) => {
  seenAuth = [];
  await login(page, "admin-2");
  await page.goto("/ipit/dashboard/pengaturan-ai");
  await expect(page.getByRole("heading", { name: "Pengaturan AI" })).toBeVisible();
  for (const t of ["Agen Data Petani", "Agen Aktivitas Lapangan", "Agen Verifikasi Bukti", "Agen Kelayakan Reward"]) await expect(page.getByText(t, { exact: true })).toBeVisible();
  const card = (label: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  const fill = async (label: string, model: string, key: string) => {
    const c = card(label);
    await c.getByLabel("Alamat API").fill("http://127.0.0.1:4099/v1");
    await c.getByLabel("Nama model").fill(model);
    await c.getByLabel("API key").fill(key);
    await c.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByText(`${label} disimpan dan aktif.`, { exact: false })).toBeVisible({ timeout: 15_000 });
  };
  // validasi: simpan tanpa isi
  await card("AI Teks").getByRole("button", { name: "Simpan" }).click();
  await expect(card("AI Teks").getByRole("alert")).toBeVisible();
  await fill("AI Teks", "model-teks-uji", "sk-uji-teks-AAAA1111");
  await fill("AI Gambar", "model-gambar-uji", "sk-uji-gambar-BBBB2222");
  await expect(card("AI Teks").getByText("Aktif", { exact: true })).toBeVisible();
  await expect(card("AI Gambar").getByLabel("API key")).toHaveAttribute("placeholder", /…2222/);
  expect(await page.content()).not.toContain("sk-uji-gambar-BBBB2222");
  await card("AI Gambar").getByRole("button", { name: "Uji koneksi" }).click();
  await expect(card("AI Gambar").getByText(/Terhubung\. Model model-gambar-uji/)).toBeVisible({ timeout: 20_000 });
  expect(seenAuth).toContain("Bearer sk-uji-gambar-BBBB2222"); // kanal gambar memakai kuncinya sendiri
  // Diagnosis bertahap tampil (penyedia tiruan lokal berformat OpenAI → jalur provider nyata, bukan ScriptedProvider).
  const res = card("AI Gambar").getByTestId("ai-test-image");
  for (const k of ["reachable", "auth", "model", "request", "response"]) await expect(res.locator(`[data-stage="${k}"]`)).toHaveAttribute("data-status", "ok");
  await expect(res).not.toContainText("penyedia AI tiruan");

  await login(page, "admin-provinsi");
  await page.goto("/ipit/dashboard/pengaturan-ai");
  await expect(page.getByRole("heading", { name: "Halaman di luar kewenangan Anda" })).toBeVisible();
  expect((await page.request.get(`${API}/ipit/ai-settings`)).status()).toBe(403);
});
