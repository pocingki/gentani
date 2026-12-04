import { contactHref, links } from "@/lib/site";

export type NavItem = {
  label: string;
  href: string;
  /** id section untuk penanda navigasi aktif */
  sectionId: string;
};

export const navItems: NavItem[] = [
  { label: "Beranda", href: links.beranda, sectionId: "beranda" },
  { label: "Tentang Kami", href: links.tentang, sectionId: "tentang" },
  { label: "Program", href: links.program, sectionId: "program" },
  { label: "IPIT", href: links.ipitSection, sectionId: "ipit" },
];

export const footerNav: { label: string; href: string }[] = [
  { label: "Beranda", href: links.beranda },
  { label: "Tentang Kami", href: links.tentang },
  { label: "Program", href: links.program },
  { label: "IPIT", href: links.ipitSection },
  { label: "Portal IPIT", href: links.ipit },
  ...(contactHref ? [{ label: "Kontak", href: contactHref }] : []),
];
