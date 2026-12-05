import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";
import { createRequire } from "node:module";
import { join } from "node:path";
const sharp = createRequire(join(process.cwd(), "backend", "package.json"))("sharp");

/**
 * Akun, administrasi pengguna, dan notifikasi — Next.js SUNGGUHAN + backend SUNGGUHAN (seed sintetis @demo.ipit.local). Tanpa mock API.
 * Membuktikan: data dari server, tersimpan setelah muat ulang, hak akses per peran, dan menu hanya berisi modul yang benar-benar ada.
 */
test.describe.configure({ mode: "serial" });
test.beforeEach(({ }, ti) => test.skip(ti.project.name !== "desktop", "alur mutasi sekali (desktop)"));

const API = "http://localhost:4010";
const RUN = Date.now().toString().slice(-8);
const NEW_USER = `pendamping-uji-${RUN}@demo.ipit.local`;
const TEMP_PW = `Sementara-${RUN}!`;
const FINAL_PW = `Sandi-Akhir-${RUN}!`;

async function login(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto("/ipit/login");
  await page.getByLabel("Email atau nomor telepon").fill(email.includes("@") ? email : `${email}@demo.ipit.local`);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).not.toHaveURL(/\/ipit\/login/, { timeout: 20_000 });
}
async function token(request: APIRequestContext, email: string, password = SEED_PASSWORD) {
  const r = await request.post(`${API}/ipit/auth/token`, { data: { email, password } }); expect(r.status(), email).toBe(200); return (await r.json()).token as string;
}

test("menu: hanya modul yang benar-benar ada; Administrasi tampil untuk Super Admin", async ({ page }) => {
  await login(page, "admin");
  const nav = page.locator("aside[aria-label='Menu dashboard']");
  for (const label of ["Dashboard Nasional", "Manajemen Akun", "Pendaftaran Pemuda", "Pilot Terkendali", "Notifikasi", "Profil dan Pengaturan"]) await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
  for (const gone of ["AGRI Market", "Academy", "Kebutuhan dan Bantuan", "Insentif dan Penarikan"]) await expect(nav.getByRole("link", { name: gone })).toHaveCount(0);
  await expect(page.getByText(/mode demo|\(Demo\)/i)).toHaveCount(0);
  // Sisi pendamping (tanpa menu Administrasi) diperiksa pada akun baru di tes berikut — tidak menambah login akun seed (batas 10/menit per akun).
});

test("Super Admin membuat pengguna → tersimpan setelah muat ulang → atur ulang kata sandi → pengguna masuk dan mengganti kata sandinya di Profil", async ({ page, browser, request }) => {
  await login(page, "admin");
  await page.goto("/ipit/dashboard/pengguna");
  await page.getByRole("button", { name: "Tambah pengguna" }).click();
  await page.locator("#nu-name").fill(`Pendamping Uji ${RUN}`);
  await page.locator("#nu-email").fill(NEW_USER);
  await page.locator("#nu-role").selectOption("youth_companion");
  await page.locator("#nu-prov").fill("Provinsi Demo");
  await page.locator("#nu-pw").fill(`Awal-${RUN}-xyz!`);
  await page.getByRole("button", { name: "Simpan pengguna" }).click();
  await expect(page.getByText("Pengguna dibuat.")).toBeVisible();
  await page.reload();
  const row = page.getByTestId("user-row").filter({ hasText: NEW_USER });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Atur ulang kata sandi" }).click();
  await row.getByLabel("Kata sandi sementara (min. 10)").fill(TEMP_PW);
  await row.getByLabel("Alasan / rujukan verifikasi identitas").fill("Uji e2e: verifikasi identitas sintetis");
  await row.getByRole("button", { name: "Atur ulang", exact: true }).click();
  await expect(row.getByText("Kata sandi diatur ulang dan sesi pengguna dicabut.")).toBeVisible();

  const ctx = await browser.newContext(); const u = await ctx.newPage();
  await login(u, NEW_USER, TEMP_PW);
  await expect(u.locator("aside[aria-label='Menu dashboard']").getByRole("link", { name: "Pengguna", exact: true })).toHaveCount(0);
  await u.goto("/ipit/dashboard/pengguna");
  await expect(u.getByTestId("user-list")).toHaveCount(0); // pendamping tidak berhak: server menolak, tidak ada daftar
  await u.goto("/ipit/dashboard/profil");
  await expect(u.getByTestId("profile-email")).toHaveText(NEW_USER);
  await expect(u.getByTestId("profile-role")).toContainText("Pemuda Pendamping");
  await u.locator("#pw-current").fill("salah-salah-salah");
  await u.locator("#pw-new").fill(FINAL_PW); await u.locator("#pw-confirm").fill(FINAL_PW);
  await u.getByRole("button", { name: "Ganti kata sandi" }).click();
  await expect(u.getByText(/Kata sandi saat ini tidak sesuai/).first()).toBeVisible();
  await u.locator("#pw-current").fill(TEMP_PW);
  await u.locator("#pw-new").fill(FINAL_PW); await u.locator("#pw-confirm").fill(FINAL_PW);
  await u.getByRole("button", { name: "Ganti kata sandi" }).click();
  await expect(u.getByText("Kata sandi diganti.", { exact: false })).toBeVisible();
  await ctx.close();
  const r = await request.post(`${API}/ipit/auth/token`, { data: { email: NEW_USER, password: TEMP_PW } }); expect(r.status()).toBe(401);
  await token(request, NEW_USER, FINAL_PW);
});

