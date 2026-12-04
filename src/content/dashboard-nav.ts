import {
  Bell,
  Activity,
  History,
  Gavel,
  KeyRound,
  ScanSearch,
  Scale,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  MapPinned,
  Smartphone,
  Sprout,
  UserCog,
  UserPlus,
  UsersRound,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * Konfigurasi navigasi dashboard IPIT. Satu sumber untuk sidebar, breadcrumb, judul halaman,
 * dan judul halaman, agar tidak ada daftar rute ganda yang bisa tidak sinkron. Hanya modul yang benar-benar
 * tersambung ke backend yang dimuat di sini; modul tanpa backend tidak ditampilkan.
 */
export const DASHBOARD_BASE = "/ipit/dashboard";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Satu kalimat: untuk apa modul ini. */
  purpose: string;
  /** Hanya tampil untuk peran IPIT ini (menyembunyikan menu saja; server yang memutuskan akses). */
  roles?: readonly string[];
  /** Juga tampil bila backend menyatakan akun ini approver governance aktif (menu saja; server memeriksa ulang setiap aksi). */
  governanceApprover?: boolean;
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
        purpose: "Pemberitahuan dari server: keputusan tinjauan laporan, permintaan koreksi, verifikasi lahan, proposal governance.",
      },
      {
        label: "Profil dan Pengaturan",
        href: `${DASHBOARD_BASE}/profil`,
        icon: UserCog,
        purpose: "Data akun dari server dan penggantian kata sandi.",
      },
    ],
  },
];

/**
 * Menu Tinjauan dan Operasi (IPIT AI Field Operations). Terpisah dari `dashboardNav` agar spesifikasi menu Phase 03A tetap utuh.
 * Hanya tampil bila backend memberi peran IPIT yang berhak (lihat `roles`); server tetap yang memutuskan akses.
 */
export const operationsNav: NavGroup[] = [
  {
    id: "tinjauan",
    label: "Tinjauan dan Operasi",
    items: [
      { label: "Antrean Tinjauan", href: `${DASHBOARD_BASE}/tinjauan`, icon: ScanSearch, purpose: "Laporan yang menunggu tinjauan manusia, dengan penilaian bukti dan risiko.", roles: ["reviewer", "provincial_admin", "super_admin"] },
      { label: "Ledger Reward", href: `${DASHBOARD_BASE}/ledger-reward`, icon: Scale, purpose: "Catatan reward append-only (tanpa pembayaran).", roles: ["youth_companion", "reviewer", "provincial_admin", "super_admin"] },
      { label: "Dasbor Operasi", href: `${DASHBOARD_BASE}/operasi`, icon: Activity, purpose: "Metrik operasional dari basis data.", roles: ["youth_companion", "reviewer", "provincial_admin", "super_admin"] },
      { label: "Jejak Audit", href: `${DASHBOARD_BASE}/jejak-audit`, icon: History, purpose: "Riwayat tindakan yang tidak dapat diubah.", roles: ["super_admin"] },
    ],
  },
];

/**
 * Tata kelola: register keputusan pemilik program (DEC-01..18) dan keamanan akun (MFA).
 * "Keputusan Pemilik" tampil untuk Super Admin (pengusul) dan approver yang DITUNJUK — bukan berdasarkan peran saja.
 */
export const governanceNav: NavGroup[] = [
  {
    id: "tata-kelola",
    label: "Tata Kelola",
    items: [
      { label: "Keputusan Pemilik", href: `${DASHBOARD_BASE}/keputusan`, icon: Gavel, purpose: "Register DEC-01..18: proposal, persetujuan approver yang ditunjuk (MFA), riwayat.", roles: ["super_admin"], governanceApprover: true },
      { label: "Keamanan Akun (MFA)", href: `${DASHBOARD_BASE}/keamanan`, icon: KeyRound, purpose: "Aplikasi autentikator (TOTP) dan kode pemulihan. Wajib untuk approver governance.", roles: ["super_admin", "provincial_admin", "youth_companion", "reviewer"] },
    ],
  },
];
/** Menu tampil untuk pengguna ini? (UX saja; DEFAULT-DENY bila peran tidak dikenal.) */
export function navVisible(i: NavItem, u: { ipitRole?: string; governanceApprover?: boolean }): boolean {
  if (!i.roles) return true;
  if (u.ipitRole !== undefined && i.roles.includes(u.ipitRole)) return true;
  return !!i.governanceApprover && u.governanceApprover === true;
}

