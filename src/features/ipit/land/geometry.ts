import type { GeometryCheck, GeometryIssue, PolygonGeometry, Position } from "./types";

/**
 * Utilitas geometri lahan. Ditulis sendiri karena Turf.js tidak terpasang di lingkungan pengembangan ini
 * (tanpa jaringan). Algoritma sengaja baku dan diuji; jika @turf/turf dipasang, hasilnya dapat dibandingkan
 * (lihat tests/unit/land-geometry.test.ts). Semua koordinat WGS84 [bujur, lintang] dalam derajat.
 *
 * LUAS: dihitung geodesik pada elipsoid WGS84 — lintang dikonversi ke lintang authalic (luas-sama) lalu dipakai
 * rumus Chamberlain–Duquette pada bola berjari-jari authalic. Lintang/bujur TIDAK diperlakukan sebagai meter kartesian.
 * Cincin dianggap dibatasi garis lurus pada bidang (bujur, lintang) — pendekatan baku, sangat akurat untuk lahan
 * (galat jauh di bawah ketidakpastian GPS). Backend (PostGIS geography) tetap yang berwenang.
 *
 * Tidak mendukung lubang (hole) dan poligon yang melintasi antimeridian.
 */

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function authalicQ(phi: number) {
  const s = Math.sin(phi);
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
}
const QP = authalicQ(Math.PI / 2);
const RQ2 = A * A * (QP / 2);

export const isValidPosition = (p: unknown): p is Position =>
  Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number" &&
  Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;

const same = (a: Position, b: Position) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

/** Proyeksi bidang lokal (meter) di sekitar titik acuan; hanya untuk uji persimpangan/jarak/grid, BUKAN untuk luas. */
export function makeProjection(ref: Position) {
  const phi = rad(ref[1]);
  const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLng = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);
  return {
    toXY: (p: Position): [number, number] => [(p[0] - ref[0]) * mLng, (p[1] - ref[1]) * mLat],
    toLngLat: (x: number, y: number): Position => [ref[0] + x / mLng, ref[1] + y / mLat],
  };
}

export function bboxCenter(points: Position[]): Position {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

/** Jarak haversine (meter) antar dua titik. */
export function distanceM(a: Position, b: Position): number {
  const R = 6371008.8;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const closeRing = (pts: Position[]): Position[] =>
  pts.length > 0 && same(pts[0], pts[pts.length - 1]) ? pts : [...pts, pts[0]];

/** Luas cincin tertutup (m²) pada elipsoid WGS84 (lihat catatan di atas). */
export function ringAreaM2(ring: Position[]): number {
  if (ring.length < 4) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [l1, p1] = ring[i];
    const [l2, p2] = ring[i + 1];
    let dl = rad(l2 - l1);
    if (dl > Math.PI) dl -= 2 * Math.PI;
    if (dl < -Math.PI) dl += 2 * Math.PI;
    const b1 = Math.asin(authalicQ(rad(p1)) / QP);
    const b2 = Math.asin(authalicQ(rad(p2)) / QP);
    sum += dl * (2 + Math.sin(b1) + Math.sin(b2));
  }
  return (Math.abs(sum) * RQ2) / 2;
}

export const areaM2 = (g: PolygonGeometry) => ringAreaM2(g.coordinates[0]);
export const m2ToHa = (m2: number) => m2 / 10_000;

/** Luas bertanda pada bidang lokal: >0 berlawanan jarum jam. */
function signedPlanarArea(xy: [number, number][]) {
  let s = 0;
  for (let i = 0; i < xy.length - 1; i++) s += xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
  return s / 2;
}

export function centroidOf(ring: Position[]): Position {
  const proj = makeProjection(bboxCenter(ring));
  const xy = ring.map(proj.toXY);
  const a = signedPlanarArea(xy);
  if (Math.abs(a) < 1e-9) {
    const n = ring.length - 1 || 1;
    return [ring.slice(0, n).reduce((s, p) => s + p[0], 0) / n, ring.slice(0, n).reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < xy.length - 1; i++) {
    const cross = xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
    cx += (xy[i][0] + xy[i + 1][0]) * cross;
    cy += (xy[i][1] + xy[i + 1][1]) * cross;
  }
  return proj.toLngLat(cx / (6 * a), cy / (6 * a));
}

/** Urutan berlawanan jarum jam (RFC 7946). */
export function ccw(ring: Position[]): Position[] {
  const proj = makeProjection(bboxCenter(ring));
  return signedPlanarArea(ring.map(proj.toXY)) < 0 ? [...ring].reverse() : ring;
}

type XY = [number, number];
const orient = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const EPS = 1e-9;
const onSeg = (a: XY, b: XY, p: XY) =>
  Math.min(a[0], b[0]) - EPS <= p[0] && p[0] <= Math.max(a[0], b[0]) + EPS && Math.min(a[1], b[1]) - EPS <= p[1] && p[1] <= Math.max(a[1], b[1]) + EPS;
/** Dua ruas berpotongan (termasuk bersentuhan/kolinear tumpang tindih). */
export function segmentsIntersect(p1: XY, p2: XY, p3: XY, p4: XY): boolean {
  const d1 = orient(p3, p4, p1), d2 = orient(p3, p4, p2), d3 = orient(p1, p2, p3), d4 = orient(p1, p2, p4);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  if (Math.abs(d1) <= EPS && onSeg(p3, p4, p1)) return true;
  if (Math.abs(d2) <= EPS && onSeg(p3, p4, p2)) return true;
  if (Math.abs(d3) <= EPS && onSeg(p1, p2, p3)) return true;
  if (Math.abs(d4) <= EPS && onSeg(p1, p2, p4)) return true;
  return false;
}

/** Cincin memotong dirinya sendiri (ruas tak bersebelahan berpotongan atau bersentuhan). */
export function hasSelfIntersection(ring: Position[]): boolean {
  const n = ring.length - 1; // jumlah ruas
  if (n < 4) return false; // segitiga tak mungkin memotong diri
  const proj = makeProjection(bboxCenter(ring));
  const xy = ring.map(proj.toXY) as XY[];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // bersebelahan
      if (segmentsIntersect(xy[i], xy[i + 1], xy[j], xy[j + 1])) return true;
    }
  }
  return false;
}

