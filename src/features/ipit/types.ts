/** Tipe data IPIT Access Portal. Dipakai bersama oleh UI dan service layer. */

export type Gender = "L" | "P";

export type RegistrationValues = {
  // Step 1 — identitas
  fullName: string;
  nik: string;
  birthPlace: string;
  birthDate: string; // yyyy-mm-dd
  gender: Gender | "";
  whatsapp: string;
  email: string;
  // Step 2 — domisili (id terisi bila memakai API wilayah, nama selalu terisi)
  provinceId: string;
  provinceName: string;
  regencyId: string;
  regencyName: string;
  districtId: string;
  districtName: string;
  villageId: string;
  villageName: string;
  address: string;
  postalCode: string;
  // Step 3 — pendidikan & aktivitas
  education: string;
  institution: string;
  occupation: string;
  experience: string;
  motivation: string;
  // Step 5 — persetujuan
  consentTruth: boolean;
  consentData: boolean;
  consentProgram: boolean;
  /** OPSIONAL: setuju foto KTP & foto profil diperiksa otomatis oleh layanan AI (di luar Indonesia). Tidak setuju → diperiksa manual admin. */
};

/** Kolom alamat yang dipakai bersama oleh pendaftaran pemuda (Phase 02) dan petani (Phase 03B). */
export type AddressKey =
  | "provinceId" | "provinceName" | "regencyId" | "regencyName"
  | "districtId" | "districtName" | "villageId" | "villageName"
  | "address" | "postalCode";
export type AddressValues = Pick<RegistrationValues, AddressKey>;

export type DocumentFiles = Record<string, File | null>;

export type FieldErrors = Record<string, string>;

export type DocumentRequirement = {
  id: string;
  label: string;
  description: string;
  required: boolean;
  /** MIME type yang diizinkan */
  accept: string[];
  maxSizeMB: number;
};

/** Status pendaftaran sesuai spesifikasi Phase 02. */
export type ApplicationStatus =
  | "draft"
  | "menunggu-pengiriman"
  | "menunggu-verifikasi"
  | "perlu-perbaikan"
  | "disetujui"
  | "aktif"
  | "ditolak";

/**
 * Data yang boleh dilihat pendaftar. Sengaja TIDAK memuat catatan internal admin:
 * backend hanya boleh mengisi `publicNote` dengan catatan yang memang ditujukan
 * untuk pendaftar.
 */
export type ApplicationRecord = {
  registrationNumber: string;
  applicantName: string;
  submittedAt: string | null; // ISO date
  status: ApplicationStatus;
  publicNote?: string;
  /** Isian yang diminta admin untuk diperbaiki (hanya saat status perlu-perbaikan). */
  revisionFields?: string[];
  revisionCount?: number;
  /** Pemeriksaan otomatis (job server) untuk putaran ini masih antre/berjalan — hasil belum final. */
  checkInProgress?: boolean;
  /** Bila disetujui: akun menunggu aktivasi pendaftar, sudah aktif, atau dinonaktifkan admin. */
  accountActivation?: "pending" | "active" | "inactive";
  /** Email login akun (hanya untuk pendaftar yang lolos cek nomor + tanggal lahir). */
  loginEmail?: string;
};

export type SubmitResult =
  | { ok: true; registrationNumber: string; submittedAt: string }
  | { ok: false; message: string; fieldErrors?: FieldErrors };

export type AccountStatus = "aktif" | "menunggu-verifikasi" | "ditangguhkan";

export type LoginInput = {
  identifier: string;
  password: string;
  rememberMe: boolean;
};

export type LoginResult =
  | { ok: true; accountStatus: AccountStatus; publicNote?: string }
  | { ok: false; code: "INVALID" | "RATE_LIMITED" | "NOT_CONNECTED" | "ERROR"; message: string };

export type RegionOption = { id: string; name: string };
