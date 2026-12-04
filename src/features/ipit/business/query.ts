import { SECTOR_LABEL } from "./labels";
import type { BusinessListItem, BusinessSearchParams, BusinessSearchResult } from "./types";

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Referensi perilaku pencarian/filter/urut/paginasi (diuji unit). Server melakukan pencarian sebenarnya. `commodityNames` dipakai pencarian komoditas. */
export function applyBusinessSearch(all: (BusinessListItem & { commodityNames: string[] })[], p: BusinessSearchParams): BusinessSearchResult {
  const q = normalize(p.query);
  let rows = all.filter((u) => {
    if (p.farmerId && u.farmerId !== p.farmerId) return false;
    if (q) {
      const hay = [u.name, u.farmerName, u.farmerNationalId ?? "", ...u.commodityNames].map(normalize).join("|");
      if (!hay.includes(q)) return false;
    }
    if (p.sector && u.sector !== p.sector) return false;
    if (p.status && u.operationalStatus !== p.status) return false;
    if (p.province && u.provinceName !== p.province) return false;
    if (p.regency && u.regencyName !== p.regency) return false;
    return true;
  });
  const dir = p.sortDir === "asc" ? 1 : -1;
  rows = [...rows].sort((a, b) => {
    switch (p.sortKey) {
      case "name": return a.name.localeCompare(b.name, "id") * dir;
      case "sector": return SECTOR_LABEL[a.sector].localeCompare(SECTOR_LABEL[b.sector], "id") * dir;
      case "updatedAt": return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * dir;
    }
  });
  const total = rows.length;
  const start = (p.page - 1) * p.pageSize;
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  return {
    items: rows.slice(start, start + p.pageSize).map(({ commodityNames: _c, ...rest }) => { void _c; return rest; }),
    total, page: p.page, pageSize: p.pageSize,
    facets: { provinces: uniq(all.map((u) => u.provinceName)), regencies: uniq(all.filter((u) => !p.province || u.provinceName === p.province).map((u) => u.regencyName)) },
  };
}
