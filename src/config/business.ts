import type { CycleStatus, OperationalStatus, UnitSector } from "@/features/ipit/business/types";

/**
 * Konfigurasi Phase 03D (unit usaha). Daftar di sini adalah USULAN TEKNIS yang dapat diubah, bukan
 * ketentuan resmi GENTANI. Konfirmasikan nilai status/kategori dengan organisasi sebelum produksi.
 */
export const BUSINESS_PAGE_SIZE = 5;
/** Tahun mulai usaha paling awal yang diterima (batas kewajaran input, bukan aturan organisasi). */
export const MIN_START_YEAR = 1900;
/** Unit berstatus "belum beroperasi" boleh bertahun mulai di masa depan sampai batas ini. */
export const FUTURE_START_YEARS = 5;

export const sectorOptions: { value: UnitSector; label: string; hint: string }[] = [
  { value: "pertanian", label: "Pertanian", hint: "Tanaman pangan, hortikultura, perkebunan." },
  { value: "peternakan", label: "Peternakan", hint: "Ternak besar, ternak kecil, unggas." },
  { value: "perikanan", label: "Perikanan", hint: "Budidaya atau tangkap." },
  { value: "pengolahan", label: "Pengolahan hasil", hint: "Mengolah hasil pertanian, peternakan, atau perikanan." },
  { value: "lainnya", label: "Kategori lain", hint: "Usaha tani lain yang belum masuk kategori di atas." },
];

export const operationalOptions: { value: OperationalStatus; label: string; help: string }[] = [
  { value: "aktif", label: "Aktif", help: "Usaha sedang beroperasi." },
  { value: "belum-beroperasi", label: "Belum beroperasi", help: "Usaha direncanakan atau sedang disiapkan." },
  { value: "dihentikan-sementara", label: "Dihentikan sementara", help: "Berhenti untuk sementara dan dapat dilanjutkan." },
  { value: "tidak-aktif", label: "Tidak aktif", help: "Tidak lagi dijalankan. Riwayat tetap tersimpan." },
];

export const cycleStatusOptions: { value: CycleStatus; label: string }[] = [
  { value: "perencanaan", label: "Perencanaan" },
  { value: "berjalan", label: "Berjalan" },
  { value: "selesai", label: "Selesai" },
  { value: "gagal", label: "Gagal" },
  { value: "dibatalkan", label: "Dibatalkan" },
];

export const commodityCategories: [string, string][] = [
  ["tanaman-pangan", "Tanaman pangan"], ["hortikultura", "Hortikultura"], ["perkebunan", "Perkebunan"],
  ["ternak-besar", "Ternak besar"], ["ternak-kecil", "Ternak kecil"], ["unggas", "Unggas"],
  ["ikan-budidaya", "Ikan budidaya"], ["ikan-tangkap", "Ikan tangkap"], ["produk-olahan", "Produk olahan"], ["lainnya", "Lainnya"],
];
/** Saran satuan (input tetap bebas). */
export const unitSuggestions = ["kg", "ton", "kuintal", "ekor", "butir", "liter", "ha", "m²", "kolam", "unit"];
