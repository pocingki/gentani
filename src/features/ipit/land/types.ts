import type { FieldErrors } from "../types";

/**
 * Tipe domain lahan (Phase 03C).
 *
 * FORMAT GEOMETRI (antarmuka frontend↔backend): GeoJSON RFC 7946, `Polygon`, koordinat [bujur, lintang]
 * dalam WGS84 (EPSG:4326), derajat desimal. Satu cincin luar, titik awal = titik akhir, urutan berlawanan jarum jam
 * (frontend menormalkan). Presisi koordinat dipertahankan penuh (tidak dibulatkan). Luas dihitung geodesik di frontend
 * HANYA untuk pratinjau; backend wajib menghitung ulang (PostGIS geography) dan menjadi sumber kebenaran.
 */
export type Position = [number, number]; // [lng, lat]
export type PolygonGeometry = { type: "Polygon"; coordinates: Position[][] };
export const CRS = "EPSG:4326" as const;

export type LandUsage = "sawah" | "ladang" | "kebun" | "hortikultura" | "padang-ternak" | "kolam-tambak" | "pekarangan" | "lainnya";
export type Tenure = "milik-sendiri" | "milik-keluarga" | "sewa" | "bagi-hasil" | "milik-pihak-lain-dikelola" | "lainnya";

/** Siklus pengukuran lahan (8 status sesuai spesifikasi). */
export type LandStatus =
  | "belum-diukur" | "berlangsung" | "draft" | "menunggu-verifikasi" | "perlu-perbaikan" | "terverifikasi" | "ditolak" | "tidak-aktif";
/** Verifikasi adalah proses TERPISAH dan berwenang; poligon valid ≠ terverifikasi. */
export type LandVerification = "belum-diajukan" | "menunggu" | "terverifikasi" | "perlu-perbaikan" | "ditolak";

export type PhotoCategory = "batas-1" | "batas-2" | "batas-3" | "pendukung";
export type UploadStatus = "lokal" | "mengunggah" | "terunggah" | "gagal";

export type PhotoRecord = {
  id: string;
  category: PhotoCategory;
  description: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Waktu & lokasi di bawah adalah KLAIM sisi klien; bukan bukti keaslian foto. */
  capturedAt: string;
  location: { lat: number; lng: number; accuracyM: number | null } | null;
  uploadStatus: UploadStatus;
};

export type LandLocation = {
  provinceName: string;
  regencyName: string;
  districtName: string;
  villageName: string;
  detail: string;
};

export type SurveySummary = {
  surveyedAt: string | null;
  surveyor: { id: string; name: string } | null;
  method: "gps-keliling" | null;
  vertexCount: number;
  lowAccuracyVertexCount: number;
  meanAccuracyM: number | null;
  maxAccuracyM: number | null;
  photoCount: number;
};

export type PendingRevision = {
  revision: number;
  geometry: PolygonGeometry;
  areaM2: number;
  centroid: Position;
  submittedAt: string;
};

export type LandParcel = {
  id: string;
  /** ID Lahan unik: diterbitkan server. null = belum diterbitkan (tidak dibuat frontend). */
  landId: string | null;
  farmerId: string;
  farmerName: string;
  name: string;
  location: LandLocation;
  /** Geometri yang berlaku saat ini (terverifikasi bila status terverifikasi). */
  geometry: PolygonGeometry | null;
  crs: typeof CRS;
  centroid: Position | null;
  areaM2: number | null;
  /** Revisi geometri yang berlaku; dipakai untuk mendeteksi konflik sinkronisasi. */
  geometryRevision: number;
  /** Survei ulang atas lahan yang sudah punya geometri terverifikasi menunggu di sini, TIDAK menimpa poligon berlaku. */
  pendingRevision: PendingRevision | null;
  usages: LandUsage[];
  mainUsage: LandUsage | null;
  commodity: string;
  tenure: Tenure;
  tenureNote: string;
  /** Sertifikat/hak formal TIDAK wajib; null = belum dicatat. */
  hasFormalTitle: boolean | null;
  accessConditions: string;
  notes: string;
  status: LandStatus;
  verification: { status: LandVerification; reviewedBy: string | null; reviewedAt: string | null; note: string };
  survey: SurveySummary;
  photos: PhotoRecord[];
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  version: number;
};

export type LandListItem = {
  id: string;
  landId: string | null;
  name: string;
  farmerId: string;
  farmerName: string;
  provinceName: string;
  regencyName: string;
  villageName: string;
  areaM2: number | null;
  mainUsage: LandUsage | null;
  status: LandStatus;
  verification: LandVerification;
  hasGeometry: boolean;
  updatedAt: string;
};