const issue = (code: GeometryIssue["code"], message: string): GeometryIssue => ({ code, message });

/**
 * Memvalidasi cincin TERTUTUP. Urutan pemeriksaan: koordinat → penutupan → titik berbeda (≥3) → duplikat →
 * persilangan diri → luas nol. Mengembalikan semua isu yang relevan pada tahap yang gagal.
 */
export function checkRing(ring: unknown): GeometryCheck {
  if (!Array.isArray(ring) || ring.length === 0 || !ring.every(isValidPosition))
    return { valid: false, issues: [issue("INVALID_COORDINATE", "Ada koordinat yang tidak valid (harus angka; bujur −180–180, lintang −90–90).")] };
  const r = ring as Position[];
  if (r.length < 2 || !same(r[0], r[r.length - 1]))
    return { valid: false, issues: [issue("NOT_CLOSED", "Poligon belum tertutup: titik pertama dan terakhir harus sama.")] };
  const open = r.slice(0, -1);
  const distinct = open.filter((p, i) => open.findIndex((q) => same(p, q)) === i);
  if (distinct.length < 3)
    return { valid: false, issues: [issue("TOO_FEW_VERTICES", "Poligon membutuhkan minimal tiga titik batas yang berbeda.")] };
  if (distinct.length !== open.length)
    return { valid: false, issues: [issue("DUPLICATE_VERTICES", "Ada titik batas yang sama lebih dari sekali. Hapus titik duplikat.")] };
  if (hasSelfIntersection(r))
    return { valid: false, issues: [issue("SELF_INTERSECTION", "Garis batas saling berpotongan. Periksa urutan titik atau hapus titik yang keliru.")] };
  const geometry: PolygonGeometry = { type: "Polygon", coordinates: [r] };
  const m2 = areaM2(geometry);
  if (!(m2 > 0.01)) return { valid: false, issues: [issue("ZERO_AREA", "Luas poligon nol: titik-titik berada pada satu garis.")] };
  return { valid: true, geometry, areaM2: m2, areaHa: m2ToHa(m2), centroid: centroidOf(r), vertexCount: open.length };
}

/** Memvalidasi objek GeoJSON mentah (mis. dari API). Hanya Polygon dengan satu cincin luar. */
export function checkPolygon(g: unknown): GeometryCheck {
  const o = g as { type?: unknown; coordinates?: unknown } | null;
  if (!o || o.type !== "Polygon" || !Array.isArray(o.coordinates) || o.coordinates.length !== 1)
    return { valid: false, issues: [issue("UNSUPPORTED_GEOMETRY", "Hanya GeoJSON Polygon dengan satu cincin luar (tanpa lubang) yang didukung.")] };
  return checkRing(o.coordinates[0]);
}

/** Dari daftar titik batas TERBUKA (urutan perekaman) → poligon tertutup, berlawanan jarum jam, tervalidasi. */
export function buildPolygon(vertices: Position[]): GeometryCheck {
  if (!vertices.every(isValidPosition))
    return { valid: false, issues: [issue("INVALID_COORDINATE", "Ada koordinat yang tidak valid (harus angka; bujur −180–180, lintang −90–90).")] };
  const distinct = vertices.filter((p, i) => vertices.findIndex((q) => same(p, q)) === i);
  if (distinct.length < 3) return { valid: false, issues: [issue("TOO_FEW_VERTICES", "Poligon membutuhkan minimal tiga titik batas yang berbeda.")] };
  const closed = closeRing(vertices);
  const check = checkRing(closed);
  if (!check.valid) return check;
  const oriented = ccw(closed);
  return { ...check, geometry: { type: "Polygon", coordinates: [oriented] } };
}

/** Perkiraan luas bila poligon ditutup sekarang; null bila belum valid (mis. <3 titik atau berpotongan). */
export function previewAreaM2(vertices: Position[]): number | null {
  const c = buildPolygon(vertices);
  return c.valid ? c.areaM2 : null;
}

export const polygonPerimeterM = (ring: Position[]) => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += distanceM(ring[i], ring[i + 1]);
  return s;
};

export const toDeg = deg;
