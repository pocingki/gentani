import {
  Activity,
  Bell,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Globe,
  History,
  House,
  KeyRound,
  MapPinned,
  Scale,
  ScanSearch,
  Smartphone,
  Sprout,
  Store,
  UserCog,
  UserPlus,
  Users,
  UsersRound,
  Contact,
  Gavel,
  Settings,
  Bot,
  type LucideIcon,
} from "lucide-react";

/**
 * Navigasi & akses halaman dashboard IPIT PER PERAN — satu sumber untuk sidebar, beranda per peran,
 * penjaga rute (route guard), breadcrumb, dan judul halaman.
 *
 * Tiga dashboard berbeda:
 *   - Super Admin        → /ipit/dashboard/nasional  (nasional, semua provinsi, akun, audit, MFA, pilot)
 *   - Admin Provinsi     → /ipit/dashboard/provinsi  (provinsinya sendiri: pendamping, petani, verifikasi, rekap)
 *   - Pemuda Pendamping  → /ipit/dashboard/lapangan  (petani dampingan, survei/GPS, laporan, koreksi, draf offline)
 *   (Reviewer, peran pendukung yang sudah ada → antrean tinjauan.)
 *
 * PENTING: ini lapisan UX. Penegakan akses sesungguhnya di server (PERMISSIONS + cakupan wilayah/penugasan di backend);
 * setiap endpoint menolak peran yang tidak berhak walau URL dibuka langsung. Peran dibaca dari sesi server, bukan dari klien.
 * DEFAULT-DENY: peran tidak dikenal / rute tidak terdaftar → ditolak.
 */
export const DASHBOARD_BASE = "/ipit/dashboard";

export type IpitRole = "super_admin" | "provincial_admin" | "youth_companion" | "reviewer";
export const IPIT_ROLES: readonly IpitRole[] = ["super_admin", "provincial_admin", "youth_companion", "reviewer"];

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Satu kalimat: untuk apa modul ini. */
  purpose: string;
};

export type NavGroup = { id: string; label: string; items: NavItem[] };

const B = DASHBOARD_BASE;
const item = (label: string, path: string, icon: LucideIcon, purpose: string): NavItem => ({ label, href: path ? `${B}/${path}` : B, icon, purpose });

/* ───────── Menu per peran ───────── */

const notifikasi = item("Notifikasi", "notifikasi", Bell, "Pemberitahuan dari server: keputusan tinjauan, permintaan koreksi, verifikasi lahan, keputusan pendaftaran.");
const profil = item("Profil dan Pengaturan", "profil", UserCog, "Data akun dari server dan penggantian kata sandi.");
const keamanan = item("Keamanan Akun (MFA)", "keamanan", KeyRound, "Aplikasi autentikator (TOTP) dan kode pemulihan.");
const banding = item("Banding", "banding", Gavel, "Keberatan atas laporan atau reward yang ditolak dan nominal reward; diputus peninjau independen.");
const marketplace = item("Marketplace", "marketplace", Store, "TaniPasar: layanan terpisah untuk memesan jasa dan sarana tani bagi petani dampingan; masuk memakai akun ini.");
const akun: NavGroup = { id: "akun", label: "Akun", items: [notifikasi, keamanan, profil, marketplace] };

