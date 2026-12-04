import type { LandListItem, LandSearchParams, LandSearchResult } from "./types";
import { USAGE_LABEL } from "./labels";

export const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Referensi perilaku pencarian/filter/urut/paginasi (diuji unit). Server melakukan pencarian sebenarnya. */
export function applyLandSearch(all: LandListItem[], p: LandSearchParams): LandSearchResult {
  const q = normalize(p.query);
  let rows = all.filter((l) => {
    if (p.farmerId && l.farmerId !== p.farmerId) return false;
    if (q) {
      const hay = [l.landId ?? "", l.name, l.farmerName, l.provinceName, l.regencyName, l.villageName].map(normalize).join("|");
      if (!hay.includes(q)) return false;
    }
    if (p.province && l.provinceName !== p.province) return false;
    if (p.status && l.status !== p.status) return false;
    if (p.usage && l.mainUsage !== p.usage) return false;
    if (p.verification && l.verification !== p.verification) return false;
    return true;
  });
  const dir = p.sortDir === "asc" ? 1 : -1;
  rows = [...rows].sort((a, b) => {
    switch (p.sortKey) {
      case "name": return a.name.localeCompare(b.name, "id") * dir;
      case "landId": return (a.landId ?? "~").localeCompare(b.landId ?? "~", "id") * dir;
      case "areaM2": return ((a.areaM2 ?? -1) - (b.areaM2 ?? -1)) * dir;
      case "updatedAt": return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * dir;
    }
  });
  const total = rows.length;
  const start = (p.page - 1) * p.pageSize;
  const provinces = [...new Set(all.map((l) => l.provinceName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  return { items: rows.slice(start, start + p.pageSize), total, page: p.page, pageSize: p.pageSize, facets: { provinces } };
}
export const usageText = (u: LandListItem["mainUsage"]) => (u ? USAGE_LABEL[u] : "—");
