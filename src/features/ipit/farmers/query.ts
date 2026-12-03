import type { FarmerListItem, FarmerSearchParams, FarmerSearchResult } from "./types";

/**
 * Pencarian/filter/urut/paginasi murni. Dipakai OLEH DATA DEMO dan sebagai referensi perilaku
 * yang diharapkan dari API (API sungguhan melakukannya di server).
 * Pencarian cocok pada nama dan ID Petani. NIK lengkap tidak ada pada data klien, jadi pencarian
 * NIK hanya bermakna di server; di sini 16 digit angka tidak cocok dengan apa pun.
 */
export const normalizeText = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function applyFarmerSearch(all: FarmerListItem[], p: FarmerSearchParams): FarmerSearchResult {
  const q = normalizeText(p.query);
  let rows = all.filter((f) => {
    if (q && !(normalizeText(f.fullName).includes(q) || (f.nationalFarmerId ?? "").toLowerCase().includes(q))) return false;
    if (p.province && f.domicileProvince !== p.province) return false;
    if (p.registrationStatus && f.registrationStatus !== p.registrationStatus) return false;
    if (p.sector && !f.sectors.includes(p.sector)) return false;
    if (p.assignment === "ditugaskan" && !f.activeCompanion) return false;
    if (p.assignment === "belum-ditugaskan" && f.activeCompanion) return false;
    return true;
  });

  const dir = p.sortDir === "asc" ? 1 : -1;
  rows = [...rows].sort((a, b) => {
    switch (p.sortKey) {
      case "name": return a.fullName.localeCompare(b.fullName, "id") * dir;
      case "completeness": return (a.completeness - b.completeness) * dir;
      case "registeredAt": return (Date.parse(a.registeredAt) - Date.parse(b.registeredAt)) * dir;
      case "updatedAt": return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * dir;
    }
  });

  const pageSize = Math.max(1, p.pageSize);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(1, p.page), pages);
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    total: rows.length,
    page,
    pageSize,
    facets: { provinces: [...new Set(all.map((f) => f.domicileProvince))].sort((a, b) => a.localeCompare(b, "id")) },
  };
}
