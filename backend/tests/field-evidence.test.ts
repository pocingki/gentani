// BUKTI LAPANGAN laporan (keputusan pemilik 2026-12-06): posisi pelapor & titik foto di dalam poligon lahan terukur (toleransi 5 m),
// dan foto wajib dari kamera aplikasi (bukan galeri). Data sintetis; DB SQLite nyata in-memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, sharp, q, type World } from "./helpers";
import * as A from "../src/activity";
import { makeProjection } from "@/features/ipit/land/geometry";
import type { HttpError } from "../src/http";

const P = makeProjection([107.6, -6.9]);
const ll = (x: number, y: number) => { const [lng, lat] = P.toLngLat(x, y); return { lat, lng }; };
// Lahan persegi 40×40 m (titik asal = sudut barat daya).
const SQUARE = { type: "Polygon", coordinates: [[[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]].map(([x, y]) => P.toLngLat(x!, y!))] };
const T = "2026-06-09T09:00:00.000Z";
const cam = (x: number, y: number, at = T) => ({ source: "camera" as const, ...ll(x, y), accuracyM: 4, capturedAt: at });
async function setup(measured = true) {
  const w = await makeWorld({ env: { REPORT_FIELD_CHECKS: "true" } });
  w.clock.t = new Date("2026-06-09T10:00:00Z");
  const s = farmerFor(w, w.c1, 1);
  if (measured) q.run(w.d.db, "UPDATE lands SET geometry_json = ? WHERE id = ?", JSON.stringify(SQUARE), s.land.id);
  return { w, s };
}
const err = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === "function" ? p() : p); } catch (e) { return e as HttpError; } return null; };
const report = (w: World, s: ReturnType<typeof farmerFor>, at: { x: number; y: number } | null, over: Record<string, unknown> = {}) =>
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: at ? { ...ll(at.x, at.y), accuracyM: 4 } : null, ...over }));
const submit = (w: World, id: string) => A.submitReport(w.d, w.c1, id, { expectedVersion: A.getReport(w.d, w.c1, id).version });

test("FIELD-PHOTO: hanya jepretan kamera aplikasi (JPEG tanpa EXIF + titik GPS + waktu wajar); berkas galeri/PNG/tanpa metadata ditolak", async () => {
  const { w, s } = await setup(); const r = report(w, s, { x: 20, y: 20 });
  const up = (data: Buffer, capture: unknown, id: string, mime = "image/jpeg") => A.addAttachment(w.d, w.c1, r.id, { data, name: "f.jpg", claimedMime: mime, capture: capture as never }, id);
  assert.equal((await err(up(await jpeg(1), null, "att-fe-none-0001")))?.code, "CAMERA_PHOTO_REQUIRED", "tanpa metadata kamera");
  const exif = await sharp!(await jpeg(2)).withMetadata({ exif: { IFD0: { Make: "HP Galeri", Model: "X" } } }).jpeg().toBuffer();
  assert.ok(A.hasExif(exif)); assert.equal(A.hasExif(await jpeg(3)), false);
  assert.equal((await err(up(exif, cam(20, 20), "att-fe-exif-0001")))?.code, "CAMERA_PHOTO_REQUIRED", "berkas dengan EXIF (galeri/kamera HP)");
  const png = await sharp!(await jpeg(4)).png().toBuffer();
  assert.equal((await err(up(png, cam(20, 20), "att-fe-png-00001", "image/png")))?.code, "CAMERA_PHOTO_REQUIRED");
  assert.equal((await err(up(await jpeg(5), cam(20, 20, "2026-05-01T00:00:00Z"), "att-fe-old-00001")))?.code, "CAMERA_PHOTO_STALE");
  assert.equal((await err(up(await jpeg(6), cam(20, 20, "2026-06-10T00:00:00Z"), "att-fe-fut-00001")))?.code, "CAMERA_PHOTO_STALE");
  await up(await jpeg(7), cam(20, 20), "att-fe-ok-000001");
  const row = q.one<{ capture_source: string; capture_lat: number; captured_at: string }>(w.d.db, "SELECT capture_source, capture_lat, captured_at FROM activity_attachments WHERE id = 'att-fe-ok-000001'")!;
  assert.equal(row.capture_source, "camera"); assert.ok(Math.abs(row.capture_lat - ll(20, 20).lat) < 1e-9); assert.equal(row.captured_at, T);
  assert.equal(A.parseCapture({ source: "galeri", lat: 1, lng: 1, capturedAt: T }), null); assert.equal(A.parseCapture({ source: "camera", lat: 99, lng: 1, capturedAt: T }), null);
});

