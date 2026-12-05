// Integrasi NYATA: service frontend (aktivitas, lahan, unit usaha, petani, dashboard/notifikasi) ↔ backend HTTP sungguhan.
// Menggantikan uji yang dulu berjalan terhadap store demo di browser — aturan kini hanya ditegakkan server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, type World } from "./helpers";
import { startApi } from "./http-helper";
import { createActivityService } from "@/services/ipit/activity/activity.service";
import { createDashboardService } from "@/services/ipit/dashboard/dashboard.service";
import { createBusinessService } from "@/services/ipit/business/business.service";
import type { ActivityCreateInput, ActivityReport } from "@/features/ipit/activity/types";

const realFetch = globalThis.fetch;
function as(token: string) {
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => realFetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` } })) as typeof fetch;
}
async function setup() {
  const w: World = await makeWorld(); const api = await startApi(w);
  const s = farmerFor(w, w.c1, 1); const other = farmerFor(w, w.c2, 2);
  const tokens = { c1: await api.as("c1@t.id"), c2: await api.as("c2@t.id"), rv: await api.as("rv@t.id") };
  as(tokens.c1);
  const svc = createActivityService(api.base);
  const input = (o: Partial<ActivityCreateInput> = {}) => ({ ...(baseInput(s.f.id) as unknown as ActivityCreateInput), submit: false, ...o });
  return { w, api, s, other, tokens, svc, input, done: async () => { globalThis.fetch = realFetch; await api.close(); } };
}
const ok = <T>(r: { kind: string }): T => { assert.equal(r.kind, "ok", JSON.stringify(r)); return (r as unknown as { data: T }).data; };
const code = (r: { kind: string; code?: string }) => (r.kind === "rejected" ? r.code : r.kind);

test("aktivitas: relasi & hak pendamping ditegakkan server dengan kode spesifik", async () => {
  const t = await setup();
  try {
    const r = ok<ActivityReport>(await t.svc.create(t.input({ landParcelId: t.s.land.id, businessUnitId: t.s.unit.id, commodityId: t.s.com.id, cycleId: t.s.cyc.id }), "rel-ok"));
    assert.equal(r.status, "draft"); assert.equal(r.reportNumber, null); assert.equal(r.version, 1); assert.equal(r.commodityName, "Padi");
    // service memetakan 4xx menjadi status non-ok dengan pesan server; kode server diverifikasi langsung pada respons HTTP yang sama
    const rel = async (o: Partial<ActivityCreateInput>, k: string) => {
      const viaSvc = await t.svc.create(t.input(o), `svc-${k}`); assert.notEqual(viaSvc.kind, "ok", k);
      assert.ok("message" in viaSvc ? viaSvc.message.length > 0 : viaSvc.kind === "forbidden", k);
      const raw = await t.api.call("POST", "/ipit/activity-reports", { token: t.tokens.c1, body: t.input(o), headers: { "Idempotency-Key": `raw-${k}` } });
      return raw.json?.code as string;
    };
    assert.ok(["COMPANION_NOT_AUTHORIZED", "FARMER_INVALID"].includes(await rel({ farmerId: t.other.f.id }, "other")));
    assert.equal(await rel({ farmerId: "tidak-ada" }, "ghost"), "FARMER_INVALID");
    assert.equal(await rel({ landParcelId: t.other.land.id }, "land"), "LAND_INVALID");
    assert.equal(await rel({ businessUnitId: t.other.unit.id }, "unit"), "UNIT_INVALID");
    assert.equal(await rel({ businessUnitId: t.s.unit.id, commodityId: t.other.com.id }, "com"), "COMMODITY_INVALID");
    assert.equal(await rel({ businessUnitId: t.s.unit.id, commodityId: t.s.com.id, cycleId: t.other.cyc.id }, "cyc"), "CYCLE_INVALID");
    assert.equal((await t.svc.create(t.input({ date: "2027-01-01" }), "v1")).kind, "invalid");
    assert.equal((await t.svc.create(t.input({ startTime: "10:00", endTime: "09:00" }), "v2")).kind, "invalid");
  } finally { await t.done(); }
});

test("aktivitas: draf → ubah → kirim (nomor resmi) → koreksi wajib alasan → riwayat; idempoten; konflik versi; lampiran terkunci setelah kirim", async () => {
  const t = await setup();
  try {
    const a = ok<ActivityReport>(await t.svc.create(t.input(), "same")); const b = ok<ActivityReport>(await t.svc.create(t.input(), "same"));
    assert.equal(a.id, b.id, "kunci idempotensi sama tidak menggandakan");
    const upd = ok<ActivityReport>(await t.svc.update(a.id, { changes: { title: "Judul diperbarui draf" }, expectedVersion: 1 })); assert.equal(upd.version, 2);
    const stale = await t.svc.update(a.id, { changes: { title: "Perubahan basi" }, expectedVersion: 1 });
    assert.ok(stale.kind === "rejected" && stale.code === "VERSION_CONFLICT" && stale.serverVersion === 2);
    const img = await jpeg(11);
    const up = ok<ActivityReport>(await t.svc.uploadAttachment(a.id, { id: "att-fs-0000001", fileName: "foto.jpg", mimeType: "image/jpeg", sizeBytes: img.length, blob: new Blob([new Uint8Array(img)], { type: "image/jpeg" }) }));
    assert.equal(up.attachments.length, 1); assert.equal(up.attachments[0]!.storage, "server");
    const bad = await t.svc.uploadAttachment(a.id, { id: "att-fs-0000002", fileName: "a.exe", mimeType: "application/x-msdownload", sizeBytes: 3, blob: new Blob(["MZx"]) });
    assert.ok(bad.kind === "invalid" || code(bad) === "ATTACHMENT_INVALID", JSON.stringify(bad));
    const sub = ok<ActivityReport>(await t.svc.submit(a.id, { expectedVersion: up.version }, "same:s"));
    assert.equal(sub.status, "submitted"); assert.match(sub.reportNumber ?? "", /^LAP-/);
    const again = ok<ActivityReport>(await t.svc.submit(a.id, { expectedVersion: up.version }, "same:s")); assert.equal(again.reportNumber, sub.reportNumber);
    assert.equal(code(await t.svc.update(a.id, { changes: { title: "Ubah diam-diam" }, expectedVersion: sub.version })), "INVALID_TRANSITION");
    assert.equal(code(await t.svc.removeAttachment(a.id, "att-fs-0000001")), "ATTACHMENT_LOCKED");
    assert.equal((await t.svc.correct(a.id, { changes: { title: "Judul koreksi laporan" }, reason: " ", expectedVersion: sub.version })).kind, "invalid");
    const cor = ok<ActivityReport>(await t.svc.correct(a.id, { changes: { title: "Judul koreksi laporan" }, reason: "Salah ketik judul", expectedVersion: sub.version }));
    assert.equal(cor.status, "corrected"); assert.equal(cor.reportNumber, sub.reportNumber);
    const h = ok<{ kind: string; reason: string | null }[]>(await t.svc.getHistory(a.id));
    assert.equal(h[0]!.kind, "dikoreksi"); assert.equal(h[0]!.reason, "Salah ketik judul"); assert.ok(h.some((x) => x.kind === "dikirim") && h.some((x) => x.kind === "dibuat"));
    // pendamping lain tidak dapat membaca/mengubah
    as(t.tokens.c2);
    const g = await t.svc.get(a.id); assert.ok(g.kind === "forbidden" || g.kind === "error", JSON.stringify(g));
  } finally { await t.done(); }
});

test("dashboard & notifikasi: permintaan koreksi reviewer membuat notifikasi nyata untuk pendamping; hanya pemilik yang dapat menandai", async () => {
  const t = await setup();
  try {
    const dash = createDashboardService(t.api.base);
    const ov0 = ok<{ notifications: unknown[]; summary: { activityReports: number } }>(await dash.getOverview());
    assert.equal(ov0.notifications.length, 0); assert.equal(ov0.summary.activityReports, 0);
    const a = ok<ActivityReport>(await t.svc.create(t.input(), "n1"));
    const img = await jpeg(12);
    const up = ok<ActivityReport>(await t.svc.uploadAttachment(a.id, { id: "att-fs-0000009", fileName: "foto.jpg", mimeType: "image/jpeg", sizeBytes: img.length, blob: new Blob([new Uint8Array(img)], { type: "image/jpeg" }) }));
    const sub = ok<ActivityReport>(await t.svc.submit(a.id, { expectedVersion: up.version }, "n1:s"));
    as(t.tokens.rv);
    ok(await t.svc.markNeedsCorrection(a.id, { reason: "Foto kurang jelas, mohon ulang", expectedVersion: sub.version }));
    as(t.tokens.c1);
    const cnt = await dash.getUnreadCount(); assert.ok(cnt.kind === "ok" && cnt.data === 1, JSON.stringify(cnt));
    const list = ok<{ items: { id: string; link: string | null; read: boolean }[]; unread: number }>(await dash.listNotifications({ page: 1 }));
    assert.equal(list.items.length, 1); assert.equal(list.items[0]!.read, false); assert.equal(list.items[0]!.link, `/ipit/dashboard/laporan/${a.id}`);
    const ov = ok<{ notifications: unknown[]; summary: { activityReports: number } }>(await dash.getOverview());
    assert.equal(ov.notifications.length, 1); assert.equal(ov.summary.activityReports, 1);
    as(t.tokens.c2);
    assert.equal((await dash.markRead(list.items[0]!.id)).kind, "error", "bukan pemilik → 404");
    assert.equal(ok<{ items: unknown[] }>(await dash.listNotifications({ page: 1 })).items.length, 0);
    as(t.tokens.c1);
    const m = ok<{ unread: number }>(await dash.markRead(list.items[0]!.id)); assert.equal(m.unread, 0);
    const unreadOnly = ok<{ items: unknown[] }>(await dash.listNotifications({ page: 1, unreadOnly: true })); assert.equal(unreadOnly.items.length, 0);
  } finally { await t.done(); }
});

test("unit usaha: data dari server; pendamping lain ditolak; tanpa alamat server → galat, bukan data", async () => {
  const t = await setup();
  try {
    const bs = createBusinessService(t.api.base);
    const g = await bs.get(t.s.unit.id); assert.equal(g.kind, "ok", JSON.stringify(g));
    as(t.tokens.c2);
    const x = await bs.get(t.s.unit.id); assert.notEqual(x.kind, "ok");
    const none = await createBusinessService("").get(t.s.unit.id); assert.equal(none.kind, "error");
  } finally { await t.done(); }
});

test("offline: konflik versi dari server → draf lokal berstatus conflict, tidak dicoba ulang otomatis, tidak hilang", async () => {
  const t = await setup();
  try {
    const { createMemoryActivityStore, newDraft } = await import("@/features/ipit/activity/offline/store");
    const { syncDraft } = await import("@/features/ipit/activity/offline/sync");
    const { formFromInput } = await import("@/features/ipit/activity/payload");
    const store = createMemoryActivityStore();
    const d = newDraft(formFromInput(t.input({ landParcelId: t.s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 10 } }) as never, "Petani Uji 1")); const img = await jpeg(41);
    d.attachments.push({ id: "att-conflict-0001", fileName: "foto.jpg", mimeType: "image/jpeg", sizeBytes: img.length, blob: new Blob([new Uint8Array(img)], { type: "image/jpeg" }), addedAt: new Date().toISOString(), capture: { lat: -6.9, lng: 107.6, accuracyM: 10, capturedAt: new Date().toISOString() } }); await store.put(d);
    const failSubmit = new Proxy(t.svc, { get(o, p, r) { return p === "submit" ? async () => ({ kind: "error", message: "Tidak dapat terhubung ke server." } as const) : Reflect.get(o, p, r); } }) as typeof t.svc;
    const first = await syncDraft(d.draftId, store, failSubmit); assert.equal(first.kind, "failed");
    const saved = (await store.get(d.draftId))!; assert.ok(saved.sync.reportId);
    const v0 = saved.sync.reportVersion ?? 1; // unggah foto menaikkan versi
    ok(await t.svc.update(saved.sync.reportId!, { changes: { title: "Diubah dari perangkat lain" }, expectedVersion: v0 }));
    const stale = new Proxy(t.svc, { get(o, p, r) { return p === "get" ? async (id: string) => { const g = await t.svc.get(id); return g.kind === "ok" ? { ...g, data: { ...g.data, version: 1 } } : g; } : Reflect.get(o, p, r); } }) as typeof t.svc;
    await store.put({ ...saved, values: { ...saved.values, description: "Deskripsi lokal berbeda dari server, cukup panjang untuk valid." } });
    const out = await syncDraft(d.draftId, store, stale);
    assert.equal(out.kind, "failed");
    if (out.kind === "failed") { assert.equal(out.conflict, true); assert.equal(out.retryable, false); assert.equal(out.draft.sync.state, "conflict"); assert.equal(out.draft.sync.serverVersion, v0 + 1); }
    assert.ok(await store.get(d.draftId));
  } finally { await t.done(); }
});