export const ROLE_NAV: Record<IpitRole, NavGroup[]> = {
  super_admin: [
    { id: "utama", label: "Nasional", items: [item("Dashboard Nasional", "nasional", Globe, "Statistik & pemantauan nasional per provinsi: petani, pendamping, laporan, verifikasi, reward, akun.")] },
    { id: "pengelolaan", label: "Pengelolaan", items: [
      item("Manajemen Akun", "pengguna", UsersRound, "Akun Admin Provinsi, Pemuda Pendamping, dan Reviewer: buat, ubah peran/provinsi, nonaktifkan, atur ulang kata sandi."),
      item("Pemuda Pendamping", "pendamping", Contact, "Daftar pemuda pendamping seluruh provinsi: status, petani dampingan, laporan, koreksi."),
      item("Pendaftaran Pemuda", "pendaftaran", UserPlus, "Verifikasi pendaftaran pemuda seluruh provinsi."),
    ] },
    { id: "data", label: "Data Lapangan", items: [
      item("Seluruh Petani", "petani", Users, "Petani seluruh provinsi."),
      item("Seluruh Lahan", "lahan", MapPinned, "Lahan seluruh provinsi."),
      item("Unit Usaha", "unit-usaha", Sprout, "Unit usaha & komoditas seluruh provinsi."),
      item("Aktivitas & Laporan", "laporan", ClipboardList, "Laporan aktivitas seluruh provinsi."),
    ] },
    { id: "pengawasan", label: "Verifikasi & Pengawasan", items: [
      item("Verifikasi & Koreksi", "tinjauan", ScanSearch, "Antrean tinjauan laporan, permintaan koreksi, dan eskalasi."),
      item("Monitoring Reward", "ledger-reward", Scale, "Ledger reward append-only seluruh provinsi (tanpa pembayaran)."),
      item("Pengaturan Reward", "pengaturan-reward", Settings, "Nominal reward pendamping: laporan aktivitas, pendaftaran petani, pengukuran lahan, unit usaha."),
      item("Pengaturan AI", "pengaturan-ai", Bot, "Alamat API, API key, dan model untuk AI teks dan AI gambar."),
      banding,
      item("Rekap Operasional", "operasi", Activity, "Metrik operasional nasional dari basis data."),
      item("Jejak Audit", "jejak-audit", History, "Riwayat tindakan yang tidak dapat diubah."),
    ] },
    { id: "kesiapan", label: "Kesiapan Operasional", items: [
      item("Pilot Terkendali", "pilot", ClipboardCheck, "Validasi staging, kesiapan infrastruktur, evidence uji, verifikasi pihak kedua, sign-off operasional."),
      item("Uji Perangkat", "diagnostik-perangkat", Smartphone, "Bukti uji perangkat Android D1–D15 (GPS, kamera, penyimpanan lokal, jam)."),
    ] },
    akun,
  ],
  provincial_admin: [
    { id: "utama", label: "Provinsi", items: [item("Dashboard Provinsi", "provinsi", Building2, "Statistik provinsi Anda: petani, lahan, unit usaha, laporan, verifikasi, pendamping.")] },
    { id: "pendamping", label: "Pendamping", items: [
      item("Pemuda Pendamping", "pendamping", Contact, "Daftar pemuda pendamping di provinsi Anda: status, petani dampingan, laporan, koreksi."),
      item("Pendaftaran Pemuda", "pendaftaran", UserPlus, "Verifikasi pendaftaran pemuda di provinsi Anda."),
    ] },
    { id: "data", label: "Data Provinsi", items: [
      item("Petani", "petani", Users, "Petani di provinsi Anda."),
      item("Lahan", "lahan", MapPinned, "Lahan di provinsi Anda."),
      item("Unit Usaha", "unit-usaha", Sprout, "Unit usaha & komoditas di provinsi Anda."),
      item("Aktivitas & Laporan", "laporan", ClipboardList, "Laporan aktivitas di provinsi Anda."),
    ] },
    { id: "verifikasi", label: "Verifikasi & Rekap", items: [
      item("Verifikasi & Koreksi", "tinjauan", ScanSearch, "Antrean tinjauan laporan dan permintaan koreksi di provinsi Anda."),
      item("Reward Provinsi", "ledger-reward", Scale, "Ledger reward di provinsi Anda (tanpa pembayaran)."),
      banding,
      item("Rekap Provinsi", "operasi", Activity, "Rekap operasional provinsi Anda dari basis data."),
    ] },
    akun,
  ],
  youth_companion: [
    { id: "utama", label: "Lapangan", items: [item("Beranda Lapangan", "lapangan", House, "Tugas lapangan Anda: petani dampingan, survei/GPS, laporan, koreksi, draf offline.")] },
    { id: "pendampingan", label: "Pendampingan", items: [
      item("Petani Dampingan", "petani", Users, "Petani yang ditugaskan kepada Anda dan status pendataannya."),
      item("Lahan & Survei GPS", "lahan", MapPinned, "Lahan petani dampingan, pengukuran GPS, dan status survei."),
      item("Unit Usaha & Komoditas", "unit-usaha", Sprout, "Unit usaha dan komoditas petani dampingan."),
      item("Laporan Aktivitas", "laporan", ClipboardList, "Laporan aktivitas, unggah bukti, status verifikasi & koreksi, draf offline."),
      item("Reward Saya", "ledger-reward", Scale, "Catatan reward milik Anda (tanpa pembayaran)."),
      banding,
    ] },
    akun,
  ],
  reviewer: [
    { id: "tinjauan", label: "Tinjauan", items: [
      item("Antrean Tinjauan", "tinjauan", ScanSearch, "Laporan yang menunggu tinjauan manusia, dengan penilaian bukti dan risiko."),
      item("Petani", "petani", Users, "Petani dalam wilayah tinjauan Anda."),
      item("Lahan", "lahan", MapPinned, "Lahan dalam wilayah tinjauan Anda."),
      item("Laporan Aktivitas", "laporan", ClipboardList, "Laporan aktivitas dalam wilayah tinjauan Anda."),
      item("Ledger Reward", "ledger-reward", Scale, "Ledger reward dalam wilayah Anda (tanpa pembayaran)."),
      banding,
      item("Rekap Operasional", "operasi", Activity, "Metrik operasional wilayah Anda."),
    ] },
    akun,
  ],
};

