import {
  Activity,
  Coins,
  Database,
  GraduationCap,
  HandHelping,
  MapPinned,
  ShoppingBasket,
  Store,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";

export const ipitHero = {
  headline: "Jadilah Bagian dari Transformasi Pertanian Indonesia.",
  description:
    "IPIT merupakan platform digital GENTANI yang menghubungkan generasi muda dengan petani melalui pendataan, pendampingan, dan pengembangan usaha pertanian secara terintegrasi.",
};

export const ipitAbout = {
  headline: "Lebih dari Sekadar Pendataan, IPIT Menghubungkan Pemuda dengan Petani.",
  description:
    "IPIT dirancang sebagai sistem pendukung aktivitas pemuda dalam mendampingi petani. Mulai dari pendataan identitas, pemetaan lahan, pengelolaan unit usaha, pelaporan aktivitas, hingga pemantauan perkembangan usaha petani.",
  note: "Petani tidak diwajibkan memiliki akun atau login ke IPIT. Pemuda yang melakukan pendataan dan pendampingan, dengan persetujuan petani.",
};

export const youthRole = {
  headline: "Peran Pemuda Pendamping",
  intro: "Sebagai pemuda pendamping, Anda memegang tanggung jawab berikut.",
  items: [
    "Mendata petani.",
    "Mengidentifikasi dan memetakan lahan.",
    "Mendata unit usaha dan komoditas.",
    "Mendampingi aktivitas produktif petani.",
    "Melaporkan perkembangan dan hasil usaha.",
    "Mengidentifikasi kebutuhan serta permasalahan.",
    "Menghubungkan kebutuhan petani dengan layanan yang tersedia.",
  ],
};

export type FeatureVisualKind = "rows" | "map" | "bars" | "list" | "tiles";

export const facilities: {
  title: string;
  text: string;
  icon: LucideIcon;
  visual: FeatureVisualKind;
}[] = [
  {
    title: "Database Petani",
    text: "Mencatat identitas dan profil petani yang Anda dampingi, dengan persetujuan petani.",
    icon: Database,
    visual: "rows",
  },
  {
    title: "Pemetaan Lahan",
    text: "Menandai lokasi dan lahan usaha petani pada peta.",
    icon: MapPinned,
    visual: "map",
  },
  {
    title: "Unit Usaha",
    text: "Mendata unit usaha dan komoditas yang dijalankan petani.",
    icon: Store,
    visual: "tiles",
  },
  {
    title: "Laporan Aktivitas",
    text: "Melaporkan kegiatan pendampingan yang sudah Anda lakukan.",
    icon: ClipboardList,
    visual: "list",
  },
  {
    title: "Monitoring Produksi",
    text: "Memantau perkembangan produksi dan hasil usaha petani.",
    icon: Activity,
    visual: "bars",
  },
  {
    title: "Kebutuhan dan Bantuan",
    text: "Mencatat kebutuhan dan permasalahan petani, lalu menghubungkannya dengan layanan yang tersedia.",
    icon: HandHelping,
    visual: "list",
  },
  {
    title: "Insentif dan Penarikan",
    text: "Melihat insentif sesuai ketentuan program dan mengajukan penarikan.",
    icon: Coins,
    visual: "rows",
  },
  {
    title: "AGRI Market",
    text: "Memenuhi kebutuhan petani melalui marketplace GENTANI.",
    icon: ShoppingBasket,
    visual: "tiles",
  },
  {
    title: "Academy",
    text: "Wadah belajar untuk meningkatkan kapasitas pemuda pendamping.",
    icon: GraduationCap,
    visual: "bars",
  },
];

export const joinSteps = {
  headline: "Cara Bergabung",
  steps: [
    { title: "Daftar sebagai Pemuda", text: "Buat pendaftaran melalui formulir IPIT." },
    { title: "Lengkapi Identitas dan Dokumen", text: "Isi data diri dan unggah dokumen yang diminta." },
    { title: "Kirim Pendaftaran", text: "Periksa ringkasan, lalu kirim pendaftaran Anda." },
    { title: "Proses Verifikasi", text: "Admin GENTANI memeriksa data dan dokumen Anda." },
    { title: "Akun Diaktifkan", text: "Pendaftaran yang disetujui akan diaktifkan akunnya." },
    { title: "Mulai Pendampingan Petani", text: "Masuk ke IPIT dan mulai mendampingi petani." },
  ],
};

export const basicTerms = {
  headline: "Ketentuan Dasar",
  items: [
    "Pendaftaran harus menggunakan identitas yang benar.",
    "Calon pemuda wajib melengkapi dokumen yang dipersyaratkan.",
    "Pendaftaran harus melewati proses pemeriksaan.",
    "Pemuda yang telah disetujui dapat mengakses dashboard IPIT.",
    "Pemuda memiliki tanggung jawab menjaga kerahasiaan data petani.",
  ],
  note: "Persyaratan administratif rinci mengikuti ketentuan resmi program dan dapat berubah.",
};

export const ipitCta = {
  headline: "Ambil Peran dalam Membangun Masa Depan Pertanian Indonesia.",
};
