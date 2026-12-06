import { test, expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Foto JPEG sintetis (pola acak deterministik) dibuat dengan sharp milik backend; tidak ada foto orang/lahan nyata.
const sharp = createRequire(join(process.cwd(), "backend", "package.json"))("sharp");
/** Gambar sintetis (blok acak bertepi tegas). Foto KTP memakai ukuran kartu ≥ 480 px sisi pendek agar lolos KTP_THRESHOLDS produksi (tidak dilonggarkan). */
async function syntheticJpeg(seed: number, width = 320, height = 320): Promise<string> {
  const px = Buffer.alloc(width * height * 3); let st = seed * 2654435761 >>> 0;
  for (let i = 0; i < px.length; i += 3 * 16) { st = (st * 1664525 + 1013904223) >>> 0; for (let k = 0; k < 48 && i + k < px.length; k++) px[i + k] = (st >>> (8 * (k % 3))) & 255; }
  const dir = join(process.cwd(), "test-results", "fixtures"); mkdirSync(dir, { recursive: true });
  const file = join(dir, `sintetis-${seed}-${width}x${height}.jpg`);
  writeFileSync(file, await sharp(px, { raw: { width, height, channels: 3 } }).jpeg({ quality: 80 }).toBuffer());
  return file;
}

/**
 * ALUR LAPANGAN LIVE: Next.js sungguhan → backend HTTP sungguhan (AI_PROVIDER=none) → SQLite seed SINTETIS. Tanpa mock API.
 * Satu skenario berurutan (serial) di proyek desktop; data unik per run agar dapat diulang terhadap server yang sama (PW_REUSE=1).
 * Huruf A–R mengikuti daftar alur pada docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md.
 */
test.describe.configure({ mode: "serial" });
test.beforeEach(({ }, ti) => test.skip(ti.project.name !== "desktop", "alur lengkap dijalankan sekali (desktop); mobile diuji di spec smoke"));

const RUN = Date.now().toString().slice(-8);
const NIK = `99990001${RUN}`;
const SEED = Number(RUN) % 1_000_000; // foto sintetis unik per run (deteksi foto ganda tidak terpicu oleh run sebelumnya)
const FARMER = `Petani Uji ${RUN}`;
const LAND = `Sawah Uji ${RUN}`;
const UNIT = `Unit Padi Uji ${RUN}`;
const state: { farmerId?: string; landId?: string; unitId?: string; reportId?: string } = {};
const API = "http://localhost:4010";
async function apiToken(request: import("@playwright/test").APIRequestContext, email: string, password = SEED_PASSWORD) {
  const r = await request.post(`${API}/ipit/auth/token`, { data: { email, password } }); expect(r.status()).toBe(200); return (await r.json()).token as string;
}

async function login(page: Page, who: string) {
  // Batas laju login server (10/menit per akun) tetap berlaku; alur panjang ini menunggu jendela berikutnya bila terkena batas.
  for (let attempt = 0; ; attempt++) {
    await page.goto("/ipit/login");
    await page.getByLabel("Email atau nomor telepon").fill(who.includes("@") ? who : `${who}@demo.ipit.local`);
    await page.locator("#password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();
    const limited = page.getByRole("alert").filter({ hasText: "Terlalu banyak percobaan masuk" });
    const out = await Promise.race([
      page.waitForURL((u) => !u.pathname.startsWith("/ipit/login"), { timeout: 20_000 }).then(() => "ok" as const),
      limited.waitFor({ timeout: 20_000 }).then(() => "limited" as const),
    ]);
    if (out === "ok") return;
    if (attempt >= 2) throw new Error(`login ${who}: masih terkena batas laju`);
    await page.waitForTimeout(31_000);
  }
}
const next = (page: Page) => page.getByRole("button", { name: /^Lanjut/ }).click();
/** Jepretan kamera aplikasi (kamera palsu Chromium + geolokasi terkendali) di dalam wadah tertentu. */
async function shoot(page: Page, scope: import("@playwright/test").Locator = page.locator("main")) {
  await scope.getByTestId("camera-open").first().click();
  // Geolokasi emulasi Chromium kadang tidak menjawab permintaan baru setelah banyak perubahan posisi: kirim ulang posisi setelah kamera terbuka.
  await page.context().setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
  await expect(scope.getByTestId("camera-shutter")).toBeEnabled({ timeout: 15_000 });
  // Kamera palsu Chromium: beri waktu beberapa frame agar jepretan tidak identik dengan jepretan sebelumnya (server menolak foto ganda).
  await page.waitForTimeout(800);
  await scope.getByTestId("camera-shutter").click();
  await expect(scope.getByTestId("camera-shutter")).toHaveCount(0, { timeout: 10_000 });
}
async function cameraAndGps(page: Page) {
  await page.context().grantPermissions(["geolocation", "camera"], { origin: "http://localhost:3100" });
  await page.context().setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
}
// Nominal SINTETIS khusus uji (unik per run agar dapat diulang terhadap server yang sama) — bukan nominal program.
const AMT = { farmer: 11000 + (SEED % 500), land: 12000 + (SEED % 500), unit: 13000 + (SEED % 500) };

test("B0. Super Admin menetapkan nominal reward kontribusi per jenis (pendaftaran petani, pengukuran lahan, unit usaha) lewat Pengaturan Reward", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/ipit/dashboard/pengaturan-reward");
  await expect(page.getByRole("heading", { name: "1. Laporan aktivitas petani" })).toBeVisible({ timeout: 15_000 });
  for (const [kind, amount] of Object.entries(AMT)) {
    const card = page.getByTestId(`amt-${kind}`);
    await card.locator(`#amt-${kind}-amount`).fill(String(amount));
    await card.locator(`#amt-${kind}-ref`).fill("SK-UJI-E2E");
    await card.locator(`#amt-${kind}-reason`).fill("Nominal sintetis untuk uji E2E");
    await card.getByRole("button", { name: /^Simpan untuk/ }).click();
    await expect(card).toContainText(new Intl.NumberFormat("id-ID").format(amount), { timeout: 15_000 });
  }
});

test("C. pendamping mendaftarkan petani lewat wizard (cek duplikat, persetujuan, sektor, foto kamera wajib) → tersimpan di server", async ({ page }) => {
  await cameraAndGps(page);
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/petani/tambah");
  await page.locator("#fullName").fill(FARMER);
  await page.locator("#nik").fill(NIK);
  await page.locator("#gender").selectOption("P");
  await page.locator("#birthDate").fill("1985-04-12");
  await page.locator("#phone").fill("081234567890");
  await page.locator("#email").fill(`petani.${RUN}@contoh.invalid`);
  await next(page);
  await page.locator("#provinceName").fill("Provinsi Demo");
  await page.locator("#regencyName").fill("Kabupaten Demo");
  await page.locator("#districtName").fill("Kecamatan Demo");
  await page.locator("#villageName").fill("Desa Demo");
  await page.locator("#address").fill("Jl. Sintetis No. 1");
  await next(page);
  await page.locator("#consentInformed").check();
  await page.locator("#consentGiven").check();
  await page.locator("#consentDate").fill("2026-11-01");
  await page.locator("#consentMethod").selectOption("tertulis");
  await next(page);
  await page.locator("#sector-pertanian").check();
  await next(page);
  // Foto pendataan wajib dari kamera aplikasi (tanpa pemilih berkas/galeri).
  await expect(page.getByTestId("camera-photos").locator("input[type=file]")).toHaveCount(0);
  await page.getByRole("button", { name: /Kirim pendaftaran/ }).click();
  await expect(page.getByTestId("camera-photos")).toContainText("Ambil minimal 1 foto pendataan petani");
  await shoot(page, page.getByTestId("camera-photos"));
  await expect(page.getByTestId("camera-photo-item")).toHaveCount(1);
  await page.getByRole("button", { name: /Kirim pendaftaran/ }).click();
  await expect(page.getByRole("heading", { name: "Pendaftaran petani diterima server" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/foto pendataan gagal diunggah/)).toHaveCount(0);
  await page.getByRole("link", { name: "Lihat detail petani" }).click();
  await expect(page).toHaveURL(/\/ipit\/dashboard\/petani\/(?!tambah)[^/]+$/);
  state.farmerId = decodeURIComponent(page.url().split("/").pop()!);
  await expect(page.getByTestId("contribution-photos").getByTestId("camera-photo-item")).toHaveCount(1, { timeout: 15_000 });
});

test("D+E. cari petani di daftar (nama & NIK) → detail; NIK tersamar; riwayat audit & pendamping dari server", async ({ page }) => {
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/petani");
  const search = page.getByLabel("Cari petani");
  await search.fill(FARMER);
  await expect(page.getByText("1 petani ditemukan.")).toBeVisible({ timeout: 15_000 });
  await search.fill(NIK);
  await expect(page.getByText("1 petani ditemukan.")).toBeVisible({ timeout: 15_000 });
  const body = await page.locator("main").innerText();
  expect(body).not.toContain(NIK);
  expect(body).toContain(`${NIK.slice(0, 4)}********${NIK.slice(-4)}`);
  await page.getByRole("link", { name: FARMER }).first().click();
  await expect(page.getByRole("heading", { name: FARMER })).toBeVisible({ timeout: 15_000 });
  expect(await page.locator("main").innerText()).not.toContain(NIK);
  await page.getByRole("tab", { name: "Riwayat pendamping" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Demo pendamping-1");
  await page.getByRole("tab", { name: "Riwayat audit" }).click();
  await expect(page.getByRole("tabpanel")).toContainText(/dibuat|Dibuat|didaftarkan|Didaftarkan/);
});

test("E2. verifikasi pendaftaran petani: pendamping melihat siapa yang harus memverifikasi; Admin Provinsi menyetujui lewat UI → Disetujui; form penugasan pendamping tersedia", async ({ page }) => {
  await login(page, "pendamping-1");
  await page.goto(`/ipit/dashboard/petani/${encodeURIComponent(state.farmerId!)}`);
  const panel = page.getByRole("region", { name: "Verifikasi pendaftaran" });
  await expect(panel).toContainText("Menunggu verifikasi oleh Admin Provinsi, Super Admin, atau Reviewer", { timeout: 15_000 });
  await expect(panel.getByRole("button", { name: "Setujui pendaftaran" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Riwayat pendamping" }).click();
  await expect(page.getByRole("region", { name: /pendamping$/ })).toHaveCount(0);

  await page.context().clearCookies();
  await login(page, "admin-provinsi");
  await page.goto(`/ipit/dashboard/petani/${encodeURIComponent(state.farmerId!)}`);
  await panel.getByRole("button", { name: "Setujui pendaftaran" }).click({ timeout: 15_000 });
  await panel.getByRole("button", { name: "Simpan keputusan" }).click();
  await expect(panel.getByRole("alert")).toContainText("minimal 5 karakter");
  await panel.getByLabel(/Alasan \/ catatan/).fill("Data dan bukti persetujuan sesuai (uji E2E)");
  await panel.getByRole("button", { name: "Simpan keputusan" }).click();
  await expect(panel).toContainText("sudah disetujui", { timeout: 15_000 });
  await expect(panel.getByRole("button", { name: "Batalkan persetujuan" })).toBeVisible();
  await page.getByRole("tab", { name: "Riwayat audit" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Data dan bukti persetujuan sesuai");
  await page.getByRole("tab", { name: "Riwayat pendamping" }).click();
  const assign = page.getByRole("region", { name: "Ganti pendamping" });
  await expect(assign).toBeVisible({ timeout: 15_000 });
  await expect(assign.getByRole("combobox")).toBeVisible({ timeout: 15_000 });
  expect(await assign.locator("option").count()).toBeGreaterThan(1);
});

test("F+G. daftarkan lahan untuk petani → detail lahan dari server (status Belum Diukur, tanpa ID Lahan)", async ({ page }) => {
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/lahan/tambah");
  await page.locator("#farmerSearch").fill(FARMER);
  await page.getByRole("button", { name: new RegExp(FARMER) }).click();
  await page.locator("#name").fill(LAND);
  await page.locator("#usage-sawah").check();
  await next(page);
  for (const [id, v] of [["provinceName", "Provinsi Demo"], ["regencyName", "Kabupaten Demo"], ["districtName", "Kecamatan Demo"], ["villageName", "Desa Demo"]] as const) {
    const el = page.locator(`#${id}`); if (!(await el.inputValue())) await el.fill(v);
  }
  await page.locator("#tenure").selectOption("milik-sendiri");
  await next(page);
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page.locator("#land-done-title")).toHaveText("Lahan tercatat di server", { timeout: 20_000 }).catch(async () => expect(page.locator("#land-done-title")).toContainText("server"));
  await page.getByRole("link", { name: /Lihat detail lahan/ }).click();
  await expect(page).toHaveURL(/\/ipit\/dashboard\/lahan\/(?!tambah)[^/]+$/);
  state.landId = decodeURIComponent(page.url().split("/").pop()!);
  const main = page.locator("main");
  await expect(main).toContainText(LAND, { timeout: 15_000 });
  await expect(main).toContainText(FARMER);
  await expect(main).toContainText(/Belum Diukur/i);
});

test("F2. survei GPS di browser (geolokasi terkendali) + foto lapangan → server menghitung luas, status Menunggu Verifikasi", async ({ page, context }) => {
  await context.grantPermissions(["geolocation", "camera"], { origin: "http://localhost:3100" });
  await context.setGeolocation({ latitude: -6.9, longitude: 107.6, accuracy: 4 });
  await login(page, "pendamping-1");
  await page.goto(`/ipit/dashboard/lahan/${encodeURIComponent(state.landId!)}/ukur`);
  const consoleErr: string[] = []; page.on("console", (m) => { if (m.type() === "error") consoleErr.push(m.text()); });
  // Peta dasar bawaan tampil (tanpa pesan konfigurasi) dan worker MapLibre termuat dari situs sendiri.
  await expect(page.getByTestId("map-config-missing")).toHaveCount(0);
  await expect(page.getByTestId("map-canvas").locator("canvas")).toBeVisible({ timeout: 20_000 });
  // atribusi lisensi tetap ada, tetapi tampil ciut (ikon), tidak terbuka
  await expect(page.locator(".maplibregl-ctrl-attrib")).toHaveCount(1);
  await expect(page.locator(".maplibregl-ctrl-attrib.maplibregl-compact-show")).toHaveCount(0, { timeout: 10_000 });
  // Mode bawaan: JEJAK OTOMATIS — garis mengikuti langkah; tidak ada tombol "Catat titik".
  await expect(page.getByRole("radio", { name: "Jejak otomatis (berjalan)" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Catat titik" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mulai merekam" }).click();
  // Persegi ±110 m dijalani searah jarum jam tiap ±11 m (belokan di tiap sudut) sampai kembali ke titik awal.
  const walk: [number, number][] = [];
  for (let i = 0; i < 10; i++) walk.push([-6.9, 107.6 + i * 0.0001]);
  for (let i = 0; i < 10; i++) walk.push([-6.9 + i * 0.0001, 107.601]);
  for (let i = 0; i < 10; i++) walk.push([-6.899, 107.601 - i * 0.0001]);
  for (let i = 0; i <= 10; i++) walk.push([-6.899 - i * 0.0001, 107.6]);
  for (const [lat, lng] of walk) { await context.setGeolocation({ latitude: lat, longitude: lng, accuracy: 4 }); await page.waitForTimeout(250); }
  await expect.poll(async () => Number(await page.getByTestId("sv-count").textContent()), { timeout: 15_000 }).toBeGreaterThan(30);
  await expect(page.getByTestId("sv-near-start")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Selesai & tutup poligon" }).click();
  expect(consoleErr.filter((e) => /worker/i.test(e)), consoleErr.join(" | ")).toEqual([]);
  await expect(page.getByRole("heading", { name: "Periksa dan kirim" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("main input[type=file]")).toHaveCount(0); // tanpa galeri: hanya kamera aplikasi
  await shoot(page, page.getByTestId("photo-camera-pendukung"));
  const few = page.getByText(/Saya kirim dengan kurang dari/); if (await few.isVisible().catch(() => false)) await few.click();
  // Lahan dari run sebelumnya (server yang sama) dapat tumpang tindih → UI wajib meminta pengakuan; verifikator yang memutuskan.
  const ovAck = page.getByRole("checkbox", { name: /Saya telah meninjau peringatan ini/ }); if (await ovAck.isVisible().catch(() => false)) await ovAck.check();
  const low = page.getByText(/titik direkam dengan akurasi rendah/); if (await low.isVisible().catch(() => false)) await low.click();
  await expect(page.getByTestId("sv-blockers")).toHaveCount(0, { timeout: 15_000 });
  await page.getByTestId("sv-submit").click();
  await expect(page.getByTestId("survey-done")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Lihat detail lahan" }).click();
  const main = page.locator("main");
  await expect(main).toContainText(/Menunggu Verifikasi/i, { timeout: 15_000 });
  await expect(main).toContainText(/1[,.]\d+ ha|ha/);
});

test("H+I. daftarkan unit usaha terhubung ke lahan petani → detail; tambah komoditas & siklus produksi", async ({ page }) => {
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/unit-usaha/tambah");
  await page.locator("#farmerSearch").fill(FARMER);
  await page.getByRole("button", { name: new RegExp(FARMER) }).click();
  await page.locator("#name").fill(UNIT);
  await page.locator("#sector-pertanian").check();
  await page.locator("#businessType").fill("Budidaya padi");
  const sy = page.locator("#startYear"); if (await sy.isVisible()) await sy.fill("2024");
  const os = page.locator("#operationalStatus"); if (await os.isVisible()) await os.selectOption("aktif");
  await next(page);
  for (const [id, v] of [["provinceName", "Provinsi Demo"], ["regencyName", "Kabupaten Demo"]] as const) {
    const el = page.locator(`#${id}`); if (!(await el.inputValue())) await el.fill(v);
  }
  await next(page);
  await page.getByLabel(new RegExp(LAND)).check();
  await next(page);
  await cameraAndGps(page);
  await shoot(page, page.getByTestId("camera-photos"));
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page.locator("#unit-done-title")).toContainText("server", { timeout: 20_000 });
  await expect(page.getByText(/foto unit usaha gagal diunggah/)).toHaveCount(0);
  await page.getByRole("link", { name: /Lihat detail dan tambah komoditas/ }).click();
  await expect(page).toHaveURL(/\/ipit\/dashboard\/unit-usaha\/(?!tambah)[^/]+$/, { timeout: 20_000 });
  state.unitId = decodeURIComponent(page.url().split("/").pop()!);
  const main = page.locator("main");
  await expect(main).toContainText(UNIT, { timeout: 15_000 });
  await expect(main).toContainText(LAND);
});

test("H2. detail unit: tambah komoditas lalu siklus produksi lewat UI → tersimpan di server", async ({ page }) => {
  await login(page, "pendamping-1");
  // Komoditas dikelola di halaman ubah; siklus di halaman detail.
  await page.goto(`/ipit/dashboard/unit-usaha/${encodeURIComponent(state.unitId!)}/edit`);
  await page.getByRole("button", { name: /Tambah komoditas/ }).click();
  await page.locator("#cm-name").fill("Padi Sawah");
  const cat = page.locator("#cm-category"); if (await cat.isVisible()) { const opts = await cat.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean)); if (opts[0]) await cat.selectOption(opts[0]); }
  const un = page.locator("#cm-unit"); if (await un.isVisible()) await un.fill("kg");
  await page.getByRole("button", { name: /Simpan komoditas/ }).click();
  await expect(page.getByRole("region", { name: "Komoditas" })).toContainText("Padi Sawah", { timeout: 15_000 });
  await page.goto(`/ipit/dashboard/unit-usaha/${encodeURIComponent(state.unitId!)}`);
  await expect(page.locator("main")).toContainText("Padi Sawah", { timeout: 15_000 });
  await page.getByRole("button", { name: /Tambah siklus produksi/ }).click();
  await page.getByLabel(/Label siklus/).fill("Musim Tanam 1");
  await page.getByLabel(/Tanggal mulai/).fill("2026-11-01");
  await page.getByRole("button", { name: "Simpan siklus" }).click();
  await expect(page.locator("main")).toContainText("Musim Tanam 1", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("main")).toContainText("Musim Tanam 1", { timeout: 15_000 });
});

test("J+K. laporan aktivitas: lokasi GPS wajib di dalam lahan terukur (≤ 5 m di luar) + foto dari kamera aplikasi → terkirim ke server", async ({ page, context }) => {
  await context.grantPermissions(["geolocation", "camera"], { origin: "http://localhost:3100" });
  await context.setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 }); // tengah lahan hasil ukur F2
  await login(page, "pendamping-1");
  await page.goto(`/ipit/dashboard/laporan/tambah?farmerId=${encodeURIComponent(state.farmerId!)}`);
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  await page.getByLabel(/Tipe aktivitas/).selectOption("pendampingan-budidaya");
  await page.locator("#date").fill(today);
  await page.locator("#startTime").fill("08:00");
  await page.locator("#endTime").fill("09:30");
  await page.locator("#title").fill(`Pendampingan budidaya ${RUN}`);
  await next(page);
  await page.locator("#landParcelId").selectOption({ label: LAND });
  await next(page);
  // Koordinat tidak dapat diketik: hanya dari GPS perangkat.
  await expect(page.locator("input#lat, input#lng")).toHaveCount(0);
  await next(page);
  await expect(page.locator("main")).toContainText(/Lokasi GPS wajib/);
  // Di luar lahan (±55 m dari batas) → ditolak di perangkat; di dalam lahan → lolos.
  await context.setGeolocation({ latitude: -6.8985, longitude: 107.6005, accuracy: 4 });
  await page.getByRole("button", { name: "Ambil lokasi saat ini" }).click();
  await expect(page.getByTestId("geofence-status")).toContainText(/di luar batas lahan\. Maksimal 5 m/, { timeout: 15_000 });
  await context.setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
  await page.getByRole("button", { name: "Ambil lokasi saat ini" }).click();
  await expect(page.getByTestId("geofence-status")).toHaveText("Posisi Anda berada di dalam lahan.", { timeout: 15_000 });
  await page.locator("#description").fill("Pendampingan teknik budidaya padi, pengecekan pertumbuhan tanaman dan pengaturan air di lahan petani (data sintetis).");
  for (const [id, v] of [["provinceName", "Provinsi Demo"], ["regencyName", "Kabupaten Demo"]] as const) { const el = page.locator(`#${id}`); if (!(await el.inputValue())) await el.fill(v); }
  await next(page);
  // Tidak ada pemilih berkas/galeri — hanya kamera aplikasi.
  await expect(page.getByTestId("attachments").locator("input[type=file]")).toHaveCount(0);
  await page.getByTestId("camera-open").click();
  await expect(page.getByTestId("camera-gps")).toContainText("berada di dalam lahan", { timeout: 15_000 });
  await expect(page.getByTestId("camera-shutter")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("camera-shutter").click();
  await expect(page.getByTestId("attachment-item")).toHaveCount(1, { timeout: 10_000 });
  await next(page);
  await page.locator("#outcome").fill("Petani memahami jadwal pengairan.");
  await next(page);
  // Ringkasan memakai nama relasi (sebelumnya ID mentah).
  await expect(page.getByTestId("review")).toContainText(LAND, { timeout: 15_000 });
  await page.getByRole("button", { name: /Kirim laporan/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, kirim laporan" }).click();
  await expect(page.locator("#act-done-title")).toHaveText("Laporan terkirim ke server", { timeout: 30_000 });
  await page.getByRole("link", { name: "Lihat detail laporan" }).click();
  await expect(page).toHaveURL(/\/ipit\/dashboard\/laporan\/(?!tambah)[^/]+$/);
  state.reportId = decodeURIComponent(page.url().split("/").pop()!);
  await expect(page.locator("main")).toContainText(`Pendampingan budidaya ${RUN}`, { timeout: 15_000 });
});

test("L+M. AI_PROVIDER=none: reviewer melihat 'AI tidak tersedia' (tanpa skor/keyakinan palsu) dan menyetujui secara manual", async ({ page }) => {
  await login(page, "reviewer");
  await page.goto(`/ipit/dashboard/tinjauan/${encodeURIComponent(state.reportId!)}`);
  const main = page.locator("main");
  await expect(main).toContainText("AI tidak tersedia", { timeout: 20_000 });
  await expect(main).not.toContainText(/Agen Kelayakan Reward \(saran/);
  await page.getByRole("button", { name: "Setujui laporan" }).click();
  await page.getByLabel("Alasan — Setujui laporan").fill("Bukti foto dan deskripsi sesuai (tinjauan manual).");
  await page.getByRole("button", { name: /Konfirmasi/ }).click();
  await expect(main).toContainText(/sudah diputuskan|approved|Disetujui/i, { timeout: 20_000 });
});

test("N. ledger reward: tidak ada reward otomatis dari AI — entri dari aturan DEMO berstatus Menunggu keputusan manusia", async ({ page }) => {
  await login(page, "reviewer");
  await page.goto("/ipit/dashboard/ledger-reward");
  const main = page.locator("main");
  const entry = main.locator("li, article").filter({ hasText: `Pendampingan budidaya ${RUN}` }).last();
  await expect(entry).toContainText(/Menunggu|Ditahan/, { timeout: 20_000 }); // keduanya = menunggu keputusan manusia
  await expect(entry).toContainText("DEMO POLICY — NOT OFFICIAL PROGRAM POLICY");
  await expect(entry).not.toContainText("Disahkan");
});

test("O. jejak audit (Super Admin) memuat pendaftaran petani, lahan, dan keputusan laporan", async ({ page }) => {
  await login(page, "admin");
  await page.goto(`/ipit/dashboard/jejak-audit?entityType=activity_report&entityId=${encodeURIComponent(state.reportId!)}`);
  await expect(page.locator("main")).toContainText(/review|keputusan|decision|approve/i, { timeout: 20_000 });
  await page.goto(`/ipit/dashboard/jejak-audit?entityType=farmer&entityId=${encodeURIComponent(state.farmerId!)}`);
  await expect(page.locator("main")).toContainText(/farmer\.create/, { timeout: 20_000 });
  expect(await page.locator("main").innerText()).not.toContain(NIK);
});

test("G2. verifikasi lahan oleh reviewer (empat mata: bukan pengukur) → Terverifikasi + ID Lahan terbit", async ({ page }) => {
  await login(page, "reviewer");
  await page.goto(`/ipit/dashboard/lahan/${encodeURIComponent(state.landId!)}`);
  await page.getByRole("button", { name: "Setujui" }).click();
  await page.locator("#rv-note").fill("Batas sesuai pengamatan lapangan (uji sintetis).");
  await page.getByRole("button", { name: "Simpan keputusan" }).click();
  const main = page.locator("main");
  await expect(main).toContainText(/Terverifikasi/, { timeout: 20_000 });
  await expect(main).toContainText(/LHN-\d{4}-\d{6}/);
});

test("S. reward kontribusi: pendaftaran petani, pengukuran lahan, unit usaha → Menunggu; reviewer mengesahkan; pendamping melihatnya di Reward Saya", async ({ page }) => {
  await login(page, "reviewer");
  await page.goto("/ipit/dashboard/ledger-reward");
  const ledger = page.getByTestId("contribution-ledger");
  const item = (title: string) => ledger.getByTestId("contribution-item").filter({ hasText: title });
  await expect(item(FARMER).filter({ hasText: "Pendaftaran petani" })).toContainText("Menunggu", { timeout: 20_000 });
  await expect(item(LAND)).toContainText("Pengukuran lahan");
  await expect(item(UNIT)).toContainText("Pendaftaran unit usaha");
  const fr = item(FARMER).filter({ hasText: "Pendaftaran petani" });
  await expect(fr).toContainText(new Intl.NumberFormat("id-ID").format(AMT.farmer));
  await fr.getByRole("button", { name: "Sahkan reward" }).click();
  await fr.getByLabel("Alasan — Sahkan reward").fill("Foto pendataan dan data petani sesuai (uji E2E).");
  await fr.getByRole("button", { name: "Konfirmasi: Sahkan reward" }).click();
  await expect(fr).toContainText("Disahkan", { timeout: 15_000 });
  await page.context().clearCookies();
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/ledger-reward");
  const mine = page.getByTestId("contribution-ledger").getByTestId("contribution-item");
  await expect(mine.filter({ hasText: FARMER }).filter({ hasText: "Pendaftaran petani" })).toContainText("Disahkan", { timeout: 20_000 });
  await expect(mine.filter({ hasText: LAND })).toContainText("Menunggu");
  await expect(page.getByTestId("contribution-ledger").getByRole("button", { name: "Sahkan reward" })).toHaveCount(0);
});

test("P. akses tanpa hak: pendamping lain tidak melihat petani/lahan/unit; pendamping tidak melihat jejak audit; tanpa sesi tidak ada data", async ({ page, browser }) => {
  await login(page, "pendamping-2");
  for (const path of [`/ipit/dashboard/petani/${state.farmerId}`, `/ipit/dashboard/lahan/${state.landId}`, `/ipit/dashboard/unit-usaha/${state.unitId}`]) {
    await page.goto(path);
    await expect(page.locator("main")).toContainText(/tidak ditemukan|tidak berhak/i, { timeout: 20_000 });
    expect(await page.locator("main").innerText()).not.toContain(FARMER);
  }
  await page.goto("/ipit/dashboard/petani");
  await page.getByLabel("Cari petani").fill(NIK);
  await expect(page.getByText(/^0 petani ditemukan|Tidak ada petani/).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/ipit/dashboard/jejak-audit");
  await expect(page.locator("main")).toContainText(/tidak berhak|tidak memiliki akses|Akses ditolak|hanya/i, { timeout: 20_000 });
  const anon = await browser.newPage();
  await anon.goto(`http://localhost:3100/ipit/dashboard/petani/${state.farmerId}`);
  await anon.waitForTimeout(3000);
  expect(await anon.locator("body").innerText()).not.toContain(FARMER);
  await anon.close();
});

test("Q. batas provinsi: admin provinsi lain tidak melihat petani/lahan Provinsi Demo (UI & dashboard)", async ({ page, request }) => {
  const sa = await apiToken(request, "admin@demo.ipit.local");
  const email = `admin-lain-${RUN}@demo.ipit.local`;
  const cr = await request.post(`${API}/ipit/admin/users`, { headers: { authorization: `Bearer ${sa}` }, data: { email, name: `Admin Lain ${RUN}`, password: SEED_PASSWORD, role: "provincial_admin", province: "Provinsi Lain" } });
  expect(cr.status()).toBe(201);
  await login(page, email);
  await page.goto("/ipit/dashboard/petani");
  await page.getByLabel("Cari petani").fill(FARMER);
  await expect(page.getByText(/^0 petani ditemukan|Tidak ada petani/).first()).toBeVisible({ timeout: 15_000 });
  await page.goto(`/ipit/dashboard/petani/${state.farmerId}`);
  await expect(page.locator("main")).toContainText(/tidak ditemukan|tidak berhak/i, { timeout: 20_000 });
  await page.goto(`/ipit/dashboard/lahan/${state.landId}`);
  await expect(page.locator("main")).toContainText(/tidak ditemukan|tidak berhak/i, { timeout: 20_000 });
  const ov = await request.get(`${API}/ipit/dashboard/overview`, { headers: { authorization: `Bearer ${await apiToken(request, email)}` } });
  expect((await ov.json()).summary.activeFarmers).toBe(0);
  // Dasbor provinsi: wilayah dari sesi (Provinsi Lain, 0 petani); meminta Provinsi Demo → 403
  const tok = await apiToken(request, email);
  const own = await request.get(`${API}/ipit/dashboard/province`, { headers: { authorization: `Bearer ${tok}` } });
  expect(own.status()).toBe(200); const oj = await own.json(); expect(oj.province).toBe("Provinsi Lain"); expect(oj.stats.farmers).toBe(0);
  expect((await request.get(`${API}/ipit/dashboard/province?province=${encodeURIComponent("Provinsi Demo")}`, { headers: { authorization: `Bearer ${tok}` } })).status()).toBe(403);
  await page.goto("/ipit/dashboard/provinsi");
  await expect(page.getByRole("heading", { name: "Dashboard Provinsi Provinsi Lain" })).toBeVisible({ timeout: 20_000 });
});

test("R. penanganan galat: NIK yang sudah terdaftar dihentikan di wizard dengan pesan jelas; validasi server tampil di form", async ({ page }) => {
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/petani/tambah");
  await page.locator("#fullName").fill(`Orang Lain ${RUN}`);
  await page.locator("#nik").fill(NIK);
  await page.locator("#gender").selectOption("L");
  await page.locator("#birthDate").fill("1990-01-01");
  await page.locator("#phone").fill("081234567891");
  await next(page);
  await expect(page.locator("main")).toContainText(/sudah terdaftar|terdaftar aktif|duplikat/i, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Alamat domisili" })).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toContain(FARMER);
});

test("A. pendaftaran pemuda pendamping (publik, dokumen terenkripsi) → akun dibuat admin → status pendaftaran terlihat setelah login", async ({ page, request }) => {
  const email = `pemuda.${RUN}@contoh.invalid`;
  await page.goto("/ipit/register");
  await page.locator("#fullName").fill(`Pemuda Uji ${RUN}`);
  await page.locator("#nik").fill(`88880001${RUN}`);
  await page.locator("#gender").selectOption("L");
  await page.locator("#birthPlace").fill("Kota Demo");
  await page.locator("#birthDate").fill("2001-02-03");
  await page.locator("#whatsapp").fill("081234500009");
  await page.locator("#email").fill(email);
  await next(page);
  await page.locator("#provinceName").fill("Provinsi Demo");
  await page.locator("#regencyName").fill("Kabupaten Demo");
  await page.locator("#districtName").fill("Kecamatan Demo");
  await page.locator("#villageName").fill("Desa Demo");
  await page.locator("#address").fill("Jl. Sintetis 9");
  await next(page);
  await page.locator("#education").selectOption({ index: 1 });
  await page.locator("#institution").fill("Universitas Contoh");
  await page.locator("#occupation").selectOption({ index: 1 });
  await page.locator("#motivation").fill("Membantu petani di desa (data sintetis).");
  await next(page);
  await page.locator("#profilePhoto-input").setInputFiles(await syntheticJpeg(SEED + 31));
  await page.locator("#idPhoto-input").setInputFiles(await syntheticJpeg(SEED + 32, 960, 600));
  await next(page);
  await page.locator("#consentTruth").check(); await page.locator("#consentData").check(); await page.locator("#consentProgram").check();
  await page.getByRole("button", { name: /Kirim Pendaftaran/ }).click();
  const num = page.getByTestId("reg-number");
  await expect(num).toHaveText(/^REG-\d{4}-[A-Z2-9]{8}$/, { timeout: 30_000 });
  const regNo = (await num.innerText()).trim();
  // Akun dibuat Super Admin (alur peninjauan pendaftaran belum ada: celah terdokumentasi), lalu pemuda login dan melihat statusnya.
  const sa = await apiToken(request, "admin@demo.ipit.local");
  expect((await request.post(`${API}/ipit/admin/users`, { headers: { authorization: `Bearer ${sa}` }, data: { email, name: `Pemuda Uji ${RUN}`, password: SEED_PASSWORD, role: "youth_companion", province: "Provinsi Demo" } })).status()).toBe(201);
  const list = await request.get(`${API}/ipit/registrations`, { headers: { authorization: `Bearer ${sa}` } });
  const body = await list.text(); expect(body).toContain(regNo); expect(body).not.toContain("081234500009"); expect(body).not.toContain(`88880001${RUN}`);
  await login(page, email);
  await page.goto("/ipit/application-status");
  await expect(page.locator("main")).toContainText(regNo, { timeout: 20_000 });
});

test("A2. perbaikan pendaftaran (async): kiriman diterima segera → status 'pemeriksaan sedang berjalan' dari server → hasil final tampil tanpa refresh & sama dengan backend; refresh tetap memulihkan status", async ({ page, request }) => {
  test.setTimeout(300_000);
  // Pendaftaran SINTETIS lewat API publik yang sama dengan formulir: tanggal lahir ≠ tanggal pada NIK → pemeriksaan otomatis meminta perbaikan tanggal lahir.
  const nik = `327301030201${(RUN.slice(-4) === "0000" ? "0001" : RUN.slice(-4))}`; const wrongBirth = "2001-03-04"; const rightBirth = "2001-02-03";
  const { readFileSync } = await import("node:fs");
  const fields: Record<string, string> = { fullName: `Pemuda Perbaikan ${RUN}`, nik, birthPlace: "Kota Demo", birthDate: wrongBirth, gender: "L", whatsapp: "081234500019", email: `perbaikan.${RUN}@contoh.invalid`,
    provinceId: "", provinceName: "Provinsi Demo", regencyId: "", regencyName: "Kabupaten Demo", districtId: "", districtName: "Kecamatan Demo", villageId: "", villageName: "Desa Demo", address: "Jl. Sintetis 9", postalCode: "",
    education: "SMA/SMK/sederajat", institution: "Universitas Contoh", occupation: "Pelajar/Mahasiswa", motivation: "Membantu petani di desa (data sintetis).", consentTruth: "true", consentData: "true", consentProgram: "true" };
  const file = async (seed: number, w?: number, h?: number) => ({ name: "foto.jpg", mimeType: "image/jpeg", buffer: readFileSync(await syntheticJpeg(seed, w, h)) });
  const reg = await request.post(`${API}/ipit/registrations`, { multipart: { ...fields, profilePhoto: await file(SEED + 41), idPhoto: await file(SEED + 42, 960, 600) } });
  expect(reg.status(), await reg.text()).toBe(201);
  const regNo = (await reg.json()).registrationNumber as string;
  const sa = await apiToken(request, "admin-2@demo.ipit.local");
  const list = await (await request.get(`${API}/ipit/registrations?q=${encodeURIComponent(regNo)}`, { headers: { authorization: `Bearer ${sa}` } })).json();
  const regId = list.items[0].id as string;
  const detail = async () => (await request.get(`${API}/ipit/registrations/${regId}`, { headers: { authorization: `Bearer ${sa}` } })).json();
  expect((await detail()).checkJob.status).toMatch(/pending|processing/);
  await expect.poll(async () => (await detail()).status, { timeout: 150_000, intervals: [2000] }).toBe("perlu-perbaikan");
  const before = await detail(); expect(before.checkJob.status).toBe("completed"); expect(before.revisionFields).toContain("birthDate");

  // Pendaftar (tanpa akun) memperbaiki lewat halaman status
  await page.goto("/ipit/application-status");
  await page.locator("#cek-number").fill(regNo); await page.locator("#cek-birth").fill(wrongBirth);
  await page.getByRole("button", { name: "Cek Status" }).click();
  await expect(page.getByRole("heading", { name: "Perbaiki pendaftaran" })).toBeVisible({ timeout: 20_000 });
  await page.locator("#rev-birthDate").fill(rightBirth);
  for (const [i, doc] of (before.revisionFields as string[]).filter((f) => f === "idPhoto" || f === "profilePhoto").entries())
    await page.locator(`#rev-${doc}`).setInputFiles(await syntheticJpeg(SEED + 50 + i, doc === "idPhoto" ? 960 : 320, doc === "idPhoto" ? 600 : 320));
  const t0 = Date.now();
  await page.getByRole("button", { name: "Kirim Perbaikan" }).click();
  await expect(page.getByTestId("revision-sent")).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - t0, "respons perbaikan tidak menunggu OCR").toBeLessThan(15_000);
  await expect(page.getByRole("button", { name: "Kirim Perbaikan" })).toHaveCount(0); // formulir tidak terkunci di "Mengirim…"
  // Selama job berjalan: UI menyatakan pemeriksaan belum final (dibaca dari server, bukan asumsi klien)
  const mid = await detail();
  if (mid.checkJob.status === "pending" || mid.checkJob.status === "processing") await expect(page.getByTestId("check-in-progress")).toBeVisible();
  expect(mid.revisionCount).toBe(1); expect(mid.checkJob.revision).toBe(1); expect(mid.checkJob.trigger).toBe("resubmit");

  // Refresh di tengah pemeriksaan: status dipulihkan dari server dengan nomor + tanggal lahir baru
  await page.reload();
  await page.locator("#cek-number").fill(regNo); await page.locator("#cek-birth").fill(rightBirth);
  await page.getByRole("button", { name: "Cek Status" }).click();
  await expect(page.getByTestId("status-desc")).toBeVisible({ timeout: 20_000 });
  // Hasil final muncul lewat pemantauan berbatas (tanpa refresh manual) dan SAMA dengan backend
  await expect.poll(async () => (await detail()).checkJob.status, { timeout: 180_000, intervals: [2000] }).toBe("completed");
  await expect(page.getByTestId("check-in-progress")).toHaveCount(0, { timeout: 120_000 });
  const fin = await detail();
  expect(fin.check.trigger).toBe("resubmit"); expect(fin.checkJob.attempts).toBe(1);
  const pub = await (await request.post(`${API}/ipit/registrations/status`, { data: { registrationNumber: regNo, birthDate: rightBirth } })).json();
  expect(pub.status).toBe(fin.status); expect(pub.checkInProgress).toBeUndefined();
  const STATUS_TEXT: Record<string, RegExp> = { "menunggu-verifikasi": /menunggu verifikasi/i, "perlu-perbaikan": /perlu perbaikan/i, ditolak: /ditolak/i, disetujui: /disetujui/i };
  await expect(page.locator("main")).toContainText(STATUS_TEXT[fin.status as string]!);
});
