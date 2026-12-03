import type { AccountStatus } from "@/features/ipit/types";

/**
 * Tipe data Dashboard IPIT (Phase 03A).
 * Tipe ini adalah KONTRAK frontend; backend belum ada. Lihat komentar kontrak di
 * `src/services/ipit/dashboard/*.service.ts`.
 */

/* ───────── Sesi & akses ───────── */

/** Status akun yang dikenali. Nilai lain dari backend diperlakukan sebagai TIDAK BOLEH akses. */
export type SessionAccountStatus = AccountStatus | "ditolak";

/** Peran untuk MENYEMBUNYIKAN aksi di UI saja. Otorisasi sebenarnya di server. Kosong/tak dikenal = pemuda pendamping (hak paling sedikit). */
export type SessionRole = "pemuda-pendamping" | "admin";

export type SessionUser = {
  name: string;
  accountStatus: SessionAccountStatus;
  role: SessionRole;
  /** true bila identitas ini berasal dari mode demo, bukan sesi server. */
  demo: boolean;
};

export type SessionResult =
  | { kind: "ok"; user: SessionUser }
  | { kind: "unauthenticated" }
  | { kind: "forbidden"; message?: string }
  | { kind: "error"; message: string };

/* ───────── Data overview ───────── */

export type CompanionStatus = "aktif" | "menunggu" | "nonaktif";
export type VerificationStatus = "terverifikasi" | "menunggu" | "perlu-perbaikan";

export type DashboardSummary = {
  activeFarmers: number;
  businessUnits: number;
  landPlots: number;
  /** Luas total dalam hektar; null = belum terdata. */
  landAreaHa: number | null;
  activityReports: number;
  incentive: {
    pendingCount: number;
    /** Nominal dalam rupiah; null = belum tersedia. Tidak ada nominal bawaan. */
    amountIdr: number | null;
  };
};

export type FarmerPreview = {
  id: string;
  name: string;
  farmerCode: string;
  mainCommodity: string;
  location: string;
  companionStatus: CompanionStatus;
  latestActivity: string | null;
};

export type ActivityPreview = {
  id: string;
  title: string;
  farmerName: string;
  date: string; // ISO
  category: string;
  verification: VerificationStatus;
};

export type NotificationPreview = {
  id: string;
  title: string;
  description: string;
  date: string; // ISO
  read: boolean;
};

export type LandMapPreview = {
  /** true bila layanan peta dikonfigurasi di backend. */
  configured: boolean;
  /** Jumlah lahan yang sudah memiliki koordinat. Koordinat itu sendiri tidak dimuat di overview. */
  mappedPlots: number;
};

export type DashboardOverview = {
  summary: DashboardSummary;
  recentFarmers: FarmerPreview[];
  recentActivities: ActivityPreview[];
  notifications: NotificationPreview[];
  landMap: LandMapPreview;
};

/* ───────── Hasil layanan ───────── */

export type ServiceResult<T> =
  | { kind: "ok"; data: T; demo: boolean }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };
