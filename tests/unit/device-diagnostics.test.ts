import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  APP_DATABASES, buildReport, clockSkew, collectEnvironment, countLocalDrafts, describeCapture, idbRoundTrip, redactSamples, sampleGeolocation, summarizeAccuracy, type GeoSample,
} from "../../src/features/ipit/diagnostics/device-diagnostics";
import { findNavItem, navVisible, fieldTestNav } from "../../src/content/dashboard-nav";

test("DIAG IndexedDB: basis aplikasi yang BELUM ADA tidak pernah dibuka (mencegah skema rusak); tanpa databases() → dilewati", async () => {
  let opened: string[] = [];
  const fake = { open: (n: string) => { opened.push(n); throw new Error("tidak boleh dibuka"); }, deleteDatabase: () => { throw new Error("x"); }, databases: async () => [{ name: "lain" }] };
  const r = await countLocalDrafts(fake as never);
  for (const d of APP_DATABASES) assert.equal(r[d.name], "belum dibuat"); assert.deepEqual(opened, []);
  opened = [];
  const r2 = await countLocalDrafts({ ...fake, databases: undefined } as never);
  for (const d of APP_DATABASES) assert.match(String(r2[d.name]), /dilewati/); assert.deepEqual(opened, []);
  assert.match(String((await countLocalDrafts(null))["gentani-ipit-land"]), /tidak tersedia/);
  const rt = await idbRoundTrip(null); assert.equal(rt.ok, false); assert.match(rt.detail, /TIDAK bertahan/);
});

test("DIAG GPS: 5 sampel akurasi tinggi tanpa cache; ringkasan median/min/maks; izin ditolak → berhenti; koordinat tidak masuk laporan tanpa izin", async () => {
  const acc = [35, 12, 8, 15, 9]; let i = 0; const opts: unknown[] = []; let t = 0;
  const geo = { getCurrentPosition: (ok: (p: unknown) => void, _e: unknown, o: unknown) => { opts.push(o); t += 1000; ok({ coords: { latitude: -6.914744123, longitude: 107.609810456, accuracy: acc[i++]!, altitudeAccuracy: null } }); } };
  const s = await sampleGeolocation(geo as never, 5, 20000, () => t);
  assert.equal(s.length, 5); assert.deepEqual(opts[0], { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  const sum = summarizeAccuracy(s, 20); assert.deepEqual([sum.okCount, sum.minM, sum.medianM, sum.maxM, sum.withinThreshold], [5, 8, 12, 35, 4]);
  const red = redactSamples(s, false) as Record<string, unknown>[]; assert.ok(red.every((x) => !("lat" in x) && !("lon" in x)), "koordinat dihapus bawaan");
  const inc = redactSamples(s, true) as { lat: number; lon: number }[]; assert.equal(inc[0]!.lat, -6.91474); assert.equal(inc[0]!.lon, 107.60981, "dibulatkan 5 desimal");
  let calls = 0; const denied = { getCurrentPosition: (_o: unknown, err: (e: { code: number; message: string }) => void) => { calls++; err({ code: 1, message: "denied" }); } };
  const d = await sampleGeolocation(denied as never, 5); assert.equal(calls, 1, "izin ditolak → tidak diulang"); assert.equal((d[0] as Extract<GeoSample, { ok: false }>).message, "izin lokasi ditolak");
  assert.equal(summarizeAccuracy(d).medianM, null);
  assert.equal((await sampleGeolocation(null))[0]!.ok, false);
});

test("DIAG jam, kamera, lingkungan, laporan: selisih jam > 30 dtk ditandai; foto lama/galeri ditandai; galat API perangkat tidak menggagalkan laporan", async () => {
  const srv = "2026-12-04T00:00:00.000Z"; const base = Date.parse(srv);
  assert.deepEqual(clockSkew(srv, base + 4000, base + 6000), { skewSec: 5, ok: true }); assert.equal(clockSkew(srv, base + 45000, base + 45000).ok, false); assert.deepEqual(clockSkew(null, 0, 0), { skewSec: null, ok: null });
  const now = base + 10_000;
  const fresh = describeCapture({ name: "a.jpg", size: 6 * 1024 * 1024, type: "image/jpeg", lastModified: base }, { w: 4000, h: 3000 }, now)!;
  assert.deepEqual([fresh.sizeKb, fresh.over5Mb, fresh.freshFromCamera, fresh.width], [6144, true, true, 4000]);
  assert.equal(describeCapture({ name: "b.jpg", size: 10, type: "", lastModified: base - 86400_000 }, null, now)!.freshFromCamera, false);
  const env = await collectEnvironment({ userAgent: "Mozilla/5.0 (Linux; Android 14; SM-A145F)", onLine: false, connection: { effectiveType: "3g", rtt: 600 },
    permissions: { query: async ({ name }) => { if (name === "camera") throw new Error("unsupported"); return { state: "granted" }; } },
    storage: { estimate: async () => { throw new Error("x"); }, persisted: async () => false }, getBattery: async () => ({ level: 0.42, charging: false }) }, { innerWidth: 360, innerHeight: 640, devicePixelRatio: 3 });
  assert.equal(env.isAndroid, true); assert.equal(env.webdriver, false); assert.equal((await collectEnvironment({ webdriver: true }, {})).webdriver, true, "otomasi terdeteksi"); assert.deepEqual(env.permissions, { geolocation: "granted", camera: "unsupported" }); assert.equal(env.network.effectiveType, "3g");
  assert.equal(env.storage.usageBytes, null); assert.equal(env.storage.persisted, false); assert.deepEqual(env.battery, { levelPct: 42, charging: false }); assert.equal(env.viewport.width, 360);
  const rep = buildReport({ deviceLabel: "  HP-01 ".padEnd(80, "x"), testerNote: "uji", release: "abc", env, idb: null, localDrafts: {}, geo: null, camera: null, clock: null, timing: null }, new Date(srv));
  assert.equal(rep.kind, "IPIT-DEVICE-DIAGNOSTIC/1"); assert.equal(rep.deviceLabel.length, 40); assert.equal(rep.createdAt, srv);
});

test("DIAG UI: menu untuk semua peran IPIT; halaman ada; tidak mengirim data (tanpa POST/unggah), foto tidak disimpan", () => {
  const item = fieldTestNav.flatMap((g) => g.items).find((i) => i.label === "Diagnostik Perangkat")!; assert.equal(findNavItem(item.href)?.group.id, "uji-lapangan");
  assert.match(readFileSync("src/components/dashboard/shell/Sidebar.tsx", "utf8"), /...fieldTestNav/, "tampil di sidebar");
  for (const r of ["youth_companion", "reviewer", "provincial_admin", "super_admin"]) assert.equal(navVisible(item, { ipitRole: r }), true, r);
  assert.equal(navVisible(item, {}), false);
  assert.ok(existsSync("src/app/ipit/dashboard/diagnostik-perangkat/page.tsx"));
  const src = readFileSync("src/components/dashboard/diagnostics/DeviceDiagnostics.tsx", "utf8") + readFileSync("src/features/ipit/diagnostics/device-diagnostics.ts", "utf8");
  assert.ok(!/method:\s*"(POST|PUT|PATCH|DELETE)"|FormData|sendBeacon|localStorage|sessionStorage|console\.log/.test(src), "tidak mengirim/menyimpan data");
  assert.match(src, /\/ipit\/ready/); assert.match(src, /capture="environment"/);
});
