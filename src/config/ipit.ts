import type { DocumentRequirement } from "@/features/ipit/types";

/**
 * KONFIGURASI IPIT ACCESS PORTAL
 * ------------------------------
 * Nilai di bawah adalah DEFAULT TEKNIS agar formulir dapat digunakan.
 * Bukan persyaratan resmi GENTANI. Admin/pengembang dapat mengubahnya di sini
 * tanpa menyentuh komponen UI. Persyaratan usia, pendidikan, nominal insentif,
 * dan administrasi lain SENGAJA tidak ditetapkan.
 */

/** Dokumen yang diminta saat registrasi. Ubah, tambah, atau hapus sesuai ketentuan resmi. */
export const documentRequirements: DocumentRequirement[] = [
  {
    id: "profilePhoto",
    label: "Foto profil",
    description: "Foto diri yang jelas.",
    required: true,
    accept: ["image/jpeg", "image/png"],
    maxSizeMB: 2,
  },
  {
    id: "idPhoto",
    label: "Foto identitas",
    description: "Foto identitas yang sesuai dengan data yang Anda isi.",
    required: true,
    accept: ["image/jpeg", "image/png", "application/pdf"],
    maxSizeMB: 2,
  },
  {
    id: "supportingDoc",
    label: "Dokumen pendukung",
    description: "Dokumen lain yang mendukung pendaftaran Anda.",
    required: false,
    accept: ["image/jpeg", "image/png", "application/pdf"],
    maxSizeMB: 5,
  },
  {
    id: "additionalDoc",
    label: "Dokumen tambahan",
    description: "Isi hanya jika diminta oleh admin GENTANI.",
    required: false,
    accept: ["image/jpeg", "image/png", "application/pdf"],
    maxSizeMB: 5,
  },
];

export const mimeLabels: Record<string, string> = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "application/pdf": "PDF",
};

/** Pilihan umum untuk isian formulir. Dapat disesuaikan. */
export const educationOptions = [
  "SMA/SMK/sederajat",
  "Diploma (D1–D3)",
  "Sarjana (D4/S1)",
  "Magister (S2)",
  "Doktor (S3)",
  "Lainnya",
];

export const occupationOptions = [
  "Pelajar/Mahasiswa",
  "Bekerja",
  "Wirausaha",
  "Belum bekerja",
  "Lainnya",
];

/** Batas teknis isian. Bukan syarat program. */
export const fieldLimits = {
  motivationMax: 1000,
  experienceMax: 1000,
};

/** Teks persetujuan. Tinjau bersama pihak hukum GENTANI sebelum rilis. */
export const consents = {
  truth: "Saya menyatakan bahwa seluruh data yang saya isi adalah benar dan dapat dipertanggungjawabkan.",
  data: "Saya menyetujui pemrosesan data pribadi saya oleh GENTANI untuk keperluan pendaftaran dan verifikasi sebagai pemuda pendamping.",
  program: "Saya telah membaca dan menyetujui ketentuan program GENTANI.",
  /** Wajib. Teks ini dirujuk versi pemberitahuan persetujuan (CONSENT_NOTICE_VERSION); ubah versi bila teks diubah.
   *  Sengaja netral (tanpa menyebut AI/vendor) atas keputusan pemilik, tetapi tetap mengungkap verifikasi & keputusan otomatis serta
   *  pemrosesan oleh pihak ketiga di luar Indonesia (kewajiban transparansi UU PDP). */
  verification:
    "Saya setuju data dan foto KTP saya diverifikasi secara otomatis oleh sistem, termasuk melalui penyedia layanan pemrosesan data pihak ketiga yang servernya dapat berada di luar Indonesia. Pendaftaran yang datanya tidak sesuai dapat diminta perbaikan atau ditolak secara otomatis.",
};

/**
 * Ketentuan administratif tambahan yang ingin ditampilkan di halaman /ipit.
 * Dibiarkan kosong sampai ditetapkan secara resmi.
 */
export const additionalProgramTerms: string[] = [];
