import {
  Bell,
  ClipboardList,
  GraduationCap,
  HandHelping,
  LayoutDashboard,
  MapPinned,
  Sprout,
  Store,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/**
 * Konfigurasi navigasi dashboard IPIT. Satu sumber untuk sidebar, breadcrumb, judul halaman,
 * dan halaman placeholder, agar tidak ada daftar rute ganda yang bisa tidak sinkron.
 */
export const DASHBOARD_BASE = "/ipit/dashboard";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Satu kalimat: untuk apa modul ini (dipakai di halaman placeholder). */
  purpose: string;
};

export type NavGroup = { id: string; label: string; items: NavItem[] };

export const dashboardNav: NavGroup[] = [
  {
    id: "utama",
    label: "Utama",
    items: [
      {
        label: "Dashboard",
        href: DASHBOARD_BASE,
        icon: LayoutDashboard,
        purpose: "Ringkasan kegiatan pendampingan Anda.",
      },
    ],
  },
  {
    id: "pendampingan",
    label: "Pendampingan",
    items: [
      {
        label: "Data Petani",
        href: `${DASHBOARD_BASE}/petani`,
        icon: Users,
        purpose: "Daftar dan profil petani yang Anda dampingi.",
      },
      {
        label: "Pemetaan Lahan",
        href: `${DASHBOARD_BASE}/lahan`,
        icon: MapPinned,
        purpose: "Peta dan data lahan petani dampingan.",
      },
      {
        label: "Unit Usaha",
        href: `${DASHBOARD_BASE}/unit-usaha`,
        icon: Sprout,
        purpose: "Unit usaha pertanian yang dikembangkan bersama petani.",
      },
      {
        label: "Laporan Aktivitas",
        href: `${DASHBOARD_BASE}/laporan`,
        icon: ClipboardList,
        purpose: "Laporan kegiatan pendampingan.",
      },
      {
        label: "Kebutuhan dan Bantuan",
        href: `${DASHBOARD_BASE}/kebutuhan`,
        icon: HandHelping,
        purpose: "Kebutuhan petani dan bantuan yang diajukan atau diterima.",
      },
    ],
  },
  {
    id: "pengembangan",
    label: "Pengembangan",
    items: [
      {
        label: "AGRI Market",
        href: `${DASHBOARD_BASE}/market`,
        icon: Store,
        purpose: "Akses ke pasar AGRI untuk hasil tani dan kebutuhan usaha.",
      },
      {
        label: "Academy",
        href: `${DASHBOARD_BASE}/academy`,
        icon: GraduationCap,
        purpose: "Materi pembelajaran untuk pemuda pendamping.",
      },
    ],
  },
  {
    id: "keuangan",
    label: "Keuangan",
    items: [
      {
        label: "Insentif dan Penarikan",
        href: `${DASHBOARD_BASE}/insentif`,
        icon: Wallet,
        purpose: "Informasi insentif dan permintaan penarikan.",
      },
    ],
  },
  {
    id: "lainnya",
    label: "Lainnya",
    items: [
      {
        label: "Notifikasi",
        href: `${DASHBOARD_BASE}/notifikasi`,
        icon: Bell,
        purpose: "Pemberitahuan terkait akun dan kegiatan Anda.",
      },
      {
        label: "Profil dan Pengaturan",
        href: `${DASHBOARD_BASE}/profil`,
        icon: UserCog,
        purpose: "Data profil dan pengaturan akun Anda.",
      },
    ],
  },
];

export const allNavItems: NavItem[] = dashboardNav.flatMap((g) => g.items);

export function findNavItem(pathname: string): { item: NavItem; group: NavGroup } | undefined {
  const clean = pathname.replace(/\/$/, "") || "/";
  for (const group of dashboardNav) {
    for (const item of group.items) {
      if (clean === item.href) return { item, group };
    }
  }
  return undefined;
}

export function isActive(pathname: string, href: string): boolean {
  const clean = pathname.replace(/\/$/, "") || "/";
  return href === DASHBOARD_BASE ? clean === href : clean === href || clean.startsWith(href + "/");
}

/** Rantai breadcrumb termasuk sub-rute (mis. Data Petani > Tambah / Detail / Ubah). */
export function crumbsFor(pathname: string): { label: string; href?: string }[] {
  const clean = pathname.replace(/\/$/, "") || "/";
  const exact = findNavItem(clean);
  if (exact) return clean === DASHBOARD_BASE ? [{ label: "Dashboard" }] : [{ label: exact.item.label }];
  const parent = allNavItems.find((i) => i.href !== DASHBOARD_BASE && clean.startsWith(i.href + "/"));
  if (!parent) return [];
  const rest = clean.slice(parent.href.length + 1).split("/");
  const crumbs: { label: string; href?: string }[] = [{ label: parent.label, href: parent.href }];
  if (parent.href === `${DASHBOARD_BASE}/petani`) {
    if (rest[0] === "tambah") crumbs.push({ label: "Tambah Petani" });
    else {
      const detail = `${parent.href}/${rest[0]}`;
      if (rest[1] === "edit") { crumbs.push({ label: "Detail", href: detail }); crumbs.push({ label: "Ubah" }); }
      else crumbs.push({ label: "Detail" });
    }
  }
  if (parent.href === `${DASHBOARD_BASE}/lahan`) {
    if (rest[0] === "tambah") crumbs.push({ label: "Tambah Lahan" });
    else {
      const detail = `${parent.href}/${rest[0]}`;
      const sub: Record<string, string> = { edit: "Ubah", peta: "Peta", ukur: "Ukur GPS" };
      if (rest[1] && sub[rest[1]]) { crumbs.push({ label: "Detail", href: detail }); crumbs.push({ label: sub[rest[1]] }); }
      else crumbs.push({ label: "Detail" });
    }
  }
  return crumbs;
}
