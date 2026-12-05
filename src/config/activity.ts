/**
 * Konfigurasi Activity Reporting (Phase 03E).
 * Semua tipe aktivitas, aturan relasi/dokumentasi per tipe, status laporan, dan batas validasi ada di sini.
 * Menambah tipe aktivitas = menambah satu baris di `activityTypes`; komponen tidak perlu diubah.
 *
 * CATATAN: aturan "wajib" per tipe (relasi dan dokumentasi) adalah USULAN yang dapat diubah, bukan ketentuan
 * program yang sudah baku. Nilai "required" sengaja dibatasi pada tipe yang secara logis tak bermakna tanpa relasi tersebut.
 */
export const ACTIVITY_PAGE_SIZE = 5;
export const TITLE_MIN = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MIN = 20;
export const DESCRIPTION_MAX = 2000;
export const OUTCOME_MAX = 1000;
export const FOLLOWUP_MAX = 1000;
export const REASON_MIN = 5;

/** Dokumentasi/lampiran. Batas ini juga harus ditegakkan server. */
export const MAX_ATTACHMENTS = 8;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const ALLOWED_MIME = ["image/jpeg", "image/png", "application/pdf"] as const;
export const ALLOWED_EXT_LABEL = "JPG, PNG, atau PDF";

/** Akurasi GPS yang masih diterima sebagai lokasi aktivitas (meter). Di atas ini ditampilkan sebagai peringatan, bukan ditolak. */
export const GPS_WARN_ACCURACY_M = 50;

/**
 * BUKTI LAPANGAN (keputusan pemilik 2026-12-06): untuk aktivitas di lahan, posisi pelapor dan titik pengambilan foto harus
 * di dalam poligon lahan hasil ukur atau paling jauh `geofenceToleranceM` di luar batas; setiap laporan wajib minimal
 * `minCameraPhotos` foto yang diambil langsung dengan kamera di aplikasi (bukan dari galeri).
 */
export const fieldEvidence = { geofenceToleranceM: 5, minCameraPhotos: 1, photoMaxAgeDays: 7 };
/** Aktivitas yang dilakukan di lahan (wajib lahan terukur + geofence). Tipe dengan land "none" (mis. pelatihan, pemasaran) hanya wajib GPS + foto kamera. */
export const needsLandGeofence = (type: string) => { const t = activityTypes.find((x) => x.value === type); return !!t && t.land !== "none"; };

type Need = "none" | "optional" | "required";
export type ActivityTypeConfig = {
  value: string;
  label: string;
  group: string;
  /** Apakah tipe ini boleh/wajib dihubungkan ke lahan, unit usaha, komoditas, siklus. "none" = bagian itu disembunyikan. */
  land: Need;
  unit: Need;
  commodity: Need;
  cycle: Need;
  /** Dokumentasi (foto/lampiran) wajib atau opsional untuk tipe ini. */
  documentation: "optional" | "required";
};

const o = (value: string, label: string, group: string, p: Partial<Omit<ActivityTypeConfig, "value" | "label" | "group">> = {}): ActivityTypeConfig =>
  ({ value, label, group, land: "optional", unit: "optional", commodity: "optional", cycle: "optional", documentation: "optional", ...p });

export const activityTypes: ActivityTypeConfig[] = [
  o("pendampingan-budidaya", "Pendampingan budidaya", "Budidaya"),
  o("persiapan-lahan", "Persiapan lahan", "Budidaya", { land: "required", documentation: "required" }),
  o("penanaman", "Penanaman", "Budidaya", { documentation: "required" }),
  o("pemeliharaan-tanaman", "Pemeliharaan tanaman", "Budidaya"),
  o("pengendalian-hama-penyakit", "Pengendalian hama dan penyakit", "Budidaya"),
  o("pemupukan", "Pemupukan", "Budidaya"),
  o("panen", "Panen", "Budidaya", { documentation: "required" }),
  o("pascapanen", "Pascapanen", "Budidaya"),
  o("pendampingan-peternakan", "Pendampingan peternakan", "Budidaya", { land: "optional" }),
  o("pendampingan-perikanan", "Pendampingan perikanan", "Budidaya", { land: "optional" }),
  o("pengembangan-unit-usaha", "Pengembangan unit usaha", "Usaha", { unit: "required" }),
  o("pencatatan-produksi", "Pencatatan produksi", "Usaha", { unit: "required" }),
  o("pencatatan-keuangan-usaha", "Pencatatan keuangan usaha", "Usaha", { unit: "required", land: "none", cycle: "none" }),
  o("pelatihan-edukasi", "Pelatihan dan edukasi", "Pengembangan", { land: "none", unit: "optional", commodity: "none", cycle: "none" }),
  o("akses-pasar", "Akses pasar", "Pemasaran", { land: "none", cycle: "none" }),
  o("distribusi-pemasaran", "Distribusi dan pemasaran", "Pemasaran", { land: "none" }),
  o("penyelesaian-masalah", "Penyelesaian masalah petani", "Pendampingan"),
  o("koordinasi-kelompok", "Koordinasi kelompok", "Pendampingan", { land: "none", unit: "none", commodity: "none", cycle: "none" }),
  o("monitoring-progres", "Monitoring progres", "Pendampingan"),
  o("lainnya", "Aktivitas lainnya", "Lainnya"),
];

export const getActivityType = (value: string) => activityTypes.find((t) => t.value === value) ?? null;

/**
 * Status laporan. Tidak ada alur persetujuan (approval) karena belum ada dasar/peran reviewer di sistem.
 * - draft: belum dikirim (dapat diubah bebas).
 * - submitted: sudah dikirim; perubahan HANYA lewat koreksi dengan alasan dan riwayat.
 * - needs-correction: laporan ditandai perlu dikoreksi (oleh pembuat; reviewer di masa depan).
 * - corrected: laporan sudah dikoreksi (dengan riwayat).
 * - archived: final; tidak dapat diubah.
 */
export const reportStatusOptions = [
  { value: "draft", label: "Draf" },
  { value: "submitted", label: "Terkirim" },
  { value: "needs-correction", label: "Perlu koreksi" },
  { value: "corrected", label: "Dikoreksi" },
  { value: "archived", label: "Diarsipkan" },
] as const;

export const summaryPeriods = [
  { value: "7", label: "7 hari terakhir", days: 7 },
  { value: "30", label: "30 hari terakhir", days: 30 },
  { value: "90", label: "90 hari terakhir", days: 90 },
  { value: "all", label: "Semua waktu", days: null },
] as const;
export const DEFAULT_SUMMARY_PERIOD = "30";
