import { getActivityType, type ActivityTypeConfig } from "@/config/activity";
import type { ActivityInput, ReportStatus } from "./types";

/**
 * Aturan status laporan (satu-satunya tempat). Komponen dan service memakai fungsi ini.
 *
 *   draft            → submitted               (kirim)
 *   submitted        → needs-correction        (tandai perlu koreksi, alasan wajib)
 *   corrected        → needs-correction        (idem)
 *   submitted|needs-correction|corrected → corrected  (koreksi isi, alasan wajib, riwayat)
 *   submitted|corrected|needs-correction → archived   (arsipkan, alasan wajib)
 *   archived         → (final)
 */
export type EditMode = "draft" | "correction" | null;
export const editModeOf = (s: ReportStatus): EditMode => (s === "draft" ? "draft" : s === "archived" ? null : "correction");
export const isFinal = (s: ReportStatus) => s === "archived";
export const canSubmit = (s: ReportStatus) => s === "draft";
export const canMarkNeedsCorrection = (s: ReportStatus) => s === "submitted" || s === "corrected";
export const canArchive = (s: ReportStatus) => s === "submitted" || s === "corrected" || s === "needs-correction";
/** Dokumentasi dapat dihapus HANYA pada draf. Pada laporan terkirim, dokumentasi hanya dapat ditambah lewat koreksi (bukti tidak hilang). */
export const canRemoveAttachment = (s: ReportStatus) => s === "draft";
export const canAddAttachment = (s: ReportStatus) => s !== "archived";

export const TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  draft: ["submitted"],
  submitted: ["needs-correction", "corrected", "archived"],
  "needs-correction": ["corrected", "archived"],
  corrected: ["needs-correction", "corrected", "archived"],
  archived: [],
};
export const canTransition = (from: ReportStatus, to: ReportStatus) => TRANSITIONS[from].includes(to);

export type Relations = "land" | "unit" | "commodity" | "cycle";
/** Bagian relasi yang ditampilkan untuk tipe ini (disembunyikan bila "none"). */
export const relationNeed = (cfg: ActivityTypeConfig | null, r: Relations) => (cfg ? cfg[r] : "optional");
export const visibleRelations = (typeValue: string): Relations[] => {
  const c = getActivityType(typeValue);
  return (["land", "unit", "commodity", "cycle"] as Relations[]).filter((r) => relationNeed(c, r) !== "none");
};

/** Field penting: perubahan pada tipe atau relasi memerlukan konfirmasi eksplisit. */
export const IMPORTANT_FIELDS: (keyof ActivityInput)[] = ["farmerId", "type", "date", "landParcelId", "businessUnitId", "commodityId", "cycleId"];
export const isImportantChange = (changes: Partial<ActivityInput>) => IMPORTANT_FIELDS.some((f) => f in changes);

/** Membersihkan relasi yang disembunyikan oleh tipe, dan menurunkan komoditas/siklus bila unit dikosongkan. */
export function normalizeRelations<T extends Pick<ActivityInput, "type" | "landParcelId" | "businessUnitId" | "commodityId" | "cycleId">>(v: T): T {
  const vis = new Set(visibleRelations(v.type));
  const out = { ...v };
  if (!vis.has("land")) out.landParcelId = null;
  if (!vis.has("unit") || !out.businessUnitId) { if (!vis.has("unit")) out.businessUnitId = null; }
  if (!vis.has("commodity") || !out.businessUnitId) out.commodityId = null;
  if (!vis.has("cycle") || !out.commodityId) out.cycleId = null;
  return out;
}
