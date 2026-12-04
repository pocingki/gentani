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
    src: "/images/web/hero.webp",
    alt: "Pemuda menanam bibit cabai di kebun dengan latar gunung",
    need: "Pemuda bersama petani di lahan pertanian",
  },
  heroInset: {
    src: "/images/web/hero-inset.webp",
    alt: "Barisan tanaman cabai muda bermulsa plastik di kaki gunung",
    need: "Detail hasil panen / tangan petani",
  },
  about: {
    src: "/images/web/about.webp",
    alt: "Pemuda berdiskusi dengan para petani di tepi sawah",
    need: "Pemuda berdiskusi dengan petani",
  },
  aboutWide: {
    src: "/images/web/about-wide.webp",
    alt: "Pemuda berdoa di atas batu di tepi sungai yang rimbun",
    need: "Hamparan lahan pertanian",
  },
  pertanian: {
    src: "/images/web/fokus-pertanian.svg",
    alt: "Ilustrasi sawah berundak dan tanaman padi",
    need: "Aktivitas bertani di lahan",
  },
  peternakan: {
    src: "/images/web/fokus-peternakan.svg",
    alt: "Ilustrasi kandang dan sapi di padang rumput",
    need: "Aktivitas peternakan",
  },
  perikanan: {
    src: "/images/web/fokus-perikanan.svg",
    alt: "Ilustrasi kolam budi daya ikan",
    need: "Budi daya / aktivitas perikanan",
  },
  pengolahan: {
    src: "/images/web/fokus-pengolahan.svg",
    alt: "Ilustrasi hasil olahan: karung, toples, dan peti",
    need: "Pengolahan hasil panen",
  },
  kolaborasi: {
    src: "/images/web/kolaborasi.webp",
    alt: "Rapat tim GENTANI bersama mitra di ruang pertemuan",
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
