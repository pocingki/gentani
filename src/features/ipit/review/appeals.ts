import type { Appeal, AppealKind, AppealStatus } from "./types";

/**
 * Alur banding (aturan ditegakkan server — backend/src/governance.ts):
 *   Pendamping (atau Admin atas namanya) mengajukan banding atas: laporan yang DITOLAK, reward yang DITOLAK, atau nominal reward yang sudah DISAHKAN.
 *   Peninjau independen (Reviewer/Admin Provinsi/Super Admin yang tidak ikut keputusan awal) klik "Mulai tangani".
 *   Admin Provinsi/Super Admin independen memutuskan: Tolak banding (keputusan awal tetap) atau Kabulkan
 *     (laporan/reward kembali ke antrean untuk diputus ulang; banding nominal → entri penyesuaian baru di ledger).
 *   Pengaju dapat menarik banding selama belum diputus.
 */
export const APPEAL_KIND_LABEL: Record<AppealKind, string> = {
  "report-decision": "Keputusan laporan (ditolak)",
  "reward-decision": "Keputusan reward (ditolak)",
  "reward-amount": "Nominal reward",
};
export const APPEAL_STATUS_LABEL: Record<AppealStatus, string> = {
  open: "Menunggu ditangani", "in-review": "Sedang ditinjau", upheld: "Ditolak (keputusan awal tetap)", overturned: "Dikabulkan", withdrawn: "Ditarik",
};
type Role = string | undefined;
export const canFileAppeal = (role: Role) => role === "youth_companion" || role === "provincial_admin" || role === "super_admin";
export const canStartAppeal = (role: Role, a: Appeal, myId: string | undefined) => a.status === "open" && ["reviewer", "provincial_admin", "super_admin"].includes(role ?? "") && a.filedBy !== myId;
export const canResolveAppeal = (role: Role, a: Appeal, myId: string | undefined) => a.status === "in-review" && (role === "provincial_admin" || role === "super_admin") && a.filedBy !== myId;
export const canWithdrawAppeal = (a: Appeal, myId: string | undefined) => (a.status === "open" || a.status === "in-review") && !!myId && a.filedBy === myId;
/** Jenis banding yang dapat diajukan dari sebuah entri ledger reward. */
export function appealKindForLedger(approvalStatus: string, entryType: string): AppealKind | null {
  if (entryType !== "reward") return null;
  return approvalStatus === "rejected" ? "reward-decision" : approvalStatus === "approved" ? "reward-amount" : null;
}
