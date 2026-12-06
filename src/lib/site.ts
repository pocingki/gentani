/**
 * Konfigurasi situs & tautan. Hanya tautan ke halaman yang benar-benar ada.
 * Kontak resmi diisi lewat environment (NEXT_PUBLIC_CONTACT_EMAIL); bila kosong, tautan kontak tidak ditampilkan
 * (tidak ada alamat yang dikarang).
 */
export const site = {
  name: "GENTANI",
  fullName: "Generasi Tani Indonesia Raya",
  title: "GENTANI — Generasi Tani Indonesia Raya",
  description:
    "GENTANI (Generasi Tani Indonesia Raya) adalah gerakan pemberdayaan generasi muda untuk mengambil peran dalam pembangunan sektor pertanian, peternakan, perikanan, dan pengolahan hasil Indonesia.",
  // Domain resmi diisi lewat NEXT_PUBLIC_SITE_URL pada deployment.
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

const CONTACT_EMAIL = (process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "").trim();
/** mailto: kontak resmi GENTANI, atau null bila belum dikonfigurasi. */
export const contactHref: string | null = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(CONTACT_EMAIL) ? `mailto:${CONTACT_EMAIL}` : null;
export const contactEmail: string | null = contactHref ? CONTACT_EMAIL : null;

export const links = {
  // Tautan dalam halaman
  beranda: "#beranda",
  tentang: "#tentang",
  program: "#program",
  bergabung: "#bergabung",
  ipitSection: "#ipit",

  // Portal IPIT
  ipit: "/ipit",
  ipitLogin: "/ipit/login",
  ipitDaftar: "/ipit/register",
  ipitStatus: "/ipit/application-status",
  ipitDashboard: "/ipit/dashboard",
};
