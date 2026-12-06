import { test, expect, type Page } from "@playwright/test";
import { SEED_PASSWORD } from "../../playwright.live.config";

/**
 * KAMERA APLIKASI — siklus hidup (EMULASI Chromium: kamera palsu + geolokasi terkendali; BUKAN bukti perangkat Android fisik).
 * Android dapat menghentikan kamera saat browser berpindah ke latar belakang. Track video yang sudah berhenti tidak boleh
 * menghasilkan foto (bingkai beku diberi waktu & GPS baru). Penghentian track disimulasikan dengan MediaStreamTrack.stop().
 */
async function login(page: Page, who: string) {
  for (let attempt = 0; ; attempt++) {
    await page.goto("/ipit/login");
    await page.getByLabel("Email atau nomor telepon").fill(`${who}@demo.ipit.local`);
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
async function openCamera(page: Page) {
  await page.context().grantPermissions(["geolocation", "camera"], { origin: "http://localhost:3100" });
  await page.context().setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
  await login(page, "pendamping-1");
  await page.goto("/ipit/dashboard/petani");
  await page.getByRole("link", { name: /Petani Demo/ }).first().click();
  const scope = page.locator("main");
  await scope.getByTestId("camera-open").first().click();
  await page.context().setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
  await expect(scope.getByTestId("camera-shutter")).toBeEnabled({ timeout: 15_000 });
  return scope;
}
const stopCameraTrack = (page: Page) => page.evaluate(() => (document.querySelector("[data-testid=camera-video]") as HTMLVideoElement).srcObject && ((document.querySelector("[data-testid=camera-video]") as HTMLVideoElement).srcObject as MediaStream).getTracks().forEach((t) => t.stop()));

test("KAMERA: track kamera berhenti (mis. aplikasi ke latar belakang) → jepret ditolak, tidak ada foto terunggah", async ({ page }) => {
  const scope = await openCamera(page);
  const uploads: string[] = []; page.on("request", (r) => { if (r.method() === "POST" && /\/photos/.test(r.url())) uploads.push(r.url()); });
  await stopCameraTrack(page);
  const shutter = scope.getByTestId("camera-shutter");
  if (await shutter.isEnabled()) await shutter.click();
  await expect(scope.getByTestId("camera-error")).toContainText("Kamera terputus");
  await expect(scope.getByTestId("camera-open").first()).toBeVisible();
  expect(uploads, "bingkai beku tidak boleh diunggah").toEqual([]);
});

test("KAMERA: kembali dari latar belakang dengan kamera terputus → kamera ditutup + pesan buka ulang", async ({ page }) => {
  const scope = await openCamera(page);
  await stopCameraTrack(page);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(scope.getByTestId("camera-error")).toContainText("Kamera terputus");
  await expect(scope.getByTestId("camera-shutter")).toHaveCount(0);
  // Buka ulang → kamera hidup lagi dan jepret dapat dipakai.
  await scope.getByTestId("camera-open").first().click();
  await page.context().setGeolocation({ latitude: -6.8995, longitude: 107.6005, accuracy: 4 });
  await expect(scope.getByTestId("camera-shutter")).toBeEnabled({ timeout: 15_000 });
});
