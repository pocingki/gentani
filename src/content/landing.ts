import {
  Activity,
  Coins,
  Database,
  GraduationCap,
  Handshake,
  MapPinned,
  Network,
  ShoppingBasket,
  Smartphone,
  Sprout,
  Store,
  ClipboardList,
  Users,
  type LucideIcon,
} from "lucide-react";

export const hero = {
  headline: "Membangun Masa Depan Pertanian Indonesia Bersama Generasi Muda.",
  description: [
    "Generasi Tani Indonesia (GENTANI) hadir sebagai gerakan pemberdayaan generasi muda untuk mengambil peran dalam pembangunan sektor pertanian, peternakan, dan perikanan Indonesia.",
    "Melalui pendampingan, inovasi, kolaborasi, dan pemanfaatan teknologi, GENTANI mendorong lahirnya generasi muda yang produktif, mandiri, dan berkontribusi bagi kemajuan sektor pertanian Indonesia.",
  ],
  sectors: ["Pertanian", "Peternakan", "Perikanan", "Pengolahan Hasil"],
};

export const about = {
  headline: "Pertanian Indonesia Membutuhkan Generasi Penerus.",
  lead: "Pertanian merupakan salah satu sektor penting dalam kehidupan dan masa depan bangsa. Namun, tantangan regenerasi petani, keterbatasan akses pengetahuan, teknologi, permodalan, dan pasar masih menjadi pekerjaan bersama.",
  body: [
    "GENTANI hadir untuk mendorong keterlibatan generasi muda dalam menjawab tantangan tersebut.",
    "GENTANI menjadi ruang bagi generasi muda untuk belajar, bergerak, mendampingi, dan menciptakan perubahan nyata bersama para pelaku sektor pertanian.",
  ],
  quote:
    "Masa depan pertanian Indonesia tidak hanya ditentukan oleh sumber daya alam, tetapi juga oleh kualitas sumber daya manusia, kreativitas, inovasi, dan kolaborasi antargenerasi.",
  verbs: ["belajar", "bergerak", "mendampingi", "menciptakan perubahan"],
};

export const visionMission = {
  headline: "Membangun Ekosistem Pertanian yang Berkelanjutan.",
  vision:
    "Mewujudkan generasi muda Indonesia yang berdaya, inovatif, dan berperan aktif dalam pembangunan sektor pertanian yang maju, mandiri, dan berkelanjutan.",
  missions: [
    {
      title: "Regenerasi Pertanian",
      text: "Mengajak generasi muda mengambil peran nyata di sektor pertanian, peternakan, perikanan, dan pengolahan hasil.",
    },
    {
      title: "Pemberdayaan Petani",
      text: "Mendampingi petani agar memiliki pengetahuan, keterampilan, dan akses yang lebih baik untuk mengembangkan usahanya.",
    },
    {
      title: "Transformasi Digital",
      text: "Memanfaatkan teknologi untuk pendataan, pemetaan lahan, pelaporan, dan monitoring perkembangan usaha tani.",
    },
    {
      title: "Penguatan Ekonomi",
      text: "Membuka keterhubungan petani dengan pelaku usaha, sarana produksi, layanan pertanian, dan akses pasar.",
    },
    {
      title: "Kolaborasi dan Inovasi",
      text: "Mempertemukan pemuda, petani, komunitas, pelaku usaha, lembaga pendidikan, dan pemerintah untuk berinovasi bersama.",
    },
  ],
};

export const focusAreas = {
  headline: "Bergerak Bersama, Mengembangkan Potensi Pertanian Indonesia.",
  items: [
    {
      key: "pertanian" as const,
      title: "Pertanian",
      text: "Usaha tani tanaman, dari persiapan lahan hingga panen.",
    },
    {
      key: "peternakan" as const,
      title: "Peternakan",
      text: "Usaha ternak yang dikelola petani dan peternak, dari pemeliharaan hingga pemasaran.",
    },
    {
      key: "perikanan" as const,
      title: "Perikanan",
      text: "Pendampingan bagi pelaku usaha perikanan di perdesaan.",
    },
    {
      key: "pengolahan" as const,
      title: "Pengolahan Hasil",
      text: "Nilai tambah bagi hasil pertanian, peternakan, dan perikanan melalui pengolahan.",
    },
  ],
};

export const programs: {
  title: string;
  text: string;
  icon: LucideIcon;
}[] = [
  {
    title: "Pemuda Pendamping Petani",
    text: "Mendorong generasi muda untuk terlibat langsung dalam pendampingan petani, membantu pendataan, mendokumentasikan perkembangan usaha, serta mengidentifikasi kebutuhan dan permasalahan di lapangan.",
    icon: Users,
  },
  {
    title: "Digitalisasi Pertanian",
    text: "Mengembangkan pemanfaatan teknologi digital untuk mendukung pendataan petani, pemetaan lahan, pengelolaan unit usaha, pelaporan aktivitas, dan monitoring perkembangan produksi.",
    icon: Smartphone,
  },
  {
    title: "Pengembangan Kapasitas",
    text: "Mendorong peningkatan pengetahuan dan keterampilan generasi muda serta petani melalui pembelajaran, pelatihan, pertukaran pengetahuan, dan pendampingan.",
    icon: GraduationCap,
  },
  {
    title: "Penguatan Ekonomi Pertanian",
    text: "Mendorong keterhubungan petani dengan pelaku usaha, penyedia sarana produksi, layanan pertanian, dan akses pasar melalui ekosistem digital.",
    icon: Sprout,
  },
];
export const programsHeadline = "Dari Pendampingan hingga Pengembangan Ekonomi.";

