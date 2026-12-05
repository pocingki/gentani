/**
 * Konfigurasi Phase 03C (lahan & survei GPS). Nilai di sini adalah DEFAULT TEKNIS yang dapat diubah,
 * bukan ketentuan resmi organisasi. Ambang akurasi dan toleransi overlap harus ditetapkan oleh GENTANI.
 */

/**
 * URL style peta (MapLibre style JSON). Bawaan: OpenFreeMap "liberty" — gratis, tanpa kunci/pendaftaran, boleh untuk penggunaan
 * komersial, data © OpenStreetMap (atribusi tampil otomatis di peta). Ganti lewat NEXT_PUBLIC_MAP_STYLE_URL bila memakai penyedia lain.
 */
export const DEFAULT_MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const MAP_STYLE_URL = (process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? "").trim() || DEFAULT_MAP_STYLE_URL;
/** Style citra satelit OPSIONAL. Hanya tampil bila penyedia yang sah dikonfigurasi. */
export const MAP_SATELLITE_STYLE_URL = (process.env.NEXT_PUBLIC_MAP_SATELLITE_STYLE_URL ?? "").trim();

export const LAND_PAGE_SIZE = 5;

export const gpsConfig = {
  /** Di atas nilai ini koordinat ditandai "akurasi rendah" dan perekaman titik butuh konfirmasi eksplisit. */
  warnAccuracyM: 20,
  timeoutMs: 20_000,
  /** Tanpa pembaruan posisi selama ini saat merekam = sinyal dianggap hilang. */
  staleSignalMs: 15_000,
  /** Titik baru yang lebih dekat dari ini ke titik sebelumnya ditolak (hindari duplikat tak sengaja). */
  minVertexDistanceM: 2,
  /** Batas titik per survei (sama dengan batas server). */
  maxVertices: 2000,
};

export const overlapConfig = {
  /** Jarak batas yang dianggap "bersinggungan" dan lebar irisan yang dianggap deviasi pengukuran. */
  toleranceM: 1,
  /** Irisan ≥ rasio ini terhadap KEDUA lahan = geometri duplikat. */
  duplicateRatio: 0.98,
  /** Resolusi grid sampling (advisori; yang berwenang adalah PostGIS di backend). */
  gridSize: 200,
};

export const photoConfig = {
  accept: ["image/jpeg", "image/png"] as string[],
  maxSizeMB: 8,
  targetCount: 3,
};

export const landUsageOptions: [string, string][] = [
  ["sawah", "Sawah"],
  ["ladang", "Ladang/tegalan"],
  ["kebun", "Kebun"],
  ["hortikultura", "Hortikultura"],
  ["padang-ternak", "Padang ternak/hijauan"],
  ["kolam-tambak", "Kolam/tambak"],
  ["pekarangan", "Pekarangan"],
  ["lainnya", "Lainnya"],
];

export const tenureOptions: [string, string, string][] = [
  ["milik-sendiri", "Milik petani", "Lahan dimiliki petani."],
  ["milik-keluarga", "Milik keluarga, dikelola petani", "Dimiliki keluarga dan dikelola bersama."],
  ["sewa", "Sewa", "Petani menyewa lahan dari pihak lain."],
  ["bagi-hasil", "Bagi hasil", "Petani mengelola lahan dengan perjanjian bagi hasil."],
  ["milik-pihak-lain-dikelola", "Milik pihak lain, dikelola petani", "Dimiliki pihak ketiga namun nyatanya digunakan/dikelola petani."],
  ["lainnya", "Pengaturan lain", "Pengaturan lain yang terdokumentasi (jelaskan)."],
];

export const photoCategories: [string, string][] = [
  ["batas-1", "Pandangan batas 1"],
  ["batas-2", "Pandangan batas 2"],
  ["batas-3", "Pandangan batas 3"],
  ["pendukung", "Foto pendukung tambahan"],
];
