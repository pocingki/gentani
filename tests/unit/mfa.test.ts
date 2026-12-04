// MFA (TOTP) di frontend: layanan, pemetaan galat, menu, dan penanganan rahasia/QR. Semua status & otorisasi berasal dari backend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createMfaService } from "../../src/services/ipit/account/mfa.service";
import { errorText, isOtp, isSafeQrDataUri } from "../../src/features/ipit/account/mfa";
import { dashboardNav, adminNav, fieldTestNav, findNavItem, navVisible, operationsNav, securityNav } from "../../src/content/dashboard-nav";

const realFetch = globalThis.fetch;
function mockFetch(status: number, body: unknown, spy?: (init: RequestInit) => void) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => { spy?.(init); return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }); }) as typeof fetch;
}
test.afterEach(() => { globalThis.fetch = realFetch; });
const API = "https://api.example.test";

test("MFA-FE tanpa URL backend: 'unconfigured', tanpa permintaan jaringan", async () => {
  let called = false; globalThis.fetch = (async () => { called = true; return new Response("{}"); }) as typeof fetch;
  const s = createMfaService("");
  for (const r of [await s.mfaStatus(), await s.mfaEnroll("x"), await s.mfaActivate("123456"), await s.mfaRecover("x", "y"), await s.mfaDisable("x", "123456")]) assert.equal(r.kind, "unconfigured");
  assert.equal(called, false);
});

test("MFA-FE: kode dinormalisasi; pemulihan & nonaktif mengirim kata sandi; CSRF + kredensial; rahasia tidak disimpan di storage", async () => {
  const seen: RequestInit[] = []; mockFetch(200, { ok: true }, (i) => seen.push(i));
  const s = createMfaService(API);
  await s.mfaActivate("123 456"); await s.mfaRecover("pw", "ABCDE-12345"); await s.mfaDisable("pw", " 654321 ");
  assert.deepEqual(seen.map((i) => JSON.parse(String(i.body))), [{ code: "123456" }, { password: "pw", recoveryCode: "ABCDE-12345" }, { password: "pw", code: "654321" }]);
  for (const i of seen) { assert.equal(i.credentials, "include"); assert.equal(new Headers(i.headers).get("X-IPIT-CSRF"), "1"); }
  assert.equal(isOtp("123 456"), true); assert.equal(isOtp("12345"), false);
  const src = readFileSync("src/components/dashboard/account/MfaSettings.tsx", "utf8") + readFileSync("src/services/ipit/account/mfa.service.ts", "utf8");
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\.log/.test(src), "rahasia/kode tidak disimpan atau dicatat di klien");
});

test("MFA-FE pemetaan galat: sesi berakhir, forbidden, kode MFA, emergency stop, server", async () => {
  const s = createMfaService(API);
  mockFetch(401, { code: "UNAUTHENTICATED", message: "x" }); assert.equal((await s.mfaStatus()).kind, "unauthenticated");
  mockFetch(403, { code: "FORBIDDEN", message: "Tidak berhak" }); assert.deepEqual(await s.mfaStatus(), { kind: "forbidden", message: "Tidak berhak" });
  for (const [st, code] of [[403, "MFA_INVALID"], [403, "REAUTH_FAILED"], [409, "MFA_ALREADY_ACTIVE"], [429, "MFA_LOCKED"]] as const) {
    mockFetch(st, { code, message: "m" }); const r = await s.mfaActivate("123456"); assert.equal(r.kind, "rejected"); assert.equal((r as { code: string }).code, code);
  }
  mockFetch(503, { message: "darurat" }); assert.equal(((await s.mfaEnroll("x")) as { code: string }).code, "EMERGENCY_STOP");
  mockFetch(500, { message: "internal detail bocor" }); const x = await s.mfaStatus(); assert.equal(x.kind, "error"); assert.ok(!JSON.stringify(x).includes("bocor"));
  for (const c of ["MFA_INVALID", "MFA_LOCKED", "MFA_ENROLLMENT_REQUIRED", "MFA_RECOVERY_HOLD", "REAUTH_FAILED", "EMERGENCY_STOP"]) assert.notEqual(errorText(c, "x"), "x", c);
  assert.equal(errorText("KODE_ASING", "fallback"), "fallback");
});

test("MFA-FE menu: Keamanan Akun (MFA) untuk semua peran IPIT; tidak ada menu Keputusan Pemilik; halaman ada", () => {
  const items = securityNav.flatMap((g) => g.items); const mfa = items.find((i) => i.label === "Keamanan Akun (MFA)")!;
  assert.equal(navVisible(mfa, { ipitRole: "youth_companion" }), true); assert.equal(navVisible(mfa, {}), false, "mode demo / peran tak dikenal");
  for (const i of items) { assert.ok(existsSync(`src/app/ipit/dashboard${i.href.replace("/ipit/dashboard", "")}/page.tsx`), i.href); assert.equal(findNavItem(i.href)?.item.label, i.label); }
  const all = [...dashboardNav, ...operationsNav, ...securityNav, ...fieldTestNav, ...adminNav].flatMap((g) => g.items);
  assert.ok(!all.some((i) => /keputusan/i.test(i.href) || /Keputusan Pemilik/.test(i.label)), "menu keputusan pemilik dihapus");
  assert.ok(!existsSync("src/app/ipit/dashboard/keputusan"), "halaman keputusan pemilik dihapus");
});

test("MFA-FE QR: hanya data URI SVG dari server yang dirender; QR & rahasia hanya di state, dibuang saat aktif/batal; tidak ada endpoint ambil-ulang", () => {
  const svg = `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64")}`;
  assert.equal(isSafeQrDataUri(svg), true);
  for (const bad of ["https://evil.invalid/qr.svg", "javascript:alert(1)", "data:text/html;base64,PHNjcmlwdD4=", "data:image/svg+xml,<svg onload=alert(1)>", undefined, null, 42, `${svg}"onerror="x`])
    assert.equal(isSafeQrDataUri(bad), false, String(bad));
  const ui = readFileSync("src/components/dashboard/account/MfaSettings.tsx", "utf8");
  assert.match(ui, /isSafeQrDataUri\(secret\.qrCodeDataUri\)/, "QR hanya dirender setelah validasi");
  assert.match(ui, /if \(res\.kind === "ok"\) \{ setSecret\(null\)/, "rahasia & QR dibuang setelah aktivasi");
  assert.match(ui, /onClick=\{\(\) => \{ setSecret\(null\); setReveal\(false\)/, "dibuang saat batal");
  const svc = readFileSync("src/services/ipit/account/mfa.service.ts", "utf8");
  assert.ok(!/mfa\/(qr|secret)/.test(svc) && !/call<[^>]*>\("\/ipit\/auth\/mfa\/enroll"/.test(svc), "tidak ada pemanggilan untuk mengambil ulang QR/rahasia");
});