export const ipit = {
  headline: "Teknologi untuk Menghubungkan Pemuda dan Petani.",
  description:
    "IPIT merupakan platform digital dalam ekosistem GENTANI yang dirancang untuk mendukung kegiatan pendataan, pendampingan, dan pengembangan usaha petani secara terintegrasi.",
  features: [
    { label: "Database Petani", icon: Database },
    { label: "Pemetaan Lahan", icon: MapPinned },
    { label: "Unit Usaha", icon: Store },
    { label: "Laporan Aktivitas", icon: ClipboardList },
    { label: "Monitoring", icon: Activity },
    { label: "Insentif", icon: Coins },
    { label: "AGRI Market", icon: ShoppingBasket },
  ] as { label: string; icon: LucideIcon }[],
};

export const agri = {
  headline: "Menghubungkan Kebutuhan Pertanian dengan Peluang Usaha.",
  description:
    "AGRI Market merupakan marketplace dalam ekosistem GENTANI yang mempertemukan konsumen dengan pelaku usaha penyedia produk dan layanan sektor pertanian.",
  segments: [
    {
      id: "konsumen",
      title: "Konsumen",
      points: [
        "Menemukan produk dan layanan.",
        "Mencari penyedia kebutuhan pertanian.",
        "Melakukan pemesanan secara digital.",
        "Memantau transaksi dan pesanan.",
      ],
    },
    {
      id: "pelaku-usaha",
      title: "Pelaku Usaha",
      points: [
        "Mendaftarkan usaha.",
        "Mengelola toko dan produk.",
        "Menawarkan layanan.",
        "Mengelola pesanan dan penjualan.",
      ],
    },
  ],
};

export const howItWorks = {
  headline: "Satu Ekosistem, Berbagai Peluang Kolaborasi.",
  steps: [
    {
      title: "Bergabung dengan GENTANI",
      text: "Pemuda terhubung dengan gerakan dan komunitasnya.",
    },
    {
      title: "Menjadi Pemuda Pendamping",
      text: "Mengambil peran sebagai pendamping bagi petani di sekitar.",
    },
    {
      title: "Mendampingi Petani",
      text: "Membantu pendataan, mendokumentasikan perkembangan usaha, dan mengenali kebutuhan di lapangan.",
    },
    {
      title: "Mengembangkan Usaha",
      text: "Mendorong usaha tani tumbuh lewat pembelajaran, teknologi, dan akses pasar.",
    },
    {
      title: "Membangun Dampak Bersama",
      text: "Pemuda, petani, dan mitra bergerak bersama untuk pertanian yang lebih maju.",
    },
  ],
};

export const collaboration = {
  headline: "Perubahan Besar Dibangun Melalui Kolaborasi.",
  description: [
    "GENTANI membuka ruang kolaborasi bagi berbagai pihak yang memiliki perhatian terhadap pengembangan sektor pertanian Indonesia.",
    "Kami percaya bahwa pembangunan pertanian membutuhkan keterlibatan berbagai unsur, mulai dari generasi muda, petani, komunitas, pelaku usaha, lembaga pendidikan, hingga pemerintah dan mitra pembangunan.",
  ],
  parties: [
    "Generasi muda",
    "Petani",
    "Komunitas",
    "Pelaku usaha",
    "Lembaga pendidikan",
    "Pemerintah",
    "Mitra pembangunan",
  ],
  icon: Handshake,
  networkIcon: Network,
};

export const newsHeadline = "Cerita, Gerakan, dan Perkembangan GENTANI.";
export const newsCategories = [
  "Berita GENTANI",
  "Kegiatan Lapangan",
  "Cerita Pemuda",
  "Cerita Petani",
  "Inovasi Pertanian",
  "Informasi Program",
] as const;
export type NewsCategory = (typeof newsCategories)[number];

/** Seluruh item adalah CONTOH tata letak, bukan berita atau kegiatan nyata. */
export const newsItems: {
  category: NewsCategory;
  title: string;
  excerpt: string;
}[] = [
  {
    category: "Berita GENTANI",
    title: "Judul berita contoh untuk menampilkan artikel utama",
    excerpt:
      "Teks contoh. Ganti dengan ringkasan berita resmi GENTANI ketika konten tersedia.",
  },
  {
    category: "Kegiatan Lapangan",
    title: "Judul contoh laporan kegiatan lapangan",
    excerpt: "Teks contoh untuk ringkasan kegiatan lapangan.",
  },
  {
    category: "Cerita Pemuda",
    title: "Judul contoh cerita seorang pemuda pendamping",
    excerpt: "Teks contoh untuk cerita pemuda.",
  },
  {
    category: "Cerita Petani",
    title: "Judul contoh cerita seorang petani",
    excerpt: "Teks contoh untuk cerita petani.",
  },
  {
    category: "Inovasi Pertanian",
    title: "Judul contoh artikel inovasi pertanian",
    excerpt: "Teks contoh untuk artikel inovasi.",
  },
  {
    category: "Informasi Program",
    title: "Judul contoh informasi program",
    excerpt: "Teks contoh untuk informasi program.",
  },
];

export const finalCta = {
  headline: "Saatnya Generasi Muda Mengambil Peran untuk Pertanian Indonesia.",
  description: [
    "Masa depan pertanian Indonesia membutuhkan keberanian untuk bergerak, kemauan untuk belajar, dan kesediaan untuk berkolaborasi.",
    "Jadilah bagian dari Generasi Tani Indonesia. Bersama pemuda dan petani, kita bangun pertanian Indonesia yang lebih maju dan berkelanjutan.",
  ],
};

export const footer = {
  tagline:
    "Gerakan pemberdayaan generasi muda untuk mendukung pembangunan sektor pertanian Indonesia.",
  copyright: "© GENTANI — Generasi Tani Indonesia.",
};