test("notifikasi nyata: permintaan koreksi reviewer → pendamping melihatnya, menandai dibaca, status bertahan setelah muat ulang", async ({ page, request }) => {
  // pendamping-1 masuk SEKALI lewat UI; panggilan API memakai sesi cookie yang sama + header CSRF (seperti frontend) — batas login 10/menit per akun tetap berlaku.
  await login(page, "pendamping-1");
  const c = (extra: Record<string, string> = {}) => ({ "X-IPIT-CSRF": "1", ...extra });
  const farmers = await (await page.request.post(`${API}/ipit/farmers/search`, { headers: c(), data: { query: "Petani Demo A", page: 1, pageSize: 5 } })).json();
  const farmerId = farmers.items[0].id as string;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const cr = await page.request.post(`${API}/ipit/activity-reports`, { headers: c({ "Idempotency-Key": `notif-${RUN}` }), data: {
    farmerId, type: "pelatihan-edukasi", date: today, startTime: "08:00", endTime: "09:00", title: `Pemupukan uji notifikasi ${RUN}`, description: "Pelatihan pemupukan susulan bagi petani sesuai jadwal; data uji sintetis e2e.",
    provinceName: "Provinsi Demo", regencyName: "Kabupaten Demo", landParcelId: null, businessUnitId: null, commodityId: null, cycleId: null, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 5 }, outcome: "", followUp: "" } });
  expect(cr.status(), await cr.text()).toBe(201); const rep = await cr.json();
  // bukti lapangan wajib: satu jepretan kamera aplikasi (JPEG tanpa EXIF + titik GPS & waktu jepret)
  const px = Buffer.alloc(320 * 320 * 3, 90); for (let i = 0; i < px.length; i += 7) px[i] = (i * 31 + RUN.length) & 255;
  const photo = await sharp(px, { raw: { width: 320, height: 320, channels: 3 } }).jpeg({ quality: 80 }).toBuffer();
  const attId = `att-notif-${RUN}`;
  const up = await page.request.post(`${API}/ipit/activity-reports/${rep.id}/attachments`, { headers: c({ "Idempotency-Key": attId }), multipart: {
    file: { name: "foto.jpg", mimeType: "image/jpeg", buffer: photo },
    metadata: JSON.stringify({ id: attId, fileName: "foto.jpg", mimeType: "image/jpeg", capture: { source: "camera", lat: -6.9, lng: 107.6, accuracyM: 5, capturedAt: new Date().toISOString() } }) } });
  expect(up.status(), await up.text()).toBe(201); const withPhoto = await up.json();
  const sub = await page.request.post(`${API}/ipit/activity-reports/${rep.id}/submit`, { headers: c({ "Idempotency-Key": `notif-${RUN}:s` }), data: { expectedVersion: withPhoto.version } });
  expect(sub.status(), await sub.text()).toBe(200); const s = await sub.json();
  const rv = await token(request, "reviewer@demo.ipit.local");
  const nc = await request.post(`${API}/ipit/activity-reports/${rep.id}/needs-correction`, { headers: { authorization: `Bearer ${rv}` }, data: { reason: "Mohon lengkapi foto dokumentasi", expectedVersion: s.version } });
  expect(nc.status(), await nc.text()).toBe(200);

  await page.goto("/ipit/dashboard/notifikasi");
  const item = page.getByTestId("notification-item").filter({ hasText: `Pemupukan uji notifikasi ${RUN}` });
  await expect(item).toBeVisible();
  await expect(item.getByRole("link")).toHaveAttribute("href", `/ipit/dashboard/laporan/${rep.id}`);
  await item.getByRole("button", { name: "Tandai dibaca" }).click();
  await expect(item.getByRole("button", { name: "Tandai dibaca" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("notification-item").filter({ hasText: `Pemupukan uji notifikasi ${RUN}` }).getByRole("button", { name: "Tandai dibaca" })).toHaveCount(0);
  // pemilik lain (Super Admin) tidak melihat notifikasi pendamping
  const sa = await token(request, "admin@demo.ipit.local");
  const list2 = await (await request.get(`${API}/ipit/notifications`, { headers: { authorization: `Bearer ${sa}` } })).json();
  expect(list2.items.some((n: { description: string }) => n.description.includes(RUN))).toBe(false);
});