test("FIELD-GEOFENCE: di dalam lahan & ≤ 5 m di luar boleh; > 5 m ditolak; foto di luar lahan ditolak; lahan belum diukur/tanpa lahan/tanpa GPS ditolak", async () => {
  const { w, s } = await setup();
  const withPhoto = async (at: { x: number; y: number } | null, photo: [number, number], seed: number, over: Record<string, unknown> = {}) => {
    const r = report(w, s, at, over); await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(seed), name: "f.jpg", claimedMime: "image/jpeg", capture: cam(...photo) }, `att-fe-g-${seed}-${r.id.slice(0, 8)}`); return r.id;
  };
  assert.equal(submit(w, await withPhoto({ x: 20, y: 20 }, [10, 10], 11)).status, "submitted", "di dalam lahan");
  assert.equal(submit(w, await withPhoto({ x: 44, y: 20 }, [43, 30], 12, { title: "Pendampingan tepi lahan" })).status, "submitted", "4 m di luar batas: masih toleransi");
  let e = await err(async () => submit(w, await withPhoto({ x: 46, y: 20 }, [20, 20], 13, { title: "Pendampingan luar lahan" })));
  assert.equal(e?.code, "OUTSIDE_LAND"); assert.match(e!.message, /6 m di luar batas lahan/);
  e = await err(async () => submit(w, await withPhoto({ x: 20, y: 20 }, [80, 80], 14, { title: "Foto dari tempat lain" })));
  assert.equal(e?.code, "PHOTO_OUTSIDE_LAND");
  e = await err(async () => submit(w, await withPhoto(null, [20, 20], 15, { title: "Tanpa lokasi GPS" })));
  assert.equal(e?.code, "LOCATION_REQUIRED");
  const noPhoto = report(w, s, { x: 20, y: 20 }, { title: "Tanpa foto kamera" });
  assert.equal((await err(() => submit(w, noPhoto.id)))?.code, "CAMERA_PHOTO_REQUIRED");
  e = await err(async () => submit(w, await withPhoto({ x: 20, y: 20 }, [20, 20], 16, { title: "Tanpa lahan", landParcelId: null })));
  assert.equal(e?.code, "LAND_REQUIRED");
  // tipe tanpa lahan (pelatihan): cukup GPS + foto kamera, tanpa geofence
  assert.equal(submit(w, await withPhoto({ x: 900, y: 900 }, [900, 900], 17, { type: "pelatihan-edukasi", title: "Pelatihan di balai desa", landParcelId: null })).status, "submitted");
  // koreksi yang memindahkan lokasi ke luar lahan ditolak
  const okId = q.one<{ id: string }>(w.d.db, "SELECT id FROM activity_reports WHERE title = 'Pendampingan budidaya padi'")!.id;
  e = await err(() => A.correctReport(w.d, w.c1, okId, { reason: "Perbaiki lokasi", expectedVersion: A.getReport(w.d, w.c1, okId).version, changes: { coordinates: { ...ll(70, 70), accuracyM: 4 } } }));
  assert.equal(e?.code, "OUTSIDE_LAND");
});

test("FIELD-GEOFENCE: lahan belum diukur → LAND_NOT_MEASURED; revisi hasil ukur yang menunggu verifikasi sudah dipakai", async () => {
  const { w, s } = await setup(false);
  const r = report(w, s, { x: 20, y: 20 });
  await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(21), name: "f.jpg", claimedMime: "image/jpeg", capture: cam(20, 20) }, "att-fe-nm-000001");
  assert.equal((await err(() => submit(w, r.id)))?.code, "LAND_NOT_MEASURED");
  q.run(w.d.db, "UPDATE lands SET pending_json = ? WHERE id = ?", JSON.stringify({ revision: 1, geometry: SQUARE }), s.land.id);
  assert.equal(submit(w, r.id).status, "submitted");
});
