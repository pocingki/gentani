import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createDashboardService } from "../../src/services/ipit/dashboard/dashboard.service";
import { createSessionService } from "../../src/services/ipit/dashboard/session.service";
import type { DashboardOverview } from "../../src/features/ipit/dashboard/types";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function stub(status: number, body: unknown, calls: string[] = []) {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${String(url)}`);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return calls;
}
function stubReject() {
  globalThis.fetch = (async () => { throw new TypeError("network"); }) as typeof fetch;
}
/** Bentuk respons server (backend/src/overview.ts) dengan data kosong — bukan data tampilan. */
const emptyOverview: DashboardOverview = {
  summary: { activeFarmers: 0, businessUnits: 0, landPlots: 0, landAreaHa: null, activityReports: 0, incentive: { pendingCount: 0, amountIdr: null } },
  recentFarmers: [], recentActivities: [], notifications: [], landMap: { configured: false, mappedPlots: 0 },
} as DashboardOverview;

test("tanpa alamat server: galat konfigurasi nyata, tanpa permintaan jaringan dan tanpa data pengganti", async () => {
  const calls = stub(200, emptyOverview);
  const r = await createDashboardService("").getOverview();
  assert.equal(r.kind, "error");
  if (r.kind === "error") assert.match(r.message, /belum dikonfigurasi/);
  assert.equal(calls.length, 0);
  const s = await createSessionService("").getSession();
  assert.equal(s.kind, "error");
  const u = await createDashboardService("").getUnreadCount();
  assert.equal(u.kind, "error");
});

test("overview: sukses memanggil endpoint kontrak dan meneruskan data server apa adanya", async () => {
  const calls = stub(200, emptyOverview);
  const r = await createDashboardService("https://api.test").getOverview();
  assert.equal(r.kind, "ok");
  if (r.kind === "ok") assert.deepEqual(r.data, emptyOverview);
  assert.deepEqual(calls, ["GET https://api.test/ipit/dashboard/overview"]);
});

test("overview: 401/403/500/jaringan/format salah tetap galat (tidak menjadi data atau nol palsu)", async () => {
  const svc = createDashboardService("https://api.test");
  stub(401, {}); assert.equal((await svc.getOverview()).kind, "unauthenticated");
  stub(403, {}); assert.equal((await svc.getOverview()).kind, "forbidden");
  stub(500, {}); assert.equal((await svc.getOverview()).kind, "error");
  stubReject(); assert.equal((await svc.getOverview()).kind, "error");
  stub(200, { foo: 1 }); assert.equal((await svc.getOverview()).kind, "error");
});

test("notifikasi: jumlah belum dibaca, daftar berhalaman, tandai dibaca — semua lewat API", async () => {
  const svc = createDashboardService("https://api.test");
  stub(200, { count: 7 }); const c = await svc.getUnreadCount(); assert.equal(c.kind === "ok" && c.data, 7);
  stub(200, { count: "7" }); assert.equal((await svc.getUnreadCount()).kind, "error");
  const list = { items: [{ id: "n1", kind: "review.report-approve", title: "Laporan disahkan", description: "x", link: "/ipit/dashboard/laporan/r1", date: "2026-12-04T00:00:00Z", read: false }], total: 1, page: 1, pageSize: 20, unread: 1 };
  let calls = stub(200, list);
  const l = await svc.listNotifications({ page: 2, unreadOnly: true });
  assert.equal(l.kind, "ok"); assert.equal(calls[0], "GET https://api.test/ipit/notifications?page=2&pageSize=20&unread=1");
  stub(200, { items: [{ id: 1 }], total: 1, unread: 0 }); assert.equal((await svc.listNotifications({ page: 1 })).kind, "error");
  calls = stub(200, { unread: 0 });
  const m = await svc.markRead("n/1"); assert.ok(m.kind === "ok" && m.data.unread === 0); assert.equal(calls[0], "POST https://api.test/ipit/notifications/n%2F1/read");
  calls = stub(200, { unread: 0 }); assert.equal((await svc.markAllRead()).kind, "ok"); assert.equal(calls[0], "POST https://api.test/ipit/notifications/read-all");
  stub(404, { message: "Notifikasi tidak ditemukan." }); assert.equal((await svc.markRead("x")).kind, "error");
});

test("sesi: data akun dari server (nama, email, provinsi, peran)", async () => {
  stub(200, { name: "Budi", email: "budi@x.id", province: "Jawa Barat", accountStatus: "aktif", ipitRole: "reviewer" });
  const s = await createSessionService("https://api.test").getSession();
  assert.ok(s.kind === "ok" && s.user.accountStatus === "aktif" && s.user.email === "budi@x.id" && s.user.province === "Jawa Barat" && s.user.ipitRole === "reviewer");
});

test("sesi nyata: 401/403/500/format salah", async () => {
  const svc = createSessionService("https://api.test");
  stub(401, {}); assert.equal((await svc.getSession()).kind, "unauthenticated");
  stub(403, {}); assert.equal((await svc.getSession()).kind, "forbidden");
  stub(500, {}); assert.equal((await svc.getSession()).kind, "error");
  stub(200, { name: 1 }); assert.equal((await svc.getSession()).kind, "error");
});

test("status akun tak dikenal dari server tetap diteruskan (ditolak oleh gerbang akses)", async () => {
  stub(200, { name: "A", accountStatus: "ghaib" });
  const s = await createSessionService("https://api.test").getSession();
  assert.ok(s.kind === "ok" && (s.user.accountStatus as string) === "ghaib");
});

test("ganti kata sandi: 422 dengan galat isian diteruskan; sukses memanggil endpoint", async () => {
  const svc = createSessionService("https://api.test");
  stub(422, { message: "Kata sandi saat ini tidak sesuai.", fieldErrors: { currentPassword: "Kata sandi saat ini tidak sesuai." } });
  const bad = await svc.changePassword({ currentPassword: "x", newPassword: "y".repeat(12) });
  assert.ok(bad.kind === "invalid" && bad.fieldErrors?.currentPassword);
  const calls = stub(200, { changed: true });
  assert.equal((await svc.changePassword({ currentPassword: "a".repeat(12), newPassword: "b".repeat(12) })).kind, "ok");
  assert.equal(calls[0], "POST https://api.test/ipit/auth/password");
});

test("admin: daftar pengguna dibaca dari { items } server; bentuk salah → galat (bukan crash/daftar kosong palsu)", async () => {
  const { createAdminService } = await import("../../src/services/ipit/admin/admin.service");
  const svc = createAdminService("https://api.test");
  const u = { id: "u1", email: "a@x.id", name: "A", role: "reviewer", province: "P", reviewLimitIdr: null, active: true, createdAt: "2026-12-04T00:00:00Z" };
  stub(200, { items: [u] }); const ok = await svc.users(); assert.ok(ok.kind === "ok" && ok.data.length === 1 && ok.data[0]!.email === "a@x.id");
  stub(200, [u]); assert.equal((await svc.users()).kind, "error");
  stub(200, { items: [{ id: 1 }] }); assert.equal((await svc.users()).kind, "error");
  stub(403, { message: "Tidak berwenang" }); assert.equal((await svc.users()).kind, "forbidden");
  const reg = { items: [], total: 0, page: 1, pageSize: 20 };
  const calls = stub(200, reg); const rg = await svc.registrations(2); assert.ok(rg.kind === "ok" && rg.data.total === 0); assert.equal(calls[0], "GET https://api.test/ipit/registrations?page=2&pageSize=20");
});
