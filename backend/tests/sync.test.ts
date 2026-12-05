// Integrasi NYATA: mesin sinkronisasi offline frontend (03E) + service frontend ↔ backend HTTP sungguhan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, type World } from "./helpers";
import { startApi } from "./http-helper";
import { q } from "../src/db";
import { createActivityService } from "@/services/ipit/activity/activity.service";
import { syncDraft } from "@/features/ipit/activity/offline/sync";
import { createMemoryActivityStore, newDraft } from "@/features/ipit/activity/offline/store";
import { formFromInput } from "@/features/ipit/activity/payload";
import type { ActivityInput } from "@/features/ipit/activity/types";

const realFetch = globalThis.fetch;
type Hook = { token: string; failNext: { match: RegExp; kind: "network" | "401" | "500"; times: number } | null; calls: string[] };
function installFetch(h: Hook) {
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    h.calls.push(`${init.method ?? "GET"} ${String(url).replace(/^https?:\/\/[^/]+/, "")}`);
    const f = h.failNext;
    if (f && f.times > 0 && f.match.test(String(url))) { f.times--; if (f.kind === "network") throw new TypeError("fetch failed"); return new Response(JSON.stringify({ message: f.kind === "401" ? "Sesi berakhir" : "boom" }), { status: f.kind === "401" ? 401 : 500, headers: { "content-type": "application/json" } }); }
    return realFetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${h.token}` } });
  }) as typeof fetch;
}
async function setup() {
  const w: World = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1); const token = await api.as("c1@t.id");
  const hook: Hook = { token, failNext: null, calls: [] }; installFetch(hook);
  const service = createActivityService(api.base); const store = createMemoryActivityStore();
  const input = baseInput(s.f.id, { landParcelId: s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 10 } }) as unknown as ActivityInput;
  const mk = async (seed = 1, over: Partial<ActivityInput> = {}) => {
    const d = newDraft(formFromInput({ ...input, ...over }, s.f.fullName ?? "Petani Uji 1")); const img = await jpeg(seed);
    d.attachments.push({ id: `att-sync-${seed}-0000`, fileName: "foto.jpg", mimeType: "image/jpeg", sizeBytes: img.length, blob: new Blob([new Uint8Array(img)], { type: "image/jpeg" }), addedAt: new Date().toISOString() }); await store.put(d); return d;
  };
  const counts = () => ({ reports: q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_reports")!.n, numbered: q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE report_number IS NOT NULL")!.n, atts: q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n });
  return { w, api, s, hook, service, store, mk, counts, done: async () => { globalThis.fetch = realFetch; await api.close(); } };
}

test("sinkron: draf lokal → server (buat, unggah, kirim) lewat service & kontrak frontend; draf lokal dihapus", async () => {
  const t = await setup();
  try {
    const d = await t.mk(1); const out = await syncDraft(d.draftId, t.store, t.service);
    assert.equal(out.kind, "synced"); if (out.kind !== "synced") return;
    assert.equal(out.report.status, "submitted"); assert.equal(out.report.attachments.length, 1); assert.equal(out.report.attachments[0]!.storage, "server"); assert.match(out.report.reportNumber!, /^LAP-/);
    assert.deepEqual(t.counts(), { reports: 1, numbered: 1, atts: 1 }); assert.equal(await t.store.get(d.draftId), null);
  } finally { await t.done(); }
});
test("gangguan jaringan saat unggah: draf tetap aman, percobaan ulang MELANJUTKAN tanpa laporan/foto/pengiriman ganda", async () => {
  const t = await setup();
  try {
    const d = await t.mk(2); t.hook.failNext = { match: /attachments/, kind: "network", times: 1 };
    const a = await syncDraft(d.draftId, t.store, t.service); assert.equal(a.kind, "failed"); if (a.kind !== "failed") return; assert.equal(a.retryable, true);
    const mid = (await t.store.get(d.draftId))!; assert.equal(mid.sync.state, "error"); assert.ok(mid.sync.reportId, "id laporan server tersimpan"); assert.deepEqual(mid.sync.uploaded, []); assert.equal(t.counts().reports, 1);
    const b = await syncDraft(d.draftId, t.store, t.service); assert.equal(b.kind, "synced");
    assert.deepEqual(t.counts(), { reports: 1, numbered: 1, atts: 1 });
    assert.equal(t.hook.calls.filter((c) => c === "POST /ipit/activity-reports").length, 1, "pembuatan hanya sekali");
  } finally { await t.done(); }
});
test("gagal setelah kirim diterima server (respons hilang): ulang dengan kunci sama → tidak ada pengiriman ganda", async () => {
  const t = await setup();
  try {
    const d = await t.mk(3); const real = globalThis.fetch; let dropped = false;
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => { const r = await real(url, init); if (!dropped && /\/submit$/.test(String(url))) { dropped = true; throw new TypeError("fetch failed (respons hilang)"); } return r; }) as typeof fetch;
    const a = await syncDraft(d.draftId, t.store, t.service); assert.equal(a.kind, "failed"); assert.equal(t.counts().numbered, 1, "server sudah mengirim");
    const b = await syncDraft(d.draftId, t.store, t.service); assert.equal(b.kind, "synced", JSON.stringify(b)); if (b.kind === "synced") assert.equal(b.report.status, "submitted");
    assert.deepEqual(t.counts(), { reports: 1, numbered: 1, atts: 1 });
  } finally { await t.done(); }
});
test("dua sinkronisasi serentak untuk draf yang sama → tetap satu laporan", async () => {
  const t = await setup();
  try { const d = await t.mk(4); await Promise.all([syncDraft(d.draftId, t.store, t.service), syncDraft(d.draftId, t.store, t.service)]); assert.equal(t.counts().reports, 1); assert.equal(t.counts().numbered <= 1, true); assert.equal(t.counts().atts, 1); }
  finally { await t.done(); }
});
test("sesi berakhir (401): status gagal dapat dicoba ulang, draf tidak hilang; setelah login ulang berhasil", async () => {
  const t = await setup();
  try {
    const d = await t.mk(5); t.hook.failNext = { match: /activity-reports$/, kind: "401", times: 1 };
    const a = await syncDraft(d.draftId, t.store, t.service); assert.equal(a.kind, "failed"); if (a.kind === "failed") { assert.match(a.message, /Sesi Anda telah berakhir/); assert.equal(a.retryable, true); }
    assert.ok(await t.store.get(d.draftId)); assert.equal(t.counts().reports, 0);
    assert.equal((await syncDraft(d.draftId, t.store, t.service)).kind, "synced");
  } finally { await t.done(); }
});
test("kesalahan server 5xx: dapat diulang; validasi lokal tidak memanggil server", async () => {
  const t = await setup();
  try {
    const d = await t.mk(6); t.hook.failNext = { match: /activity-reports$/, kind: "500", times: 1 };
    assert.equal((await syncDraft(d.draftId, t.store, t.service)).kind, "failed"); assert.equal((await syncDraft(d.draftId, t.store, t.service)).kind, "synced");
    const bad = newDraft(formFromInput({ ...(baseInput("x") as unknown as ActivityInput), title: "" }, "")); await t.store.put(bad); const before = t.hook.calls.length;
    const inv = await syncDraft(bad.draftId, t.store, t.service); assert.equal(inv.kind, "invalid"); assert.equal(t.hook.calls.length, before);
  } finally { await t.done(); }
});
test("penolakan server (petani bukan tanggung jawab pendamping) → gagal tidak-retryable, tidak ada data tersimpan", async () => {
  const t = await setup();
  try {
    const other = farmerFor(t.w, t.w.c2, 9); const d = newDraft(formFromInput(baseInput(other.f.id, { landParcelId: other.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 10 } }) as unknown as ActivityInput, "x")); const img = await jpeg(7);
    d.attachments.push({ id: "att-sync-rej-0001", fileName: "f.jpg", mimeType: "image/jpeg", sizeBytes: img.length, blob: new Blob([new Uint8Array(img)], { type: "image/jpeg" }), addedAt: "" }); await t.store.put(d);
    const out = await syncDraft(d.draftId, t.store, t.service); assert.equal(out.kind, "failed"); if (out.kind === "failed") assert.equal(out.retryable, false); assert.equal(t.counts().reports, 0);
  } finally { await t.done(); }
});
test("service frontend: pencarian, ringkasan, riwayat, koreksi, dan permintaan koreksi sesuai kontrak (guard bentuk lolos)", async () => {
  const t = await setup();
  try {
    const d = await t.mk(8); const out = await syncDraft(d.draftId, t.store, t.service); assert.equal(out.kind, "synced"); if (out.kind !== "synced") return; const r = out.report;
    const sr = await t.service.search({ query: "", dateFrom: "", dateTo: "", type: "", status: "", farmerId: "", companionId: "", province: "", regency: "", sortKey: "date", sortDir: "desc", page: 1, pageSize: 5 } as never); assert.equal(sr.kind, "ok"); if (sr.kind === "ok") { assert.equal(sr.data.total, 1); assert.equal(sr.data.counts.submitted, 1); }
    const sm = await t.service.summary(null, null); assert.equal(sm.kind, "ok"); if (sm.kind === "ok") assert.equal(sm.data.counts.total, 1);
    const h = await t.service.getHistory(r.id); assert.equal(h.kind, "ok"); if (h.kind === "ok") assert.ok(h.data.some((x) => x.kind === "dikirim"));
    const mine = await t.service.byMe(); assert.equal(mine.kind, "ok"); const byF = await t.service.byFarmer(t.s.f.id); assert.equal(byF.kind, "ok");
    const cr = await t.service.correct(r.id, { changes: { title: "Judul setelah koreksi" }, reason: "Salah ketik judul", expectedVersion: r.version }); assert.equal(cr.kind, "ok"); if (cr.kind === "ok") assert.equal(cr.data.status, "corrected");
    const stale = await t.service.correct(r.id, { changes: { title: "Koreksi dengan versi usang" }, reason: "Uji konflik versi", expectedVersion: r.version }); assert.equal(stale.kind, "rejected"); if (stale.kind === "rejected") { assert.equal(stale.code, "VERSION_CONFLICT"); assert.ok(stale.serverVersion); }
    const nc = await t.service.markNeedsCorrection(r.id, { reason: "Pendamping tidak berhak", expectedVersion: 99 }); assert.equal(nc.kind, "forbidden");
  } finally { await t.done(); }
});
