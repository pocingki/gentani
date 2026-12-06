import type { NationalLandMapItem } from "@/features/ipit/dashboard/types";

/** Kunci pencocokan nama provinsi (tabel dasbor ↔ data lahan): huruf kecil, spasi dirapikan. */
export const provinceKey = (p: string | null | undefined) => (p ?? "").trim().replace(/\s+/g, " ").toLowerCase();
/** Batas (bbox) seluruh poligon lahan di satu provinsi; null bila tidak ada. */
export function provinceBounds(items: NationalLandMapItem[], province: string): [[number, number], [number, number]] | null {
  const k = provinceKey(province); let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const l of items) if (provinceKey(l.province) === k) for (const [x, y] of l.geometry.coordinates[0] ?? []) { w = Math.min(w, x!); e = Math.max(e, x!); s = Math.min(s, y!); n = Math.max(n, y!); }
  return Number.isFinite(w) ? [[w, s], [e, n]] : null;
}
