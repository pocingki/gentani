import { links } from "@/lib/site";

export type NavItem = {
  label: string;
  href: string;
  /** id section untuk penanda navigasi aktif */
  sectionId: string;
};

/**
 * IPIT & AGRI Market sementara menuju section pada landing page.
 * Ganti ke links.ipit / links.agriMarket ketika halamannya tersedia.
 */
export const navItems: NavItem[] = [
  { label: "Beranda", href: links.beranda, sectionId: "beranda" },
  { label: "Tentang Kami", href: links.tentang, sectionId: "tentang" },
  { label: "Program", href: links.program, sectionId: "program" },
  { label: "Kegiatan", href: links.kegiatan, sectionId: "kegiatan" },
  { label: "IPIT", href: links.ipitSection, sectionId: "ipit" },
  { label: "AGRI Market", href: links.agriSection, sectionId: "agri-market" },
];

export const footerNav: { label: string; href: string }[] = [
  { label: "Beranda", href: links.beranda },
  { label: "Tentang Kami", href: links.tentang },
  { label: "Program", href: links.program },
  { label: "Kegiatan", href: links.kegiatan },
  { label: "IPIT", href: links.ipitSection },
  { label: "AGRI Market", href: links.agriSection },
  { label: "Kontak", href: links.kontak },
  { label: "Kebijakan Privasi", href: links.privasi },
  { label: "Syarat dan Ketentuan", href: links.syarat },
];