const asRole = (r: string | undefined): IpitRole | undefined => IPIT_ROLES.find((x) => x === r);

/** Menu untuk peran dari sesi server. Peran tidak dikenal → hanya profil (default-deny). */
export function navFor(role: string | undefined): NavGroup[] {
  const r = asRole(role);
  return r ? ROLE_NAV[r] : [{ id: "akun", label: "Akun", items: [profil] }];
}

/** Beranda tiap peran (tujuan setelah login & dari /ipit/dashboard). */
export const ROLE_HOME: Record<IpitRole, string> = {
  super_admin: `${B}/nasional`,
  provincial_admin: `${B}/provinsi`,
  youth_companion: `${B}/lapangan`,
  reviewer: `${B}/tinjauan`,
};
export function homeFor(role: string | undefined): string {
  const r = asRole(role);
  return r ? ROLE_HOME[r] : `${B}/profil`;
}

/* ───────── Akses halaman (route guard) ───────── */

const SA: IpitRole[] = ["super_admin"];
const ADMINS: IpitRole[] = ["super_admin", "provincial_admin"];
const ALL: IpitRole[] = [...IPIT_ROLES];
const seg = (p: string) => `^${B}/${p}(?:/.*)?$`;
const WRITERS: IpitRole[] = ["super_admin", "provincial_admin", "youth_companion"];

/**
 * Aturan akses halaman — DIBACA BERURUTAN, aturan pertama yang cocok menang; tidak cocok = DITOLAK.
 * Selaras dengan izin server (backend/src/auth.ts PERMISSIONS):
 *   - Pilot Terkendali, uji perangkat, manajemen akun, jejak audit, dasbor nasional: hanya Super Admin.
 *   - Dasbor provinsi: Admin Provinsi (Super Admin dapat membuka dengan memilih provinsi).
 *   - Daftar pendamping & verifikasi pendaftaran: Super Admin + Admin Provinsi.
 *   - Tinjauan & rekap operasional: Super Admin, Admin Provinsi, Reviewer (bukan pendamping).
 *   - Menulis laporan aktivitas (tambah/ubah): hanya Pemuda Pendamping (report:write).
 */
export const ROUTE_RULES: { pattern: RegExp; roles: readonly IpitRole[] }[] = [
  { pattern: new RegExp(`^${B}$`), roles: ALL },
  { pattern: new RegExp(seg("nasional")), roles: SA },
  { pattern: new RegExp(seg("provinsi")), roles: ADMINS },
  { pattern: new RegExp(seg("lapangan")), roles: ["youth_companion"] },
  { pattern: new RegExp(seg("pengguna")), roles: SA },
  { pattern: new RegExp(seg("jejak-audit")), roles: SA },
  { pattern: new RegExp(seg("pilot")), roles: SA },
  { pattern: new RegExp(seg("diagnostik-perangkat")), roles: SA },
  { pattern: new RegExp(seg("pendamping")), roles: ADMINS },
  { pattern: new RegExp(seg("pendaftaran")), roles: ADMINS },
  { pattern: new RegExp(seg("tinjauan")), roles: ["super_admin", "provincial_admin", "reviewer"] },
  { pattern: new RegExp(seg("operasi")), roles: ["super_admin", "provincial_admin", "reviewer"] },
  { pattern: new RegExp(`^${B}/laporan/(?:tambah|[^/]+/edit)$`), roles: ["youth_companion"] },
  { pattern: new RegExp(seg("laporan")), roles: ALL },
  { pattern: new RegExp(seg("ledger-reward")), roles: ALL },
  { pattern: new RegExp(seg("pengaturan-reward")), roles: SA },
  { pattern: new RegExp(seg("pengaturan-ai")), roles: SA },
  { pattern: new RegExp(seg("banding")), roles: ALL },
  { pattern: new RegExp(`^${B}/(?:petani|lahan)/(?:tambah|[^/]+/(?:edit|ukur))$`), roles: WRITERS },
  { pattern: new RegExp(seg("petani")), roles: ALL },
  { pattern: new RegExp(seg("lahan")), roles: ALL },
  { pattern: new RegExp(seg("unit-usaha")), roles: WRITERS },
  { pattern: new RegExp(seg("notifikasi")), roles: ALL },
  { pattern: new RegExp(seg("keamanan")), roles: ALL },
  { pattern: new RegExp(seg("profil")), roles: ALL },
  { pattern: new RegExp(seg("marketplace")), roles: ALL },
];

