import { landUsageOptions, tenureOptions } from "@/config/land";
import type { LandStatus, LandUsage, LandVerification, Tenure } from "./types";

export const STATUS_LABEL: Record<LandStatus, string> = {
  "belum-diukur": "Belum Diukur", berlangsung: "Pengukuran Berlangsung", draft: "Draft", "menunggu-verifikasi": "Menunggu Verifikasi",
  "perlu-perbaikan": "Perlu Perbaikan", terverifikasi: "Terverifikasi", ditolak: "Ditolak", "tidak-aktif": "Tidak Aktif",
};
export const STATUS_HELP: Record<LandStatus, string> = {
  "belum-diukur": "Lahan sudah tercatat tetapi batasnya belum diukur dengan GPS. Pendampingan petani tetap dapat berjalan.",
  berlangsung: "Pengukuran lapangan sudah dimulai dan belum dikirim.",
  draft: "Ada draf pengukuran yang disimpan dan belum dikirim untuk verifikasi.",
  "menunggu-verifikasi": "Hasil pengukuran sudah dikirim dan menunggu pemeriksaan oleh pihak berwenang.",
  "perlu-perbaikan": "Pemeriksa meminta perbaikan. Lihat catatan verifikasi, lalu ukur ulang atau lengkapi data.",
  terverifikasi: "Batas dan data lahan sudah disetujui oleh pemeriksa berwenang.",
  ditolak: "Hasil pengukuran ditolak oleh pemeriksa. Lihat catatan verifikasi.",
  "tidak-aktif": "Lahan tidak lagi digunakan atau dikelola petani; riwayat tetap tersimpan.",
};
export const VERIFICATION_LABEL: Record<LandVerification, string> = {
  "belum-diajukan": "Belum diajukan", menunggu: "Menunggu", terverifikasi: "Terverifikasi", "perlu-perbaikan": "Perlu perbaikan", ditolak: "Ditolak",
};
export const USAGE_LABEL = Object.fromEntries(landUsageOptions) as Record<LandUsage, string>;
export const TENURE_LABEL = Object.fromEntries(tenureOptions.map(([v, l]) => [v, l])) as Record<Tenure, string>;
export const SORT_LABEL = { updatedAt: "Terakhir diperbarui", name: "Nama lahan", landId: "ID Lahan", areaM2: "Luas" } as const;
export const SURVEY_STATUS_FILTER = Object.keys(STATUS_LABEL) as LandStatus[];

export const formatArea = (m2: number | null) =>
  m2 === null ? "Belum diukur" : m2 >= 10_000 ? `${(m2 / 10_000).toLocaleString("id-ID", { maximumFractionDigits: 4 })} ha` : `${Math.round(m2).toLocaleString("id-ID")} m²`;
export const formatAreaBoth = (m2: number) =>
  `${Math.round(m2).toLocaleString("id-ID")} m² (${(m2 / 10_000).toLocaleString("id-ID", { maximumFractionDigits: 4 })} ha)`;
