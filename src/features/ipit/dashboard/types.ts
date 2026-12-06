import type { AccountStatus } from "@/features/ipit/types";

/**
 * Tipe data Dashboard IPIT — kontrak bersama frontend & backend (backend/src/overview.ts, notifications.ts).
 */

/* ───────── Sesi & akses ───────── */

/** Status akun yang dikenali. Nilai lain dari backend diperlakukan sebagai TIDAK BOLEH akses. */
export type SessionAccountStatus = AccountStatus | "ditolak";

/** Peran untuk MENYEMBUNYIKAN aksi di UI saja. Otorisasi sebenarnya di server. Kosong/tak dikenal = pemuda pendamping (hak paling sedikit). */
export type SessionRole = "pemuda-pendamping" | "admin";

export type SessionUser = {
  /** ID akun dari server (untuk membandingkan kepemilikan, mis. pengaju banding). */
  id?: string;
  name: string;
  /** Email akun (dari server). */
  email?: string;
  /** Provinsi cakupan akun (dari server), bila ada. */
  province?: string | null;
  accountStatus: SessionAccountStatus;
  role: SessionRole;
  /** Peran IPIT dari backend (hanya untuk menampilkan menu; otorisasi tetap di server). */
  ipitRole?: "super_admin" | "provincial_admin" | "youth_companion" | "reviewer";
  /** true bila akun memakai kata sandi sementara (akun dari pendaftaran yang disetujui): server hanya melayani ganti sandi sampai diganti. */
  mustChangePassword?: boolean;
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
  kind?: string;
  title: string;
  description: string;
  /** Tautan internal dashboard (dari server), bila ada. */
  link?: string | null;
  date: string; // ISO
  read: boolean;
};

export type NotificationList = { items: NotificationPreview[]; total: number; page: number; pageSize: number; unread: number };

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
  | { kind: "ok"; data: T }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

/* ───────── Dasbor per peran (backend/src/dashboards.ts) ───────── */

export type CountMap = Record<string, number>;

/** Statistik satu wilayah (nasional atau satu provinsi), dihitung server. */
export type RegionStats = {
  farmers: number;
  farmersByVerification: CountMap;
  farmersWithoutCompanion: number;
  companions: { active: number; inactive: number };
  lands: number;
  landsByStatus: CountMap;
  landsWithoutPolygon: number;
  businessUnits: number;
  reports: number;
  reportsByReview: CountMap;
  reportsNeedingCorrection: number;
  reportsAwaitingReview: number;
  registrationsPending: number;
  rewards: CountMap;
};

export type ProvinceRow = {
  province: string;
  farmers: number;
  companionsActive: number;
  lands: number;
  reports: number;
  awaitingReview: number;
  needsCorrection: number;
  registrationsPending: number;
  provincialAdmins: number;
};

/** GET /ipit/dashboard/national — Super Admin. */
export type NationalDashboard = {
  scope: "national";
  generatedAt: string;
  totals: RegionStats;
  byProvince: ProvinceRow[];
  accounts: CountMap;
  provincesWithoutAdmin: string[];
};

export type CompanionRow = {
  id: string;
  name: string;
  province: string | null;
  status: "aktif" | "nonaktif";
  activeFarmers: number;
  reports: number;
  needsCorrection: number;
  lastActivityDate: string | null;
};

/** GET /ipit/dashboard/province — Admin Provinsi (provinsinya) / Super Admin (?province=). */
export type ProvinceDashboard = {
  scope: "province";
  province: string;
  generatedAt: string;
  stats: RegionStats;
  companions: CompanionRow[];
};

/** GET /ipit/dashboard/field — Pemuda Pendamping (penugasan aktif miliknya). */
export type FieldDashboard = {
  scope: "field";
  generatedAt: string;
  farmers: number;
  farmersByVerification: CountMap;
  lands: number;
  landsByStatus: CountMap;
  landsWithoutPolygon: number;
  businessUnits: number;
  commodities: number;
  reportsByStatus: CountMap;
  reportsByReview: CountMap;
  landsToSurvey: { id: string; name: string; farmerName: string; status: string }[];
  corrections: { id: string; title: string; farmerName: string; date: string }[];
  unreadNotifications: number;
};

/** Peta nasional: lahan terverifikasi (tanpa identitas petani). */
export type NationalLandMapItem = {
  id: string; landId: string | null; name: string; province: string | null; regency: string | null; areaM2: number | null; verifiedAt: string | null;
  centroid: [number, number]; geometry: { type: "Polygon"; coordinates: number[][][] };
};
export type NationalLandMap = { generatedAt: string; total: number; truncated: boolean; items: NationalLandMapItem[] };
