// Menu, beranda, dan akses halaman PER PERAN (Super Admin / Admin Provinsi / Pemuda Pendamping / Reviewer).
// UX klien; penegakan sebenarnya di server (backend/tests/role-dashboards.test.ts & http.test.ts RBAC).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { IPIT_ROLES, ROLE_NAV, allNavItems, canAccessRoute, crumbsFor, findNavItem, homeFor, isActive, navFor } from "../../src/content/dashboard-nav";

const B = "/ipit/dashboard";
const hrefs = (r: string | undefined) => navFor(r).flatMap((g) => g.items).map((i) => i.href);
const labels = (r: string) => navFor(r).flatMap((g) => g.items).map((i) => i.label);

test("ROLE-HOME: tiap peran punya dashboard sendiri; /ipit/dashboard mengarahkan sesuai peran sesi; tidak ada dashboard generik", () => {
  assert.equal(homeFor("super_admin"), `${B}/nasional`);
  assert.equal(homeFor("provincial_admin"), `${B}/provinsi`);
  assert.equal(homeFor("youth_companion"), `${B}/lapangan`);
  assert.equal(homeFor("reviewer"), `${B}/tinjauan`);
  assert.equal(homeFor(undefined), `${B}/profil`, "peran tak dikenal → hanya profil");
  assert.equal(homeFor("admin"), `${B}/profil`, "nilai sembarang dari klien tidak dikenali");
  for (const r of IPIT_ROLES) { assert.equal(hrefs(r)[0], homeFor(r), `${r}: menu pertama = beranda`); assert.equal(canAccessRoute(homeFor(r), r), true, r); }
  const page = readFileSync(`src/app${B}/page.tsx`, "utf8");
  assert.match(page, /RoleHomeRedirect/); assert.doesNotMatch(page, /OverviewView/);
  assert.match(readFileSync("src/components/dashboard/home/RoleHomeRedirect.tsx", "utf8"), /useSession\(\)[\s\S]*homeFor\(user\.ipitRole\)/, "peran dari sesi server");
  for (const p of ["nasional", "provinsi", "lapangan", "pendamping"]) assert.ok(existsSync(`src/app${B}/${p}/page.tsx`), p);
});

test("ROLE-MENU Super Admin: nasional, manajemen akun, pendamping, data seluruh provinsi, verifikasi, reward, audit, MFA, pilot & uji perangkat", () => {
  const h = hrefs("super_admin");
  for (const p of ["nasional", "pengguna", "pendamping", "pendaftaran", "petani", "lahan", "unit-usaha", "laporan", "tinjauan", "ledger-reward", "operasi", "jejak-audit", "pilot", "diagnostik-perangkat", "keamanan", "notifikasi", "profil"]) assert.ok(h.includes(`${B}/${p}`), p);
  assert.ok(!h.includes(`${B}/lapangan`) && !h.includes(`${B}/provinsi`));
});

test("ROLE-MENU Admin Provinsi: provinsi, pendamping, data provinsi, verifikasi, rekap — TANPA nasional/akun/audit/pilot/uji perangkat", () => {
  const h = hrefs("provincial_admin");
  for (const p of ["provinsi", "pendamping", "pendaftaran", "petani", "lahan", "unit-usaha", "laporan", "tinjauan", "ledger-reward", "operasi"]) assert.ok(h.includes(`${B}/${p}`), p);
  for (const p of ["nasional", "pengguna", "jejak-audit", "pilot", "diagnostik-perangkat", "lapangan"]) { assert.ok(!h.includes(`${B}/${p}`), p); assert.equal(canAccessRoute(`${B}/${p}`, "provincial_admin"), false, p); }
  assert.ok(labels("provincial_admin").includes("Dashboard Provinsi"));
});

test("ROLE-MENU Pemuda Pendamping: lapangan, petani dampingan, lahan & GPS, unit usaha, laporan, reward sendiri — TANPA fitur admin", () => {
  const h = hrefs("youth_companion");
  assert.deepEqual(h, [`${B}/lapangan`, `${B}/petani`, `${B}/lahan`, `${B}/unit-usaha`, `${B}/laporan`, `${B}/ledger-reward`, `${B}/banding`, `${B}/notifikasi`, `${B}/keamanan`, `${B}/profil`, `${B}/marketplace`]);
  for (const p of ["nasional", "provinsi", "pengguna", "pendamping", "pendaftaran", "tinjauan", "operasi", "jejak-audit", "pilot", "diagnostik-perangkat"]) assert.equal(canAccessRoute(`${B}/${p}`, "youth_companion"), false, p);
  assert.ok(labels("youth_companion").includes("Petani Dampingan") && labels("youth_companion").includes("Reward Saya"));
});

