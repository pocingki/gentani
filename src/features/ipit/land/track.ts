import { bboxCenter, buildPolygon, closeRing, distanceM, makeProjection, ringAreaM2, segmentsIntersect } from "./geometry";
import type { Position, SurveyVertex } from "./types";

/**
 * MODE JEJAK OTOMATIS: garis mengikuti langkah pengguna (tanpa menekan "Catat titik" di tiap sudut).
 * Titik direkam otomatis saat pengguna berpindah cukup jauh; saat poligon ditutup jejak dirapikan:
 * titik berlebih pada garis lurus dibuang (Douglas–Peucker) dan simpul kecil akibat goyangan GPS / jalan bolak-balik dipotong.
 * Titik yang tersisa adalah titik GPS asli, ditambah titik potong tepat di garis jejak bila simpul dipotong (tidak ada koordinat karangan).
 */

/**
 * Jarak minimum antar titik otomatis: 1,5–3 m (30% akurasi, dibatasi). Cukup rapat agar garis langsung mengikuti langkah,
 * cukup longgar agar goyangan GPS saat diam tidak menjadi titik. Sisa goyangan dirapikan saat poligon ditutup.
 */
export const autoStepM = (accuracyM: number | null, minM = 1.5) => Math.max(minM, Math.min(accuracyM ?? 5, 10) * 0.3);

type XY = [number, number];

/** Douglas–Peucker pada bidang lokal (meter); mempertahankan titik pertama & terakhir. */
export function simplifyTrack<T extends { lng: number; lat: number }>(pts: T[], toleranceM: number): T[] {
  if (pts.length <= 3) return pts;
  const proj = makeProjection(bboxCenter(pts.map((p) => [p.lng, p.lat] as Position)));
  const xy = pts.map((p) => proj.toXY([p.lng, p.lat]) as XY);
  const keep = new Array<boolean>(pts.length).fill(false); keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let max = -1, idx = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(xy[i]!, xy[a]!, xy[b]!); if (d > max) { max = d; idx = i; } }
    if (idx > 0 && max > toleranceM) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function segDist(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Potong simpul (loop) pada cincin tertutup. Di titik perpotongan dua ruas, cincin dipecah dua; bagian yang lebih luas dipertahankan.
 * Titik perpotongan (terletak tepat di garis jejak antara dua titik GPS) disisipkan sebagai titik batas agar sudut tidak hilang.
 */
export function removeLoops<T extends { lng: number; lat: number }>(pts: T[], maxIter = 200): T[] {
  let cur = pts;
  for (let it = 0; it < maxIter && cur.length >= 4; it++) {
    const hit = firstCrossing(cur); if (!hit) break;
    const { i, j, at } = hit; const n = cur.length;
    const x = { ...cur[(i + 1) % n]!, lng: at[0], lat: at[1] } as T;
    const inner = [x, ...cur.slice(i + 1, j + 1)];             // simpul antara ruas i dan ruas j
    const outer = [...cur.slice(0, i + 1), x, ...cur.slice(j + 1)];
    const area = (r: T[]) => (r.length < 3 ? 0 : ringAreaM2(closeRing(r.map((p) => [p.lng, p.lat] as Position))));
    const next = (area(outer) >= area(inner) ? outer : inner).filter((p, k, a) => k === 0 || distanceM([p.lng, p.lat], [a[k - 1]!.lng, a[k - 1]!.lat]) > 0.01);
    if (next.length < 3 || next.length > cur.length) break;
    if (next.length === cur.length && it > 0 && firstCrossing(next)?.i === i) break;
    cur = next;
  }
  return cur;
}
function firstCrossing(pts: { lng: number; lat: number }[]): { i: number; j: number; at: Position } | null {
  const n = pts.length; const proj = makeProjection(bboxCenter(pts.map((p) => [p.lng, p.lat] as Position)));
  const xy = pts.map((p) => proj.toXY([p.lng, p.lat]) as XY);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // ruas penutup bersebelahan dengan ruas pertama
    const a = xy[i]!, b = xy[(i + 1) % n]!, c = xy[j]!, d = xy[(j + 1) % n]!;
    if (segmentsIntersect(a, b, c, d)) {
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      const t = Math.abs(den) < 1e-12 ? 0.5 : ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
      return { i, j, at: proj.toLngLat(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])) };
    }
  }
  return null;
}

/** Rapikan jejak menjadi titik batas poligon yang valid. Toleransi dinaikkan bertahap bila masih belum valid. */
export function cleanTrack(vertices: SurveyVertex[]): SurveyVertex[] {
  let best = vertices; const base = trimOvershoot(dropDuplicates(vertices));
  for (const tol of [0.75, 1.5, 2.5, 4]) {
    const v = removeLoops(simplifyTrack(base, tol));
    best = v;
    if (buildPolygon(v.map((p) => [p.lng, p.lat])).valid) return v;
  }
  return best;
}
/** Pengguna biasanya berjalan sedikit MELEWATI titik awal: potong ekor jejak setelah titik yang paling dekat ke titik awal. */
export function trimOvershoot<T extends { lng: number; lat: number }>(v: T[]): T[] {
  if (v.length < 8) return v;
  const d = (p: T) => distanceM([v[0]!.lng, v[0]!.lat], [p.lng, p.lat]);
  let k = v.length - 1;
  for (let i = Math.floor(v.length * 0.6); i < v.length; i++) if (d(v[i]!) < d(v[k]!)) k = i;
  return v.slice(0, k + 1);
}
function dropDuplicates(v: SurveyVertex[]) {
  const out: SurveyVertex[] = [];
  for (const p of v) if (!out.some((q) => distanceM([q.lng, q.lat], [p.lng, p.lat]) < 0.05)) out.push(p);
  return out;
}

/** Panjang jejak (m) dan apakah posisi sekarang sudah kembali dekat titik awal (saran menutup poligon). */
export function trackLengthM(v: { lng: number; lat: number }[]) {
  let s = 0; for (let i = 1; i < v.length; i++) s += distanceM([v[i - 1]!.lng, v[i - 1]!.lat], [v[i]!.lng, v[i]!.lat]); return s;
}
export function backNearStart(v: { lng: number; lat: number }[], cur: { lng: number; lat: number; accuracyM: number | null } | null) {
  if (!cur || v.length < 6 || trackLengthM(v) < 30) return false;
  return distanceM([v[0]!.lng, v[0]!.lat], [cur.lng, cur.lat]) <= Math.max(5, Math.min(cur.accuracyM ?? 5, 15));
}
