import type { AssignmentFilter, BusinessSector, ConsentMethod, DataVerificationStatus, FarmerSortKey, RegistrationSource, RegistrationStatus } from "./types";

export const SECTOR_LABEL: Record<BusinessSector, string> = {
  pertanian: "Pertanian",
  peternakan: "Peternakan",
  perikanan: "Perikanan",
  pengolahan: "Pengolahan hasil",
};

export const REGISTRATION_STATUS_LABEL: Record<RegistrationStatus, string> = {
  diajukan: "Diajukan",
  "dalam-verifikasi": "Dalam verifikasi",
  "perlu-perbaikan": "Perlu perbaikan",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
};
export type RegTone = "neutral" | "pending" | "action" | "success" | "danger";
export const REGISTRATION_STATUS_TONE: Record<RegistrationStatus, RegTone> = {
  diajukan: "neutral",
  "dalam-verifikasi": "pending",
  "perlu-perbaikan": "action",
  disetujui: "success",
  ditolak: "danger",
};

export const VERIFICATION_LABEL: Record<DataVerificationStatus, string> = {
  "belum-diverifikasi": "Belum diverifikasi",
  terverifikasi: "Terverifikasi",
  "perlu-perbaikan": "Perlu perbaikan",
};
export const SOURCE_LABEL: Record<RegistrationSource, string> = { "pemuda-pendamping": "Pemuda pendamping", admin: "Admin" };
export const METHOD_LABEL: Record<ConsentMethod, string> = {
  tertulis: "Tertulis", "lisan-direkam": "Lisan dengan rekaman", digital: "Digital", lainnya: "Cara lain",
};
export const GENDER_LABEL = { L: "Laki-laki", P: "Perempuan" } as const;
export const ASSIGNMENT_FILTER_LABEL: Record<AssignmentFilter, string> = {
  semua: "Semua", ditugaskan: "Sudah ada pendamping", "belum-ditugaskan": "Belum ada pendamping",
};
export const SORT_LABEL: Record<FarmerSortKey, string> = {
  name: "Nama", updatedAt: "Terakhir diperbarui", completeness: "Kelengkapan data", registeredAt: "Tanggal pendaftaran",
};
