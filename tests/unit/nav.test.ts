import { test } from "node:test";
import assert from "node:assert/strict";
import { adminNav, allNavItems, dashboardNav, findNavItem, isActive } from "../../src/content/dashboard-nav";
import { existsSync } from "node:fs";

test("grup dan label sesuai spesifikasi", () => {
  assert.deepEqual(dashboardNav.map((g) => g.label), ["Utama", "Pendampingan", "Lainnya"]);
  assert.equal(allNavItems.length, 7);
  // modul tanpa backend (AGRI Market, Academy, Kebutuhan, Insentif) tidak ditampilkan
  for (const gone of ["AGRI Market", "Academy", "Kebutuhan dan Bantuan", "Insentif dan Penarikan"]) assert.ok(!allNavItems.some((i) => i.label === gone), gone);
  assert.deepEqual(adminNav.flatMap((g) => g.items).map((i) => i.label), ["Pengguna", "Pendaftaran Pemuda"]);
  // Pengguna: Super Admin saja. Pendaftaran Pemuda: Super Admin + Admin Provinsi (keputusan pemilik 2026-12-04; cakupan provinsi ditegakkan server).
  const roles = Object.fromEntries(adminNav.flatMap((g) => g.items).map((i) => [i.label, i.roles]));
  assert.deepEqual(roles, { Pengguna: ["super_admin"], "Pendaftaran Pemuda": ["super_admin", "provincial_admin"] });
  for (const i of adminNav.flatMap((g) => g.items)) assert.ok(existsSync(`src/app${i.href}/page.tsx`), i.href);
});
test("setiap item punya halaman", () => {
  for (const i of allNavItems) {
    const rel = i.href.replace("/ipit/dashboard", "");
    assert.ok(existsSync(`src/app/ipit/dashboard${rel}/page.tsx`), i.href);
  }
});
test("rute aktif: dashboard hanya cocok persis", () => {
  assert.equal(isActive("/ipit/dashboard", "/ipit/dashboard"), true);
  assert.equal(isActive("/ipit/dashboard/petani", "/ipit/dashboard"), false);
  assert.equal(isActive("/ipit/dashboard/petani", "/ipit/dashboard/petani"), true);
  assert.equal(isActive("/ipit/dashboard/petani/", "/ipit/dashboard/petani"), true);
  assert.equal(findNavItem("/ipit/dashboard/lahan")?.item.label, "Pemetaan Lahan");
});
