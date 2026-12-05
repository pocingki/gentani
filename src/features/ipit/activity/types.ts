import type { CompanionRef } from "@/features/ipit/farmers/types";

export type ReportStatus = "draft" | "submitted" | "needs-correction" | "corrected" | "archived";

export type ActivityAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  /** Lampiran selalu tersimpan di penyimpanan privat server (terenkripsi). */
  storage: "server";
  /** URL unduh/pratinjau dari server (bila ada). URL bertanda tangan berumur pendek. */
  url: string | null;
};

export type ActivityCoordinates = { lat: number; lng: number; accuracyM: number | null };

export type ActivityChange = { field: string; previous: string; next: string };
export type ActivityHistoryKind = "dibuat" | "diubah" | "dikirim" | "koreksi-diminta" | "dikoreksi" | "dokumentasi" | "diarsipkan";
export type ActivityHistoryEntry = {
  id: string;
  at: string;
  by: string;
  kind: ActivityHistoryKind;
  summary: string;
  reason: string | null;
  /** Versi record sesudah entri ini. */
  version: number;
  changes: ActivityChange[];
};

export type ActivityReport = {
  /** Status tinjauan reviewer dari server (pending | approved | rejected | needs-correction | escalated). Opsional: data lama/offline. */
  reviewStatus?: string;
  id: string;
  /** Nomor laporan diterbitkan server saat dikirim; null untuk draf. */
  reportNumber: string | null;
  farmerId: string;
  farmerName: string;
  farmerNationalId: string | null;
  companion: CompanionRef;
  type: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM atau ""
  endTime: string;
  title: string;
  description: string;
  provinceName: string;
  regencyName: string;
  landParcelId: string | null;
  landName: string | null;
  businessUnitId: string | null;
  businessUnitName: string | null;
  commodityId: string | null;
  commodityName: string | null;
  cycleId: string | null;
  cycleLabel: string | null;
  attachments: ActivityAttachment[];
  coordinates: ActivityCoordinates | null;
  outcome: string;
  followUp: string;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  submittedBy: string | null;
  version: number;
};

export type ActivityListItem = Pick<ActivityReport, "id" | "reportNumber" | "farmerId" | "farmerName" | "farmerNationalId" | "companion" | "type" | "date" | "title" | "provinceName" | "regencyName" | "status" | "updatedAt"> & { attachmentCount: number };

/** Input dari klien (tanpa farmerName/companion/status: diturunkan server dari sesi dan relasi). */
export type ActivityInput = {
  farmerId: string;
  type: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  description: string;
  provinceName: string;
  regencyName: string;
  landParcelId: string | null;
  businessUnitId: string | null;
  commodityId: string | null;
  cycleId: string | null;
  coordinates: ActivityCoordinates | null;
  outcome: string;
  followUp: string;
};

/** Nilai string formulir. */
export type ActivityFormValues = {
  farmerId: string; farmerName: string;
  type: string; date: string; startTime: string; endTime: string; title: string; description: string;
  provinceName: string; regencyName: string;
  landParcelId: string; businessUnitId: string; commodityId: string; cycleId: string;
  lat: string; lng: string; accuracyM: string;
  outcome: string; followUp: string;
};

export type ActivityCreateInput = ActivityInput & { submit: boolean };
export type ActivityUpdateInput = { changes: Partial<ActivityInput>; expectedVersion: number };
export type ActivityCorrectionInput = { changes: Partial<ActivityInput>; reason: string; expectedVersion: number };
export type ActivityReasonInput = { reason: string; expectedVersion: number };
export type ActivitySubmitInput = { expectedVersion: number };

export type ActivitySearchParams = {
  query: string;
  dateFrom: string;
  dateTo: string;
  type: string;
  status: ReportStatus | "";
  farmerId: string;
  companionId: string;
  province: string;
  regency: string;
  sortKey: "date" | "title" | "status" | "updatedAt";
  sortDir: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type ActivityCounts = { total: number; draft: number; submitted: number; needsCorrection: number; corrected: number; archived: number };

export type ActivitySearchResult = {
  items: ActivityListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Jumlah per status pada seluruh hasil filter (bukan hanya halaman ini). */
  counts: ActivityCounts;
  facets: { provinces: string[]; regencies: string[]; companions: CompanionRef[] };
};

export type ActivitySummary = {
  counts: ActivityCounts;
  byType: { type: string; count: number }[];
  recent: ActivityListItem[];
  perFarmer: { farmerId: string; farmerName: string; count: number }[];
  /** Hanya laporan yang terhubung ke unit usaha; bisa kosong. */
  perUnit: { businessUnitId: string; unitName: string; count: number }[];
  from: string | null;
  to: string | null;
};

export type ActivityErrorCode =
  | "VERSION_CONFLICT" | "FARMER_INVALID" | "COMPANION_NOT_AUTHORIZED" | "LAND_INVALID" | "UNIT_INVALID" | "COMMODITY_INVALID" | "CYCLE_INVALID"
  | "INVALID_TRANSITION" | "ATTACHMENT_INVALID" | "ATTACHMENT_LOCKED" | "NOT_FOUND" | "OTHER";

export type ActivityMutationResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "invalid"; message: string; fieldErrors?: Record<string, string> }
  | { kind: "rejected"; code: ActivityErrorCode; message: string; serverVersion?: number }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };
