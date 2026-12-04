import { test, expect, type Browser, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * UI persetujuan keputusan pemilik + MFA — Next.js SUNGGUHAN + backend SUNGGUHAN (data sintetis, tanpa mock API).
 * Approver ditunjuk lewat CLI operator di backend/scripts/e2e-server.ts (reviewer & admin-provinsi, hanya DEC-13). Super Admin TIDAK ditunjuk.
 * DEC-13 dipakai karena tidak bernilai/tidak memengaruhi alur lain. Kode TOTP dihitung di tes dari kunci yang ditampilkan UI saat pendaftaran
 * (sama seperti aplikasi autentikator). Alur lengkap hanya di proyek desktop (status DB berlanjut antar-proyek); mobile memeriksa tampilan responsif.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function totp(secretB32: string, at = Date.now()): string {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of secretB32.replace(/\s/g, "")) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", Buffer.from(out)).update(c).digest(); const o = h[h.length - 1]! & 15;
  return String((((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!) % 1_000_000).padStart(6, "0");
}
/** Kode langkah berikutnya (diterima server dalam jendela ±1) agar tidak bentrok dengan kode yang baru dipakai (anti-replay). */
const nextOtp = (secret: string) => totp(secret, Date.now() + 30_000);

async function login(page: Page, who: string) {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
  await page.locator("#password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}
async function as(browser: Browser, who: string) { const ctx = await browser.newContext(); const page = await ctx.newPage(); await login(page, who); return { ctx, page }; }

async function enrollMfa(page: Page): Promise<string> {
  await page.goto("/ipit/dashboard/keamanan");
  await expect(page.getByRole("heading", { name: "Keamanan Akun (MFA)" })).toBeVisible();
  await page.locator("#enr-pw").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Mulai pendaftaran MFA" }).click();
  await expect(page.getByText("Kunci penyiapan (rahasia")).toBeVisible();
  await expect(page.getByText("•••• ••••")).toBeVisible(); // rahasia disembunyikan secara bawaan
  await page.getByRole("button", { name: "Tampilkan kunci" }).click();
  const secret = (await page.locator("p.font-mono").first().innerText()).replace(/\s/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await page.locator("#act-code").fill(totp(secret));
  await page.getByRole("button", { name: "Aktifkan MFA" }).click();
  await expect(page.getByRole("heading", { name: "Simpan kode pemulihan" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Kode pemulihan" }).getByRole("listitem")).toHaveCount(10);
  await page.getByLabel("Saya sudah menyimpan kode pemulihan.").check();
  await page.getByRole("button", { name: "Selesai" }).click();
  await expect(page.getByRole("heading", { name: "MFA aktif" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(secret); // rahasia tidak ditampilkan lagi
  return secret;
}
async function approve(page: Page, secret: string, expectText: RegExp) {
  await page.goto("/ipit/dashboard/keputusan/DEC-13");
  await page.getByRole("button", { name: "Muat & verifikasi dokumen" }).click();
  await expect(page.getByText("SHA-256 dokumen yang diunduh cocok")).toBeVisible();
  await page.getByRole("button", { name: "Setujui…" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("checkbox").check();
  await dlg.getByLabel("Kata sandi akun").fill(SEED_PASSWORD);
  await dlg.getByLabel("Kode MFA (6 digit)").fill(nextOtp(secret));
  await dlg.getByRole("button", { name: "Setujui", exact: true }).click();
  await expect(dlg.getByRole("status")).toContainText(expectText);
  await dlg.getByRole("button", { name: "Tutup", exact: true }).click();
}

test("UI governance: MFA approver → proposal Super Admin → OTP salah ditolak → 1/2 belum berlaku → 2/2 disetujui & terverifikasi", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "alur mutasi sekali; proyek mobile memeriksa tampilan");
  test.setTimeout(180_000);
  const ap1 = await as(browser, "reviewer"); const ap2 = await as(browser, "admin-provinsi"); const sa = await as(browser, "admin");
  try {
    // Menu tampil sesuai penunjukan (UX), bukan peran semata; Super Admin tetap melihat register sebagai pengusul
    await expect(ap1.page.getByRole("link", { name: "Keputusan Pemilik" }).first()).toBeAttached();
    // Approver belum MFA: diberi peringatan dan tombol persetujuan nonaktif
    await ap1.page.goto("/ipit/dashboard/keputusan");
    await expect(ap1.page.getByText("MFA belum aktif")).toBeVisible();
    const s1 = await enrollMfa(ap1.page); const s2 = await enrollMfa(ap2.page);

    // Super Admin mengajukan proposal DEC-13 + dokumen (hash dihitung server)
    await sa.page.goto("/ipit/dashboard/keputusan");
    await expect(sa.page.getByText("Peran Super Admin tidak otomatis berwenang menyetujui")).toBeVisible();
    await expect(sa.page.getByRole("list", { name: "Daftar keputusan" }).getByRole("listitem")).toHaveCount(18);
    await sa.page.goto("/ipit/dashboard/keputusan/DEC-13");
    await sa.page.getByLabel("Ringkasan isi keputusan").fill("Permintaan tambahan kapasitas dilakukan manual (SINTETIS E2E).");
    await sa.page.getByLabel("Tanggal keputusan (WIB)").fill("2026-06-01");
    await sa.page.getByLabel("Nomor surat / notulen").fill("NOTULEN-SINTETIS-E2E");
    await sa.page.getByLabel("Dokumen keputusan (PDF disarankan)").setInputFiles({ name: "keputusan-sintetis.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% sintetis e2e ${Date.now()}\n%%EOF\n`) });
    await sa.page.getByRole("button", { name: "Ajukan proposal" }).click();
    await expect(sa.page.getByRole("heading", { name: "Proposal terbuka — versi 1" })).toBeVisible();
    await expect(sa.page.getByText("Belum memenuhi kuorum: 0 dari 2 persetujuan")).toBeVisible();
    await expect(sa.page.getByRole("button", { name: "Setujui…" })).toHaveCount(0); // pengusul & tidak ditunjuk

    // Approver 1: OTP salah → ditolak dengan pesan; lalu OTP sah → 1/2
    await ap1.page.goto("/ipit/dashboard/keputusan/DEC-13");
    await ap1.page.getByRole("button", { name: "Muat & verifikasi dokumen" }).click();
    await expect(ap1.page.getByText("SHA-256 dokumen yang diunduh cocok")).toBeVisible();
    await ap1.page.getByRole("button", { name: "Setujui…" }).click();
    const dlg = ap1.page.getByRole("dialog");
    await dlg.getByRole("checkbox").check(); await dlg.getByLabel("Kata sandi akun").fill(SEED_PASSWORD);
    const good = nextOtp(s1); await dlg.getByLabel("Kode MFA (6 digit)").fill(good === "000000" ? "000001" : "000000");
    await dlg.getByRole("button", { name: "Setujui", exact: true }).click();
    await expect(dlg.getByRole("alert")).toContainText("Kode MFA salah");
    await dlg.getByRole("button", { name: "Batal" }).click();
    await approve(ap1.page, s1, /Menunggu approver lain/);
    await ap1.page.reload();
    await expect(ap1.page.getByText("Belum memenuhi kuorum: 1 dari 2 persetujuan")).toBeVisible();
    await expect(ap1.page.getByText("Anda sudah menyetujui proposal ini.")).toBeVisible();

    // Approver 2 → kuorum → disetujui & terverifikasi server
    await approve(ap2.page, s2, /Kuorum tercapai/);
    await ap2.page.reload();
    await expect(ap2.page.getByText("Disetujui & terverifikasi").first()).toBeVisible();
    await expect(ap2.page.getByRole("heading", { name: "Keputusan yang berlaku" })).toBeVisible();
    await ap2.page.goto("/ipit/dashboard/keputusan");
    await expect(ap2.page.getByRole("link", { name: /DEC-13/ })).toContainText("Disetujui & terverifikasi");
    await expect(ap2.page.getByRole("link", { name: /DEC-01/ })).toContainText("Menunggu keputusan pemilik");
  } finally { await Promise.all([ap1.ctx.close(), ap2.ctx.close(), sa.ctx.close()]); }
});

test("UI governance tanpa wewenang: pendamping tidak melihat menu dan register ditolak server", async ({ page }) => {
  await login(page, "pendamping-1");
  await expect(page.getByRole("link", { name: "Keputusan Pemilik" })).toHaveCount(0);
  await page.goto("/ipit/dashboard/keputusan");
  await expect(page.getByText(/hanya untuk Super Admin dan approver|tidak (diizinkan|berhak)/i).first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Daftar keputusan" })).toHaveCount(0);
});

test("UI governance responsif: register terbaca tanpa geser horizontal", async ({ page }) => {
  await login(page, "reviewer");
  await page.goto("/ipit/dashboard/keputusan");
  await expect(page.getByRole("list", { name: "Daftar keputusan" }).getByRole("listitem")).toHaveCount(18);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