/** Boleh membuka halaman ini? DEFAULT-DENY (peran tak dikenal atau rute tak terdaftar). Profil selalu terbuka untuk sesi aktif. */
export function canAccessRoute(pathname: string, role: string | undefined): boolean {
  const clean = pathname.replace(/\/$/, "") || "/";
  const r = asRole(role);
  if (!r) return clean === `${B}/profil`;
  const rule = ROUTE_RULES.find((x) => x.pattern.test(clean));
  return !!rule && rule.roles.includes(r);
}

/* ───────── Judul, breadcrumb, menu aktif ───────── */

/** Seluruh item menu (gabungan semua peran; label pertama yang ditemukan per href). */
export const allNavItems: NavItem[] = (() => {
  const seen = new Map<string, NavItem>();
  for (const r of IPIT_ROLES) for (const g of ROLE_NAV[r]) for (const i of g.items) if (!seen.has(i.href)) seen.set(i.href, i);
  return [...seen.values()];
})();

/** Item menu untuk path; bila peran diberikan, label mengikuti menu peran tersebut. */
export function findNavItem(pathname: string, role?: string): { item: NavItem; group: NavGroup } | undefined {
  const clean = pathname.replace(/\/$/, "") || "/";
  const groups = asRole(role) ? navFor(role) : IPIT_ROLES.flatMap((r) => ROLE_NAV[r]);
  for (const group of groups) for (const it of group.items) if (clean === it.href) return { item: it, group };
  return undefined;
}

export function isActive(pathname: string, href: string): boolean {
  const clean = pathname.replace(/\/$/, "") || "/";
  return href === DASHBOARD_BASE ? clean === href : clean === href || clean.startsWith(href + "/");
}

/** Rantai breadcrumb termasuk sub-rute (mis. Data Petani > Tambah / Detail / Ubah). */
export function crumbsFor(pathname: string, role?: string): { label: string; href?: string }[] {
  const clean = pathname.replace(/\/$/, "") || "/";
  const exact = findNavItem(clean, role);
  if (exact) return [{ label: exact.item.label }];
  if (clean === DASHBOARD_BASE) return [{ label: "Dashboard" }];
  if (clean.startsWith(`${B}/pilot/`)) return [{ label: "Pilot Terkendali", href: `${B}/pilot` }, { label: decodeURIComponent(clean.split("/").pop() ?? "") }];
  if (clean.startsWith(`${B}/pendaftaran/`)) return [{ label: "Pendaftaran Pemuda", href: `${B}/pendaftaran` }, { label: "Detail" }];
  if (clean.startsWith(`${B}/tinjauan/`)) return [{ label: findNavItem(`${B}/tinjauan`, role)?.item.label ?? "Antrean Tinjauan", href: `${B}/tinjauan` }, { label: "Detail" }];
  const items = asRole(role) ? navFor(role).flatMap((g) => g.items) : allNavItems;
  const parent = items.find((i) => i.href !== DASHBOARD_BASE && clean.startsWith(i.href + "/"));
  if (!parent) return [];
  const rest = clean.slice(parent.href.length + 1).split("/");
  const crumbs: { label: string; href?: string }[] = [{ label: parent.label, href: parent.href }];
  const sub = (labels: Record<string, string>, add: string) => {
    if (rest[0] === "tambah") { crumbs.push({ label: add }); return; }
    const detail = `${parent.href}/${rest[0]}`;
    if (rest[1] && labels[rest[1]]) { crumbs.push({ label: "Detail", href: detail }); crumbs.push({ label: labels[rest[1]]! }); }
    else crumbs.push({ label: "Detail" });
  };
  if (parent.href === `${B}/petani`) sub({ edit: "Ubah" }, "Tambah Petani");
  if (parent.href === `${B}/lahan`) sub({ edit: "Ubah", peta: "Peta", ukur: "Ukur GPS" }, "Tambah Lahan");
  if (parent.href === `${B}/unit-usaha`) sub({ edit: "Ubah" }, "Tambah Unit Usaha");
  if (parent.href === `${B}/laporan`) sub({ edit: "Ubah atau koreksi" }, "Tambah Laporan");
  return crumbs;
}
