import type { FarmerVerificationDecision, RegistrationStatus } from "./types";

/**
 * Alur verifikasi pendaftaran petani (satu sumber untuk UI dan uji):
 *   Pemuda Pendamping / admin mendaftarkan petani → status "Diajukan"
 *   → Super Admin, Admin Provinsi (provinsinya), atau Reviewer (wilayahnya) memutuskan: Setujui / Tolak (alasan wajib, tercatat di audit).
 *   Keputusan dapat dibatalkan (kembali "Diajukan"). Perubahan identitas oleh pendamping juga mengembalikan petani ke "Diajukan".
 * Penegakan sesungguhnya di server (izin farmer:verify + cakupan wilayah).
 */
export const FARMER_VERIFIER_ROLES = ["super_admin", "provincial_admin", "reviewer"] as const;
export const FARMER_ASSIGNER_ROLES = ["super_admin", "provincial_admin"] as const;
export const canVerifyFarmer = (ipitRole: string | undefined) => (FARMER_VERIFIER_ROLES as readonly string[]).includes(ipitRole ?? "");
export const canAssignCompanion = (ipitRole: string | undefined) => (FARMER_ASSIGNER_ROLES as readonly string[]).includes(ipitRole ?? "");

export type VerificationAction = { status: FarmerVerificationDecision; label: string; tone: "primary" | "danger" | "neutral" };
export function verificationActions(current: RegistrationStatus): VerificationAction[] {
  const approve: VerificationAction = { status: "terverifikasi", label: "Setujui pendaftaran", tone: "primary" };
  const reject: VerificationAction = { status: "ditolak", label: "Tolak", tone: "danger" };
  const reopen: VerificationAction = { status: "belum-diverifikasi", label: current === "disetujui" ? "Batalkan persetujuan" : "Kembalikan ke antrean", tone: "neutral" };
  if (current === "disetujui") return [reopen, reject];
  if (current === "ditolak") return [approve, reopen];
  return [approve, reject];
}

/** Penjelasan status untuk semua peran — supaya jelas siapa yang harus bertindak berikutnya. */
export function verificationExplainer(current: RegistrationStatus): string {
  if (current === "disetujui") return "Pendaftaran petani ini sudah disetujui.";
  if (current === "ditolak") return "Pendaftaran ditolak. Lihat alasannya di tab Riwayat audit. Pendamping dapat memperbaiki data; perubahan identitas mengembalikan petani ke antrean verifikasi.";
  return "Menunggu verifikasi oleh Admin Provinsi, Super Admin, atau Reviewer di wilayah petani ini.";
}