/**
 * Uji lapangan (Android D1–D15): alat bukti perangkat. Terpisah dari menu operasi; hanya membaca perangkat, tidak mengirim data.
 */
export const fieldTestNav: NavGroup[] = [
  {
    id: "uji-lapangan",
    label: "Uji Lapangan",
    items: [
      { label: "Pilot Terkendali", href: `${DASHBOARD_BASE}/pilot`, icon: ClipboardCheck, purpose: "Workflow Controlled Pilot: evidence uji nyata, verifikasi pihak kedua, laporan, sign-off. Status dihitung dari evidence.", roles: ["youth_companion", "reviewer", "provincial_admin", "super_admin"] },
      { label: "Diagnostik Perangkat", href: `${DASHBOARD_BASE}/diagnostik-perangkat`, icon: Smartphone, purpose: "Bukti uji lapangan Android D1–D15 (GPS, kamera, penyimpanan lokal, jam). Tidak mengirim data.", roles: ["youth_companion", "reviewer", "provincial_admin", "super_admin"] },
    ],
  },
];

/** Administrasi akun & pendaftaran — hanya Super Admin (server menegakkan users:manage). */
export const adminNav: NavGroup[] = [
  {
    id: "administrasi",
    label: "Administrasi",
    items: [
      { label: "Pengguna", href: `${DASHBOARD_BASE}/pengguna`, icon: UsersRound, purpose: "Akun IPIT: buat, ubah peran/provinsi, nonaktifkan, atur ulang kata sandi.", roles: ["super_admin"] },
      { label: "Pendaftaran Pemuda", href: `${DASHBOARD_BASE}/pendaftaran`, icon: UserPlus, purpose: "Verifikasi pendaftaran pemuda: setujui (akun dibuat otomatis), minta perbaikan, atau tolak.", roles: ["super_admin", "provincial_admin"] },
    ],
  },
];

export const allNavItems: NavItem[] = dashboardNav.flatMap((g) => g.items);

export function findNavItem(pathname: string): { item: NavItem; group: NavGroup } | undefined {
  const clean = pathname.replace(/\/$/, "") || "/";
  for (const group of [...dashboardNav, ...operationsNav, ...governanceNav, ...fieldTestNav, ...adminNav]) {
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
  if (clean.startsWith(`${DASHBOARD_BASE}/pilot/`)) return [{ label: "Pilot Terkendali", href: `${DASHBOARD_BASE}/pilot` }, { label: decodeURIComponent(clean.split("/").pop() ?? "") }];
  if (clean.startsWith(`${DASHBOARD_BASE}/pendaftaran/`)) return [{ label: "Pendaftaran Pemuda", href: `${DASHBOARD_BASE}/pendaftaran` }, { label: "Detail" }];
  if (clean.startsWith(`${DASHBOARD_BASE}/keputusan/`)) return [{ label: "Keputusan Pemilik", href: `${DASHBOARD_BASE}/keputusan` }, { label: decodeURIComponent(clean.split("/").pop() ?? "") }];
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
  if (parent.href === `${DASHBOARD_BASE}/unit-usaha`) {
    if (rest[0] === "tambah") crumbs.push({ label: "Tambah Unit Usaha" });
    else {
      const detail = `${parent.href}/${rest[0]}`;
      if (rest[1] === "edit") { crumbs.push({ label: "Detail", href: detail }); crumbs.push({ label: "Ubah" }); }
      else crumbs.push({ label: "Detail" });
    }
  }
  if (parent.href === `${DASHBOARD_BASE}/laporan`) {
    if (rest[0] === "tambah") crumbs.push({ label: "Tambah Laporan" });
    else {
      const detail = `${parent.href}/${rest[0]}`;
      if (rest[1] === "edit") { crumbs.push({ label: "Detail", href: detail }); crumbs.push({ label: "Ubah atau koreksi" }); }
      else crumbs.push({ label: "Detail" });
    }
  }
  return crumbs;
}
