import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createReviewService } from "../../src/services/ipit/review/review.service";
import { canAccessRoute, findNavItem, navFor } from "../../src/content/dashboard-nav";

const realFetch = globalThis.fetch;
function mockFetch(status: number, body: unknown, spy?: (url: string, init: RequestInit) => void) {
  globalThis.fetch = (async (url: string, init: RequestInit) => { spy?.(String(url), init); return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }); }) as typeof fetch;
}
test.afterEach(() => { globalThis.fetch = realFetch; });

test("tanpa URL backend: tidak ada data palsu, hasil 'unconfigured' dan tanpa permintaan jaringan", async () => {
  let called = false; globalThis.fetch = (async () => { called = true; return new Response("{}"); }) as typeof fetch;
  const s = createReviewService("");
  for (const r of [await s.queue({}), await s.detail("x"), await s.ledger({}), await s.dashboard(), await s.audit({}), await s.decideReport("x", "approve", "alasan ok", 1)]) assert.equal(r.kind, "unconfigured");
  assert.equal(called, false);
});
test("mutasi mengirim header CSRF, kredensial, dan badan sesuai kontrak backend", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  mockFetch(200, { ok: true }, (url, init) => { seen = { url, init }; });
  const r = await createReviewService("https://api.example.test").decideReport("rep 1", "request-correction", "Foto buram", 4);
  assert.equal(r.kind, "ok"); assert.ok(seen);
  const { url, init } = seen as unknown as { url: string; init: RequestInit };
  assert.equal(url, "https://api.example.test/ipit/review/reports/rep%201/decision");
  assert.equal(init.method, "POST"); assert.equal(init.credentials, "include");
  assert.equal((init.headers as Record<string, string>)["X-IPIT-CSRF"], "1");
  assert.deepEqual(JSON.parse(String(init.body)), { action: "request-correction", reason: "Foto buram", expectedVersion: 4 });
});
test("pemetaan galat: 401/403/409/500/jaringan", async () => {
  const s = createReviewService("https://api.example.test");
  mockFetch(401, { code: "UNAUTHENTICATED", message: "x" }); assert.equal((await s.dashboard()).kind, "unauthenticated");
  mockFetch(403, { code: "FORBIDDEN", message: "Peran tidak cukup" }); assert.deepEqual(await s.queue({}), { kind: "forbidden", message: "Peran tidak cukup" });
  mockFetch(409, { code: "VERSION_CONFLICT", message: "Laporan sudah berubah" }); assert.deepEqual(await s.decideReport("a", "approve", "alasan ok", 1), { kind: "rejected", code: "VERSION_CONFLICT", message: "Laporan sudah berubah" });
  mockFetch(500, { message: "boom internal detail" }); const e = await s.ledger({}); assert.equal(e.kind, "error"); assert.ok(!JSON.stringify(e).includes("boom"), "detail server tidak bocor ke UI");
  globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch; assert.equal((await s.audit({})).kind, "error");
});
test("kueri antrean/ledger hanya memuat filter yang diisi", async () => {
  const urls: string[] = []; mockFetch(200, { items: [] }, (u) => urls.push(u));
  const s = createReviewService("https://api.example.test"); await s.queue({ status: "", risk: "high", page: 2 }); await s.ledger({ status: "on-hold" });
  assert.deepEqual(urls, ["https://api.example.test/ipit/review/queue?risk=high&page=2", "https://api.example.test/ipit/rewards/ledger?status=on-hold"]);
});
test("menu operasi: tiap item punya halaman, dibatasi peran, dan dikenali breadcrumb", () => {
  const B = "/ipit/dashboard";
  for (const p of ["tinjauan", "ledger-reward", "operasi", "jejak-audit"]) { assert.ok(existsSync(`src/app${B}/${p}/page.tsx`), p); assert.ok(findNavItem(`${B}/${p}`, "super_admin"), p); }
  assert.ok(existsSync("src/app/ipit/dashboard/tinjauan/[id]/page.tsx"));
  const hrefs = (r: string) => navFor(r).flatMap((g) => g.items).map((i) => i.href);
  for (const r of ["provincial_admin", "reviewer", "youth_companion"]) assert.ok(!hrefs(r).includes(`${B}/jejak-audit`), `${r} tanpa audit`);
  for (const p of ["tinjauan", "operasi", "jejak-audit"]) { assert.ok(!hrefs("youth_companion").includes(`${B}/${p}`), p); assert.equal(canAccessRoute(`${B}/${p}`, "youth_companion"), false, p); }
});
