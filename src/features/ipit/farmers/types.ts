import type { AddressValues, Gender } from "@/features/ipit/types";

/**
 * Model domain petani (Phase 03B). Ini KONTRAK frontend; backend belum ada.
 *
 * Catatan desain:
 * - Alamat adalah DOMISILI petani, bukan cakupan permanen data. Petani dapat memiliki/mengelola
 *   lahan dan unit usaha di banyak provinsi (disimpan terpisah pada modul lahan/unit usaha, fase berikutnya).
 * - `nationalFarmerId` null sampai disetujui; TIDAK boleh diturunkan dari NIK dan tidak dibuat oleh frontend.
 * - NIK lengkap tidak pernah ada di model baca; hanya `nikMasked` dari server.
 */

export type BusinessSector = "pertanian" | "peternakan" | "perikanan" | "pengolahan";

/** Nilai status adalah usulan kontrak; konfirmasikan dengan alur persetujuan resmi GENTANI. */
export type RegistrationStatus = "diajukan" | "dalam-verifikasi" | "perlu-perbaikan" | "disetujui" | "ditolak";
export type DataVerificationStatus = "belum-diverifikasi" | "terverifikasi" | "perlu-perbaikan";
export type RegistrationSource = "pemuda-pendamping" | "admin";
export type ConsentMethod = "tertulis" | "lisan-direkam" | "digital" | "lainnya";

export type ConsentRecord = {
  informed: boolean; // petani sudah diberi tahu tujuan pengumpulan data
  given: boolean; // petani menyatakan persetujuan
  consentDate: string; // yyyy-mm-dd
  method: ConsentMethod;
  methodNote: string | null;
  textVersion: string;
  /** Bukti hanya berupa metadata; URL dokumen privat tidak pernah dikirim ke UI. */
  evidence: { fileName: string; uploadedAt: string } | null;
  recordedBy: string;
  recordedAt: string;
  /** Status terkini dari server: berlaku, dicabut, atau ditolak. Opsional untuk data lama. */
  status?: "granted" | "withdrawn" | "refused";
};

export type CompanionRef = { id: string; name: string };

export type Farmer = {
  id: string; // ID record internal
  nationalFarmerId: string | null;
  fullName: string;
  nikMasked: string;
  birthDate: string;
  gender: Gender;
  phone: string;
  email: string | null;
  occupation: string | null;
  address: AddressValues;
  sectors: BusinessSector[];
  mainSector: BusinessSector | null;
  registeredAt: string;
  registrationSource: RegistrationSource;
  registrationStatus: RegistrationStatus;
  verificationStatus: DataVerificationStatus;
  activeCompanion: CompanionRef | null;
  consent: ConsentRecord | null;
  createdAt: string;
  updatedAt: string;
  /** Untuk kontrol konkurensi optimistik pada pembaruan. */
  version: number;
};

export type FarmerListItem = {
  id: string;
  nationalFarmerId: string | null;
  fullName: string;
  nikMasked: string;
  phone: string;
  mainSector: BusinessSector | null;
  sectors: BusinessSector[];
  domicileProvince: string;
  domicileRegency: string;
  activeCompanion: CompanionRef | null;
  registeredAt: string;
  registrationStatus: RegistrationStatus;
  /** 0–100, dihitung server. */
  completeness: number;
  updatedAt: string;
};

/* ───── Daftar: parameter & hasil ───── */
export type AssignmentFilter = "semua" | "ditugaskan" | "belum-ditugaskan";
export type FarmerSortKey = "name" | "updatedAt" | "completeness" | "registeredAt";

