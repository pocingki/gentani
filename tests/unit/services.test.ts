import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createDashboardService } from "../../src/services/ipit/dashboard/dashboard.service";
import { createSessionService } from "../../src/services/ipit/dashboard/session.service";
import { buildDemoOverview } from "../../src/services/ipit/dashboard/demo-data";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function stub(status: number, body: unknown, calls: string[] = []) {
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return calls;
}
function stubReject() {
  globalThis.fetch = (async () => { throw new TypeError("network"); }) as typeof fetch;
}

test("mode demo: data berlabel demo dan tanpa permintaan jaringan", async () => {
  const calls = stub(500, {});
  const svc = createDashboardService("");
  const r = await svc.getOverview();
  assert.equal(r.kind, "ok");
  if (r.kind === "ok") { assert.equal(r.demo, true); assert.equal(r.data.summary.incentive.amountIdr, null); assert.equal(r.data.landMap.mappedPlots, 0); }
  assert.equal(calls.length, 0);
});

test("data demo tidak memuat nominal, luas, atau koordinat", () => {
  const o = buildDemoOverview(new Date("2026-01-01T00:00:00Z"));
  assert.equal(o.summary.landAreaHa, null);
  assert.equal(JSON.stringify(o).match(/"(lat|lng|latitude|longitude)"/i), null);
});

test("mode nyata: sukses → demo=false dan memanggil endpoint kontrak", async () => {
  const calls = stub(200, buildDemoOverview());
  const r = await createDashboardService("https://api.test").getOverview();
  assert.equal(r.kind, "ok");
  if (r.kind === "ok") assert.equal(r.demo, false);
  assert.deepEqual(calls, ["https://api.test/ipit/dashboard/overview"]);
});

test("mode nyata: 401/403/500/jaringan/format salah TIDAK jatuh ke data demo", async () => {
  const svc = createDashboardService("https://api.test");
  stub(401, {}); assert.equal((await svc.getOverview()).kind, "unauthenticated");
  stub(403, {}); assert.equal((await svc.getOverview()).kind, "forbidden");
  stub(500, {}); assert.equal((await svc.getOverview()).kind, "error");
  stubReject(); assert.equal((await svc.getOverview()).kind, "error");
  stub(200, { foo: 1 }); assert.equal((await svc.getOverview()).kind, "error");
});

test("unread count: demo dan nyata", async () => {
  const d = await createDashboardService("").getUnreadCount();
  assert.equal(d.kind === "ok" && d.data, 2);
  stub(200, { count: 7 });
  const r = await createDashboardService("https://api.test").getUnreadCount();
  assert.equal(r.kind === "ok" && r.data, 7);
  stub(200, { count: "7" });
  assert.equal((await createDashboardService("https://api.test").getUnreadCount()).kind, "error");
});

test("sesi demo: berlabel demo, status simulasi diabaikan di mode nyata", async () => {
  const store = new Map<string, string>();
  (globalThis as any).sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  const demo = createSessionService("");
  let s = await demo.getSession();
  assert.ok(s.kind === "ok" && s.user.demo && s.user.accountStatus === "aktif");
  store.set("ipit.demo.accountStatus", "ditangguhkan");
  s = await demo.getSession();
  assert.ok(s.kind === "ok" && s.user.accountStatus === "ditangguhkan");
  stub(200, { name: "Budi", accountStatus: "aktif" });
  s = await createSessionService("https://api.test").getSession();
  assert.ok(s.kind === "ok" && !s.user.demo && s.user.accountStatus === "aktif");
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
