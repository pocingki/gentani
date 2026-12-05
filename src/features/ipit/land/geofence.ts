import { bboxCenter, makeProjection } from "./geometry";
import type { PolygonGeometry, Position } from "./types";

/**
 * GEOFENCE LAPORAN: posisi pelapor (dan titik pengambilan foto) harus DI DALAM poligon lahan hasil ukur,
 * atau paling jauh `toleranceM` di luar batasnya. Dipakai frontend (cek awal) dan server (yang berwenang).
 */
type XY = [number, number];
function inside(p: XY, ring: XY[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function segDist(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
/** Jarak (m) titik ke poligon: 0 bila di dalam, selain itu jarak terpendek ke garis batas. */
export function distanceOutsideM(geometry: PolygonGeometry, point: { lat: number; lng: number }): number {
  const ring = geometry.coordinates[0] ?? [];
  if (ring.length < 4) return Number.POSITIVE_INFINITY;
  const proj = makeProjection(bboxCenter(ring));
  const xy = ring.map((q) => proj.toXY(q as Position) as XY);
  const p = proj.toXY([point.lng, point.lat]) as XY;
  if (inside(p, xy)) return 0;
  let m = Number.POSITIVE_INFINITY;
  for (let i = 0; i < xy.length - 1; i++) m = Math.min(m, segDist(p, xy[i]!, xy[i + 1]!));
  return m;
}
export type GeofenceResult = { ok: boolean; distanceM: number };
export const checkGeofence = (geometry: PolygonGeometry, point: { lat: number; lng: number }, toleranceM: number): GeofenceResult => {
  const d = distanceOutsideM(geometry, point); return { ok: d <= toleranceM, distanceM: Math.round(d * 10) / 10 };
};
export const geofenceMessage = (r: GeofenceResult, toleranceM: number, what = "Posisi Anda") =>
  r.distanceM === 0 ? `${what} berada di dalam lahan.` : r.ok ? `${what} ${r.distanceM} m di luar batas lahan (masih dalam toleransi ${toleranceM} m).`
    : `${what} ${r.distanceM} m di luar batas lahan. Maksimal ${toleranceM} m di luar batas — lakukan di lahan yang dipilih.`;
