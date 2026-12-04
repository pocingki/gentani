import type { ActivityCounts, ActivityListItem, ActivityReport, ActivitySearchParams, ActivitySearchResult } from "./types";

const lc = (s: string) => s.trim().toLowerCase();
export const toListItem = (r: ActivityReport): ActivityListItem => ({
  id: r.id, reportNumber: r.reportNumber, farmerId: r.farmerId, farmerName: r.farmerName, farmerNationalId: r.farmerNationalId, companion: r.companion, type: r.type,
  date: r.date, title: r.title, provinceName: r.provinceName, regencyName: r.regencyName, status: r.status, updatedAt: r.updatedAt, attachmentCount: r.attachments.length,
});

export const countByStatus = (rows: Pick<ActivityReport, "status">[]): ActivityCounts => ({
  total: rows.length,
  draft: rows.filter((r) => r.status === "draft").length,
  submitted: rows.filter((r) => r.status === "submitted").length,
  needsCorrection: rows.filter((r) => r.status === "needs-correction").length,
  corrected: rows.filter((r) => r.status === "corrected").length,
  archived: rows.filter((r) => r.status === "archived").length,
});

const STATUS_ORDER: Record<string, number> = { draft: 0, "needs-correction": 1, submitted: 2, corrected: 3, archived: 4 };

/** Pencarian: ID aktivitas, nomor laporan, Farmer ID, nama petani, judul, dan nama pendamping. */
export function applyActivitySearch(rows: ActivityReport[], p: ActivitySearchParams): ActivitySearchResult {
  const q = lc(p.query);
  let r = rows;
  if (q) r = r.filter((x) => [x.id, x.reportNumber ?? "", x.farmerNationalId ?? "", x.farmerId, x.farmerName, x.title, x.companion.name].some((s) => lc(s).includes(q)));
  if (p.dateFrom) r = r.filter((x) => x.date >= p.dateFrom);
  if (p.dateTo) r = r.filter((x) => x.date <= p.dateTo);
  if (p.type) r = r.filter((x) => x.type === p.type);
  if (p.status) r = r.filter((x) => x.status === p.status);
  if (p.farmerId) r = r.filter((x) => x.farmerId === p.farmerId);
  if (p.companionId) r = r.filter((x) => x.companion.id === p.companionId);
  if (p.province) r = r.filter((x) => x.provinceName === p.province);
  if (p.regency) r = r.filter((x) => x.regencyName === p.regency);
  const dir = p.sortDir === "asc" ? 1 : -1;
  const cmp = (a: ActivityReport, b: ActivityReport) => {
    switch (p.sortKey) {
      case "title": return a.title.localeCompare(b.title, "id") * dir;
      case "status": return ((STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)) * dir;
      case "updatedAt": return a.updatedAt.localeCompare(b.updatedAt) * dir;
      default: return a.date.localeCompare(b.date) * dir || a.updatedAt.localeCompare(b.updatedAt) * dir;
    }
  };
  const sorted = [...r].sort((a, b) => cmp(a, b) || a.id.localeCompare(b.id));
  const total = sorted.length;
  const pageSize = Math.max(1, p.pageSize);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, p.page), pages);
  const companions = new Map<string, { id: string; name: string }>();
  for (const x of rows) companions.set(x.companion.id, x.companion);
  return {
    items: sorted.slice((page - 1) * pageSize, page * pageSize).map(toListItem), total, page, pageSize, counts: countByStatus(sorted),
    facets: {
      provinces: [...new Set(rows.map((x) => x.provinceName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id")),
      regencies: [...new Set(rows.filter((x) => !p.province || x.provinceName === p.province).map((x) => x.regencyName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id")),
      companions: [...companions.values()].sort((a, b) => a.name.localeCompare(b.name, "id")),
    },
  };
}
