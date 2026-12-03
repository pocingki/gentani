/**
 * Konfigurasi situs & tautan.
 * Semua tautan placeholder dipusatkan di sini supaya mudah diganti
 * ketika fase IPIT / AGRI Market dikerjakan.
 */
export const site = {
  name: "GENTANI",
  fullName: "Generasi Tani Indonesia",
  title: "GENTANI — Generasi Tani Indonesia",
  description:
    "GENTANI (Generasi Tani Indonesia) adalah gerakan pemberdayaan generasi muda untuk mengambil peran dalam pembangunan sektor pertanian, peternakan, perikanan, dan pengolahan hasil Indonesia.",
  // Ganti dengan domain resmi saat sudah tersedia.
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

export const links = {
  // Tautan dalam halaman (aktif sekarang)
  beranda: "#beranda",
  tentang: "#tentang",
  program: "#program",
  kegiatan: "#kegiatan",
  bergabung: "#bergabung",
  ipitSection: "#ipit",
  agriSection: "#agri-market",

  // IPIT Access Portal (Phase 02)
  ipit: "/ipit",
  ipitLogin: "/ipit/login",
  ipitDaftar: "/ipit/register",
  ipitStatus: "/ipit/application-status",
  ipitDashboard: "/ipit/dashboard", // PLACEHOLDER — dibangun pada tahap dashboard

  // PLACEHOLDER — halaman belum dibangun
  agriMarket: "/agri-market",
  agriMitra: "/agri-market",
  kontak: "/kontak",
  privasi: "/kebijakan-privasi",
  syarat: "/syarat-dan-ketentuan",
};
