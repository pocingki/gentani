import type { LandParcel, LandStatus, LandVerification, ReviewDecision } from "./types";

/**
 * Aturan transisi status (murni). Hanya untuk UX dan demo; BACKEND yang menegakkan transisi dan otorisasi.
 * Prinsip: geometri valid TIDAK otomatis terverifikasi; verifikasi proses terpisah; poligon terverifikasi tidak ditimpa diam-diam.
 */
type Lite = Pick<LandParcel, "status" | "geometry">;

export const hasVerifiedGeometry = (p: Lite) => p.geometry !== null && p.status === "terverifikasi";
export const canStartSurvey = (p: Pick<Lite, "status"> & Partial<Pick<Lite, "geometry">>) => !(["menunggu-verifikasi", "tidak-aktif", "ditolak"] as LandStatus[]).includes(p.status);
export const canResubmitVerification = (p: Lite) => p.status === "perlu-perbaikan" && p.geometry !== null;
export const needsReasonForSurvey = (p: Lite) => p.geometry !== null;

export function statusAfterDraft(p: Lite): LandStatus {
  return hasVerifiedGeometry(p) ? "terverifikasi" : "draft";
}
export function statusAfterStart(p: Lite): LandStatus {
  return hasVerifiedGeometry(p) || p.status === "draft" ? p.status : "berlangsung";
}
export function afterSubmit(p: Lite): { status: LandStatus; verification: LandVerification; pending: boolean } {
  // Survei ulang atas poligon terverifikasi → revisi tertunda; status berlaku tetap terverifikasi
  if (hasVerifiedGeometry(p)) return { status: "terverifikasi", verification: "terverifikasi", pending: true };
  return { status: "menunggu-verifikasi", verification: "menunggu", pending: false };
}
export function afterReview(d: ReviewDecision["decision"]): { status: LandStatus; verification: LandVerification } {
  if (d === "approve") return { status: "terverifikasi", verification: "terverifikasi" };
  if (d === "return") return { status: "perlu-perbaikan", verification: "perlu-perbaikan" };
  return { status: "ditolak", verification: "ditolak" };
}
export const canReview = (p: LandParcel) => p.verification.status === "menunggu" || p.pendingRevision !== null;