export type LandSortKey = "name" | "landId" | "areaM2" | "updatedAt";
export type LandSearchParams = {
  query: string;
  province: string;
  status: LandStatus | "";
  usage: LandUsage | "";
  verification: LandVerification | "";
  /** Dipakai tab "Data lahan" pada detail petani. ID internal, bukan NIK. */
  farmerId?: string;
  sortKey: LandSortKey;
  sortDir: "asc" | "desc";
  page: number;
  pageSize: number;
};
export type LandSearchResult = { items: LandListItem[]; total: number; page: number; pageSize: number; facets: { provinces: string[] } };

export type LandCreateInput = {
  farmerId: string;
  name: string;
  location: LandLocation;
  usages: LandUsage[];
  mainUsage: LandUsage | null;
  commodity: string;
  tenure: Tenure;
  tenureNote: string;
  hasFormalTitle: boolean | null;
  accessConditions: string;
  notes: string;
};
/** Perubahan informasi non-geometri. Geometri HANYA berubah lewat survei (submit) agar riwayat revisi terjaga. */
export type LandUpdateInput = { changes: Partial<Omit<LandCreateInput, "farmerId">> & { status?: "tidak-aktif" | "belum-diukur" }; reason: string; expectedVersion: number };

/* ── Survei ── */
export type SurveyVertex = {
  lng: number;
  lat: number;
  accuracyM: number | null;
  recordedAt: string;
  /** true bila akurasi > ambang atau tidak diketahui; tidak pernah dianggap terverifikasi. */
  lowAccuracy: boolean;
};

export type SurveySubmitInput = {
  /** ID draft klien; dasar kunci idempotensi. */
  draftId: string;
  /** Revisi geometri server saat draft dimulai; server menolak (409) bila sudah berubah. */
  baseRevision: number;
  geometry: PolygonGeometry;
  vertices: SurveyVertex[];
  areaM2: number;
  centroid: Position;
  surveyedAt: string;
  method: "gps-keliling";
  lowAccuracyAcknowledged: boolean;
  /** Wajib bila lahan sudah punya geometri (survei ulang). */
  reason: string;
  photos: Omit<PhotoRecord, "uploadStatus">[];
};
export type SurveyDraftServer = { draftId: string; baseRevision: number; vertices: SurveyVertex[]; closed: boolean; updatedAt: string };

export type GeometryIssueCode =
  | "UNSUPPORTED_GEOMETRY" | "INVALID_COORDINATE" | "TOO_FEW_VERTICES" | "NOT_CLOSED" | "DUPLICATE_VERTICES" | "SELF_INTERSECTION" | "ZERO_AREA";
export type GeometryIssue = { code: GeometryIssueCode; message: string };
export type GeometryCheck =
  | { valid: true; geometry: PolygonGeometry; areaM2: number; areaHa: number; centroid: Position; vertexCount: number }
  | { valid: false; issues: GeometryIssue[] };

export type OverlapKind = "duplicate" | "overlap" | "minor-deviation" | "shared-boundary";
export type OverlapItem = {
  kind: OverlapKind;
  overlapAreaM2: number;
  /** Rasio irisan terhadap lahan yang lebih kecil. */
  ratio: number;
  /** null bila pengguna tidak berwenang melihat lahan tersebut (referensi disembunyikan). */
  parcel: { id: string; landId: string | null; name: string } | null;
};
export type OverlapResult = { items: OverlapItem[] };

export type GeometryRevision = {
  id: string;
  revision: number;
  previousGeometry: PolygonGeometry | null;
  newGeometry: PolygonGeometry;
  previousAreaM2: number | null;
  newAreaM2: number;
  changedBy: string;
  changedAt: string;
  reason: string;
  source: "survei-gps" | "koreksi-verifikator" | "impor";
  /** Status verifikasi revisi ini. */
  verification: LandVerification;
};

export type LandErrorCode =
  | "GEOMETRY_CONFLICT" | "VERSION_CONFLICT" | "OVERLAP_BLOCKED" | "INVALID_GEOMETRY" | "REASON_REQUIRED" | "NOT_AVAILABLE_IN_DEMO" | "OTHER";

export type LandMutationResult<T> =
  | { kind: "ok"; data: T; demo: boolean; persisted: boolean }
  | { kind: "invalid"; message: string; fieldErrors?: Record<string, string> }
  | { kind: "rejected"; code: LandErrorCode; message: string; serverRevision?: number }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

export type ReviewDecision = { decision: "approve" | "return" | "reject"; note: string };

export type LandFormValues = {
  farmerId: string;
  farmerName: string;
  name: string;
  provinceName: string; regencyName: string; districtName: string; villageName: string; detail: string;
  usages: LandUsage[];
  mainUsage: LandUsage | "";
  commodity: string;
  tenure: Tenure | "";
  tenureNote: string;
  hasFormalTitle: "ya" | "tidak" | "";
  accessConditions: string;
  notes: string;
};
export type { FieldErrors };
