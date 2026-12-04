import type { BusinessCommodity, BusinessUnit, CycleStatus, ProductionCycle, OperationalStatus } from "./types";

/**
 * Aturan domain murni. Hanya untuk UX; BACKEND yang menegakkan semuanya (transisi, kepemilikan, akses).
 * Siklus produksi adalah riwayat: tidak ada penghapusan, hanya perubahan status (termasuk "dibatalkan").
 */
const TRANSITIONS: Record<CycleStatus, CycleStatus[]> = {
  perencanaan: ["berjalan", "dibatalkan"],
  berjalan: ["selesai", "gagal", "dibatalkan"],
  selesai: [], gagal: [], dibatalkan: [],
};
export const nextCycleStatuses = (s: CycleStatus): CycleStatus[] => TRANSITIONS[s];
export const canTransition = (from: CycleStatus, to: CycleStatus) => TRANSITIONS[from].includes(to);
export const needsActualEnd = (s: CycleStatus) => s === "selesai" || s === "gagal";
export const isTerminalCycle = (s: CycleStatus) => TRANSITIONS[s].length === 0;

/** Unit tidak aktif tidak menerima siklus baru (aktifkan kembali dahulu). */
export const canAddCycle = (u: Pick<BusinessUnit, "operationalStatus" | "commodities">) => u.operationalStatus !== "tidak-aktif" && u.commodities.length > 0;
export const cycleAddBlockReason = (u: Pick<BusinessUnit, "operationalStatus" | "commodities">): string | null =>
  u.operationalStatus === "tidak-aktif" ? "Unit tidak aktif. Ubah status operasional sebelum menambah siklus." : u.commodities.length === 0 ? "Tambahkan komoditas terlebih dahulu." : null;

export const cyclesOf = (u: Pick<BusinessUnit, "cycles">, commodityId: string): ProductionCycle[] => u.cycles.filter((c) => c.commodityId === commodityId);
/** Komoditas dengan siklus tidak dapat dihapus karena siklus adalah riwayat. */
export const canDeleteCommodity = (u: Pick<BusinessUnit, "cycles">, c: Pick<BusinessCommodity, "id">) => cyclesOf(u, c.id).length === 0;

/** Perubahan penting yang perlu konfirmasi eksplisit sebelum disimpan. */
export function isImportantChange(prev: { operationalStatus: OperationalStatus; sector: string }, next: { operationalStatus?: OperationalStatus; sector?: string; [k: string]: unknown }) {
  return (next.operationalStatus !== undefined && next.operationalStatus !== prev.operationalStatus) || (next.sector !== undefined && next.sector !== prev.sector);
}

/** Komoditas utama = komoditas pertama yang terdaftar (urutan input). Tidak ada klaim produksi terbesar. */
export const mainCommodityName = (u: Pick<BusinessUnit, "commodities">): string | null => u.commodities[0]?.name ?? null;
