import type { BusinessSector, ConsentMethod } from "@/features/ipit/farmers/types";

/**
 * Konfigurasi modul Data Petani (Phase 03B).
 * PENTING: seluruh nilai di sini adalah DEFAULT TEKNIS agar fitur berfungsi. Ubah sesuai ketentuan resmi GENTANI.
 */

export const DEFAULT_MAX_ACTIVE_FARMERS = 2; // aturan bisnis dari brief: default maksimum 2 petani aktif per pendamping
export const FARMER_PAGE_SIZE = 5;
export const NIK_REVEAL_SECONDS = 30; // tampilan NIK lengkap otomatis disembunyikan

export const sectorOptions: { value: BusinessSector; label: string; hint: string }[] = [
  { value: "pertanian", label: "Pertanian", hint: "Budidaya tanaman" },
  { value: "peternakan", label: "Peternakan", hint: "Budidaya ternak" },
  { value: "perikanan", label: "Perikanan", hint: "Budidaya atau penangkapan ikan" },
  { value: "pengolahan", label: "Pengolahan hasil pertanian", hint: "Mengolah hasil tani, ternak, atau ikan" },
];

export const consentMethodOptions: { value: ConsentMethod; label: string }[] = [
  { value: "tertulis", label: "Tertulis (formulir bertanda tangan atau cap jempol)" },
  { value: "lisan-direkam", label: "Lisan dengan rekaman" },
  { value: "digital", label: "Digital (konfirmasi elektronik)" },
  { value: "lainnya", label: "Cara lain (jelaskan)" },
];

/** Batas bukti persetujuan. Default teknis, bukan ketentuan resmi. */
export const consentEvidence = {
  accept: ["image/jpeg", "image/png", "application/pdf"],
  maxSizeMB: 5,
};

/** Versi teks persetujuan yang dicatat bersama rekaman persetujuan. */
export const CONSENT_TEXT_VERSION = "draft-0.1";

/**
 * DRAFT teks persetujuan. WAJIB ditinjau oleh pihak organisasi/hukum GENTANI sebelum dipakai sungguhan.
 * Tidak mengklaim dasar hukum tertentu.
 */
export const consentDraft = {
  title: "Pemberitahuan pengumpulan data petani (DRAFT)",
  points: [
    "Data pribadi Anda (identitas, kontak, alamat) dikumpulkan oleh pemuda pendamping GENTANI untuk keperluan pendataan dan pendampingan.",
    "Data dipakai hanya untuk tujuan tersebut dan dapat diakses oleh pihak yang berwenang di GENTANI.",
    "Anda berhak meminta koreksi atau penghapusan data Anda melalui pemuda pendamping atau admin GENTANI.",
    "Persetujuan bersifat sukarela. Anda dapat menolak tanpa kehilangan hak untuk dilayani secara umum.",
  ],
};
