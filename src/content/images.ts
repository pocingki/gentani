/**
 * Slot foto GENTANI.
 *
 * Semua nilai sengaja `null` agar tidak ada URL aset yang dikarang.
 * Untuk mengganti: taruh file di /public/images lalu isi path-nya,
 * mis. hero: "/images/hero.jpg" — hanya foto resmi GENTANI yang sah dipublikasikan.
 * Selama `null` (atau gambar gagal dimuat), tampil latar pola dekoratif tanpa teks.
 */
export type ImageSlot = {
  src: string | null;
  alt: string;
  /** Deskripsi foto yang dibutuhkan (untuk pengelola konten; tidak tampil di situs) */
  need: string;
};

export const images = {
  hero: {
    src: null,
    alt: "Pemuda dan petani Indonesia bekerja bersama di lahan pertanian",
    need: "Pemuda bersama petani di lahan pertanian",
  },
  heroInset: {
    src: null,
    alt: "Tangan petani memegang hasil panen",
    need: "Detail hasil panen / tangan petani",
  },
  about: {
    src: null,
    alt: "Generasi muda berdiskusi dengan petani di desa",
    need: "Pemuda berdiskusi dengan petani",
  },
  aboutWide: {
    src: null,
    alt: "Hamparan lahan pertanian di Indonesia",
    need: "Hamparan lahan pertanian",
  },
  pertanian: {
    src: null,
    alt: "Aktivitas pertanian di lahan",
    need: "Aktivitas bertani di lahan",
  },
  peternakan: {
    src: null,
    alt: "Aktivitas peternakan di desa",
    need: "Aktivitas peternakan",
  },
  perikanan: {
    src: null,
    alt: "Aktivitas budi daya perikanan",
    need: "Budi daya / aktivitas perikanan",
  },
  pengolahan: {
    src: null,
    alt: "Pengolahan hasil pertanian oleh masyarakat desa",
    need: "Pengolahan hasil panen",
  },
  kolaborasi: {
    src: null,
    alt: "Pemuda dan masyarakat desa berkolaborasi",
    need: "Kolaborasi pemuda dan masyarakat desa",
  },
  ipitHero: {
    src: null,
    alt: "Pemuda pendamping berdiskusi langsung dengan petani di lahan",
    need: "Pemuda mendampingi petani secara langsung",
  },
  ipitSide: {
    src: null,
    alt: "Pemuda pendamping mencatat data bersama petani",
    need: "Pemuda mencatat data bersama petani",
  },
} satisfies Record<string, ImageSlot>;
