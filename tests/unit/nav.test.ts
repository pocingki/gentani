import { test } from "node:test";
import assert from "node:assert/strict";
import { allNavItems, dashboardNav, findNavItem, isActive } from "../../src/content/dashboard-nav";
import { existsSync } from "node:fs";

test("grup dan label sesuai spesifikasi", () => {
  assert.deepEqual(dashboardNav.map((g) => g.label), ["Utama", "Pendampingan", "Pengembangan", "Keuangan", "Lainnya"]);
  assert.equal(allNavItems.length, 11);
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
