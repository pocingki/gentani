import { overlapConfig } from "@/config/land";
import { bboxCenter, makeProjection, polygonPerimeterM } from "./geometry";
import type { OverlapKind, PolygonGeometry, Position } from "./types";

/**
 * Deteksi tumpang tindih ADVISORI di frontend. Yang berwenang adalah backend (PostGIS: ST_Intersects/ST_Intersection
 * pada geography, dengan indeks spasial). Frontend hanya memberi peringatan awal dan hanya dapat membandingkan dengan
 * geometri yang memang sudah dimuat (tidak pernah memuat lahan petani lain secara massal).
 *
 * Klasifikasi (toleransi dapat dikonfigurasi, lihat config/land.ts):
 *  - duplicate        : irisan ≥ duplicateRatio terhadap KEDUA lahan
 *  - overlap          : ada irisan "kokoh" (titik yang berjarak > toleransi dari kedua batas)
 *  - minor-deviation  : ada irisan, tetapi hanya pita tipis selebar ≤ 2× toleransi (deviasi pengukuran)
 *  - shared-boundary  : tanpa irisan luas, batas berjarak ≤ toleransi (berbagi batas)
 * Irisan dihitung dengan sampling grid (galat kecil, cukup untuk peringatan); bukan perhitungan eksak.
 */
type XY = [number, number];
type Tol = { toleranceM: number; duplicateRatio: number; gridSize: number };

function inRing(pt: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSeg(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
const distToRing = (p: XY, ring: XY[]) => {
  let d = Infinity;
  for (let i = 0; i < ring.length - 1; i++) d = Math.min(d, distToSeg(p, ring[i], ring[i + 1]));
  return d;
};
function ringsDistance(a: XY[], b: XY[]) {
  let d = Infinity;
  for (let i = 0; i < a.length - 1; i++) d = Math.min(d, distToRing(a[i], b));
  for (let i = 0; i < b.length - 1; i++) d = Math.min(d, distToRing(b[i], a));
  return d;
}
const planarArea = (r: XY[]) => {
  let s = 0;
  for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s) / 2;
};

export type OverlapAssessment = { kind: OverlapKind; overlapAreaM2: number; ratio: number } | null;

export function assessOverlap(a: PolygonGeometry, b: PolygonGeometry, tol: Partial<Tol> = {}): OverlapAssessment {
  const t: Tol = { ...overlapConfig, ...tol };
  const ra = a.coordinates[0] as Position[];
  const rb = b.coordinates[0] as Position[];
  const proj = makeProjection(bboxCenter([...ra, ...rb]));
  const A = ra.map(proj.toXY) as XY[];
  const B = rb.map(proj.toXY) as XY[];
  const areaA = planarArea(A), areaB = planarArea(B);
  const minArea = Math.min(areaA, areaB);
  if (minArea <= 0) return null;

  const bb = (r: XY[]) => ({ x0: Math.min(...r.map((p) => p[0])), x1: Math.max(...r.map((p) => p[0])), y0: Math.min(...r.map((p) => p[1])), y1: Math.max(...r.map((p) => p[1])) });
  const ba = bb(A), bbb = bb(B);
  const ox0 = Math.max(ba.x0, bbb.x0), ox1 = Math.min(ba.x1, bbb.x1), oy0 = Math.max(ba.y0, bbb.y0), oy1 = Math.min(ba.y1, bbb.y1);
  const touching = () => ringsDistance(A, B) <= t.toleranceM;

  // Tanpa irisan kotak pembatas (dengan toleransi): tidak ada hubungan
  if (ox1 - ox0 < -t.toleranceM || oy1 - oy0 < -t.toleranceM) return null;

  let plain = 0, firm = 0;
  const w = ox1 - ox0, h = oy1 - oy0;
  if (w > 1e-6 && h > 1e-6) {
    const n = t.gridSize;
    const dx = w / n, dy = h / n, cell = dx * dy;
    let cp = 0, cf = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const p: XY = [ox0 + (i + 0.5) * dx, oy0 + (j + 0.5) * dy];
        if (!inRing(p, A) || !inRing(p, B)) continue;
        cp++;
        if (distToRing(p, A) > t.toleranceM && distToRing(p, B) > t.toleranceM) cf++;
      }
    }
    plain = cp * cell;
    firm = cf * cell;
  }
  if (plain < 0.01) return touching() ? { kind: "shared-boundary", overlapAreaM2: 0, ratio: 0 } : null;

  const ratio = plain / minArea;
  if (plain / areaA >= t.duplicateRatio && plain / areaB >= t.duplicateRatio) return { kind: "duplicate", overlapAreaM2: plain, ratio };
  if (firm > 0) return { kind: "overlap", overlapAreaM2: plain, ratio };
  return { kind: "minor-deviation", overlapAreaM2: plain, ratio };
}

export const OVERLAP_LABEL: Record<OverlapKind, string> = {
  duplicate: "Geometri duplikat",
  overlap: "Tumpang tindih",
  "minor-deviation": "Deviasi pengukuran kecil",
  "shared-boundary": "Berbagi batas",
};
export const OVERLAP_HELP: Record<OverlapKind, string> = {
  duplicate: "Poligon hampir sama dengan lahan lain. Periksa apakah lahan yang sama terdaftar dua kali.",
  overlap: "Ada bagian yang menumpuk dengan lahan lain. Periksa ulang batas; sebagian kasus sah (mis. pengaturan pengelolaan bersama).",
  "minor-deviation": "Irisan sangat tipis, dalam kisaran galat GPS. Biasanya tidak perlu tindakan.",
  "shared-boundary": "Lahan berbatasan langsung dan menggunakan batas yang sama. Ini wajar.",
};
export const overlapNeedsReview = (k: OverlapKind) => k === "duplicate" || k === "overlap";
export { polygonPerimeterM };