test("ROUTE-GUARD: akses URL langsung ditolak sesuai peran; default-deny untuk peran/rute tak dikenal; sub-rute ikut aturan induk", () => {
  // Super-Admin-only
  for (const p of ["nasional", "pengguna", "jejak-audit", "pilot", "pilot/S-01", "diagnostik-perangkat"]) {
    assert.equal(canAccessRoute(`${B}/${p}`, "super_admin"), true, p);
    for (const r of ["provincial_admin", "youth_companion", "reviewer"]) assert.equal(canAccessRoute(`${B}/${p}`, r), false, `${r} ${p}`);
  }
  // Admin (SA + PA)
  for (const p of ["provinsi", "pendamping", "pendaftaran", "pendaftaran/abc"]) for (const [r, ok] of [["super_admin", true], ["provincial_admin", true], ["youth_companion", false], ["reviewer", false]] as const) assert.equal(canAccessRoute(`${B}/${p}`, r), ok, `${r} ${p}`);
  // Lapangan: hanya pendamping
  for (const [r, ok] of [["youth_companion", true], ["super_admin", false], ["provincial_admin", false], ["reviewer", false]] as const) assert.equal(canAccessRoute(`${B}/lapangan`, r), ok, r);
  // Menulis laporan: hanya pendamping; membaca: semua peran
  assert.equal(canAccessRoute(`${B}/laporan/tambah`, "youth_companion"), true);
  for (const r of ["super_admin", "provincial_admin", "reviewer"]) { assert.equal(canAccessRoute(`${B}/laporan/tambah`, r), false, r); assert.equal(canAccessRoute(`${B}/laporan/x1/edit`, r), false, r); assert.equal(canAccessRoute(`${B}/laporan/x1`, r), true, r); }
  assert.equal(canAccessRoute(`${B}/petani/tambah`, "reviewer"), false); assert.equal(canAccessRoute(`${B}/petani/f1`, "reviewer"), true);
  // Default-deny
  assert.equal(canAccessRoute(`${B}/tidak-terdaftar`, "super_admin"), false);
  assert.equal(canAccessRoute(`${B}/petani`, undefined), false); assert.equal(canAccessRoute(`${B}/profil`, undefined), true);
  assert.equal(canAccessRoute(`${B}/pilot`, "SUPER_ADMIN"), false, "peran dimanipulasi tidak dikenali");
  // Shell menerapkan penjaga sebelum merender halaman
  const shell = readFileSync("src/components/dashboard/shell/DashboardRoot.tsx", "utf8");
  assert.match(shell, /canAccessRoute\(pathname, user\.ipitRole\) \? children : <RouteDenied/);
});

test("ROLE-MENU konsisten: setiap item menu punya halaman, lolos penjaga rute untuk perannya, dan dikenali breadcrumb", () => {
  for (const r of IPIT_ROLES) for (const g of ROLE_NAV[r]) for (const i of g.items) {
    assert.ok(existsSync(`src/app${i.href}/page.tsx`), i.href);
    assert.equal(canAccessRoute(i.href, r), true, `${r} ${i.href}`);
    assert.equal(findNavItem(i.href, r)?.item.label, i.label);
  }
  assert.equal(allNavItems.length, 23, "halaman unik di semua menu peran (+ Pengaturan Reward, Banding — 2026-12-05; + Pengaturan AI — 2026-12-06; + Marketplace TaniPasar — 2026-12-27)");
  assert.match(readFileSync("src/components/dashboard/shell/Sidebar.tsx", "utf8"), /navFor\(user\.ipitRole\)/);
  for (const gone of ["AGRI Market", "Academy", "Kebutuhan dan Bantuan", "Insentif dan Penarikan"]) assert.ok(!allNavItems.some((i) => i.label === gone), gone);
});

test("rute aktif & breadcrumb per peran", () => {
  assert.equal(isActive(`${B}/petani`, `${B}/petani`), true);
  assert.equal(isActive(`${B}/petani/`, `${B}/petani`), true);
  assert.equal(isActive(`${B}/petani`, B), false);
  assert.deepEqual(crumbsFor(`${B}/petani/f1/edit`, "youth_companion").map((c) => c.label), ["Petani Dampingan", "Detail", "Ubah"]);
  assert.deepEqual(crumbsFor(`${B}/petani/f1`, "super_admin").map((c) => c.label), ["Seluruh Petani", "Detail"]);
  assert.deepEqual(crumbsFor(`${B}/lahan/l1/ukur`, "youth_companion").map((c) => c.label), ["Lahan & Survei GPS", "Detail", "Ukur GPS"]);
  assert.deepEqual(crumbsFor(`${B}/tinjauan/r1`, "provincial_admin").map((c) => c.label), ["Verifikasi & Koreksi", "Detail"]);
});

test("ROLE-UI: dashboard per peran memanggil endpoint perannya sendiri; tanpa data dummy/demo", () => {
  const src = (f: string) => readFileSync(`src/components/dashboard/home/${f}.tsx`, "utf8");
  assert.match(src("NationalDashboard"), /getNational\(\)/);
  assert.match(src("ProvinceDashboard"), /getProvince\(province\)/);
  assert.match(src("ProvinceDashboard"), /const province = isSa \? requested : undefined/, "Admin Provinsi tidak mengirim parameter provinsi");
  assert.match(src("FieldDashboard"), /getField\(\)/);
  assert.match(src("CompanionsView"), /listCompanions\(\)/);
  for (const f of ["NationalDashboard", "ProvinceDashboard", "FieldDashboard", "CompanionsView", "shared", "CompanionTable"]) assert.doesNotMatch(src(f), /dummy|lorem|sample|mock|Math\.random/i, f);
  assert.doesNotMatch(src("FieldDashboard"), /pilot|pengguna|jejak-audit|operasi/, "tanpa tautan fitur admin di beranda lapangan");
  assert.doesNotMatch(src("ProvinceDashboard"), /\/pilot|\/pengguna|\/jejak-audit/, "tanpa tautan fitur Super Admin di dasbor provinsi");
});