export type FarmerSearchParams = {
  /** Nama, NIK, atau ID Petani. Dikirim lewat BODY (POST), tidak pernah di URL. */
  query: string;
  province: string; // "" = semua
  registrationStatus: RegistrationStatus | "";
  sector: BusinessSector | "";
  assignment: AssignmentFilter;
  sortKey: FarmerSortKey;
  sortDir: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type FarmerSearchResult = {
  items: FarmerListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Nilai provinsi domisili yang ada pada data (tidak ada daftar provinsi yang ditanam di kode). */
  facets: { provinces: string[] };
};

/* ───── Pendaftaran / pembaruan ───── */
export type FarmerCreateInput = {
  fullName: string;
  nik: string; // hanya dikirim sekali ke server; tidak disimpan di klien
  birthDate: string;
  gender: Gender;
  phone: string;
  email: string | null;
  occupation: string | null;
  address: AddressValues;
  sectors: BusinessSector[];
  mainSector: BusinessSector;
  consent: Omit<ConsentRecord, "evidence" | "recordedBy" | "recordedAt">;
  /** Hanya admin: peninjauan duplikat terkontrol. Server memutuskan; klien hanya meneruskan. */
  duplicateReview?: { acknowledged: true; reason: string };
};

export type FarmerUpdateInput = {
  changes: Partial<{
    fullName: string;
    birthDate: string;
    gender: Gender;
    phone: string;
    email: string | null;
    occupation: string | null;
    address: AddressValues;
    sectors: BusinessSector[];
    mainSector: BusinessSector;
  }>;
  reason: string;
  expectedVersion: number;
};

/* ───── Duplikat: sengaja TANPA data pribadi petani lain ───── */
export type DuplicateCheckInput = { nik: string; fullName: string; birthDate: string };
export type DuplicateCheckResult =
  | { status: "none" }
  | { status: "possible"; count: number }
  | { status: "exact"; existingActive: boolean; canRequestReview: boolean };

/* ───── Penugasan & kapasitas ───── */
export type AssignmentRecord = {
  id: string;
  companion: CompanionRef;
  startedAt: string;
  endedAt: string | null;
  status: "aktif" | "berakhir";
  assignedBy: string; // aktor
  reason: string;
  endedReason: string | null;
};

export type CompanionCapacity = {
  companionId: string;
  activeFarmers: number;
  maxActiveFarmers: number;
  pendingIncreaseRequest: boolean;
};

export type CapacityRequestInput = { requestedMax: number; reason: string };
export type ReassignInput = { toCompanionId: string; reason: string };
/** Nilai yang diterima POST /ipit/farmers/{id}/verification. terverifikasi → "Disetujui", ditolak → "Ditolak", belum-diverifikasi → kembali "Diajukan". */
/** POST /ipit/farmers/{id}/consents — catatan persetujuan baru (append-only). */
export type ConsentChangeInput = { status: "granted" | "withdrawn"; method: ConsentMethod; methodNote: string | null; givenOn: string | null; reason: string | null };
export type FarmerVerificationDecision = "terverifikasi" | "ditolak" | "belum-diverifikasi";

/* ───── Audit ───── */
export type AuditAction = "dibuat" | "diubah" | "penugasan" | "verifikasi" | "tampil-nik";
export type AuditEntry = {
  id: string;
  at: string;
  actor: string;
  action: AuditAction;
  changes: { field: string; previous: string | null; next: string | null }[];
  reason: string | null;
};

/* ───── Hasil operasi tulis ───── */
export type MutationErrorCode =
  | "DUPLICATE_NIK"
  | "POSSIBLE_DUPLICATE"
  | "CAPACITY_FULL"
  | "VERSION_CONFLICT"
  | "REASON_REQUIRED"
  | "SAME_COMPANION"
  | "NOT_IMPLEMENTED"
 
  | "OTHER";

export type MutationResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "invalid"; message: string; fieldErrors?: Record<string, string> }
  | { kind: "rejected"; code: MutationErrorCode; message: string }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

/* ───── Form (state UI) ───── */
export type FarmerFormValues = AddressValues & {
  fullName: string;
  nik: string; // hanya di state komponen; tidak masuk storage/URL/log
  birthDate: string;
  gender: Gender | "";
  phone: string;
  email: string;
  occupation: string;
  consentInformed: boolean;
  consentGiven: boolean;
  consentDate: string;
  consentMethod: ConsentMethod | "";
  consentMethodNote: string;
  sectors: BusinessSector[];
  mainSector: BusinessSector | "";
};
