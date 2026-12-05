import { test } from "node:test";
import { todayIso } from "../../src/lib/field-date";
import assert from "node:assert/strict";
import { activityTypes, getActivityType } from "../../src/config/activity";
import { createActivityService, isReport } from "../../src/services/ipit/activity";
import { applyActivitySearch } from "../../src/features/ipit/activity/query";
import { canAddAttachment, canArchive, canMarkNeedsCorrection, canRemoveAttachment, canSubmit, canTransition, editModeOf, isImportantChange, normalizeRelations, visibleRelations } from "../../src/features/ipit/activity/rules";
import {
  buildActivityInput, checkRelations, emptyActivityForm, firstInvalidActivityStep, validateActivityAll, validateActivityDetail, validateActivityIdentity, validateActivityReason,
  validateActivityRelations, validateAttachmentFile, validateDocumentation, validateDraftMinimum,
} from "../../src/features/ipit/activity/validation";
import { diffReport, formFromReport } from "../../src/features/ipit/activity/payload";
import { createMemoryActivityStore, newDraft } from "../../src/features/ipit/activity/offline/store";
import { signatureOf, syncDraft } from "../../src/features/ipit/activity/offline/sync";
import type { ActivityCreateInput, ActivityFormValues, ActivityReport, ActivitySearchParams } from "../../src/features/ipit/activity/types";
import type { BusinessUnit } from "../../src/features/ipit/business/types";

const now = new Date("2026-12-01T10:00:00Z");
const ME = { id: "c1", name: "Pendamping A" };
const OTHER = { id: "c2", name: "Pendamping B" };
const FARMERS = {
  fa: { id: "fa", fullName: "Petani A", nationalFarmerId: "N-1", activeCompanion: ME },
  fb: { id: "fb", fullName: "Petani B", nationalFarmerId: null, activeCompanion: OTHER },
  fc: { id: "fc", fullName: "Petani C", nationalFarmerId: null, activeCompanion: null },
} as Record<string, { id: string; fullName: string; nationalFarmerId: string | null; activeCompanion: { id: string; name: string } | null }>;
const LANDS: Record<string, { id: string; name: string; farmerId: string }> = { la1: { id: "la1", name: "Lahan 1", farmerId: "fa" }, lb1: { id: "lb1", name: "Lahan B", farmerId: "fb" } };
const unit = (id: string, farmerId: string): BusinessUnit => ({
  id, farmerId, farmerName: "x", farmerNationalId: null, name: `Unit ${id}`, description: "", sector: "pertanian", businessType: "Budidaya", startYear: 2020, operationalStatus: "aktif",
  location: { provinceName: "P", regencyName: "K", districtName: "", villageName: "", address: "" }, coordinates: null, infrastructure: { inputs: "", infrastructure: "", equipment: "", conditionNotes: "" },
  productionCapacity: null, productionCapacityUnit: "", notes: "", lands: [],
  commodities: [{ id: "cm1", businessUnitId: id, name: "Padi", category: "tanaman-pangan", variety: "", productionUnit: "kg", notes: "", createdAt: "", updatedAt: "" }, { id: "cm2", businessUnitId: id, name: "Jagung", category: "tanaman-pangan", variety: "", productionUnit: "kg", notes: "", createdAt: "", updatedAt: "" }],
  cycles: [{ id: "cy1", businessUnitId: id, commodityId: "cm1", label: "Musim 1", startDate: "2026-01-01", estimatedEndDate: null, actualEndDate: null, quantity: null, unit: "", status: "berjalan", targetProduction: null, targetUnit: "", notes: "", createdAt: "", updatedAt: "" }],
  createdBy: "x", createdAt: "", updatedBy: "x", updatedAt: "", version: 1,
});
const UNITS: Record<string, BusinessUnit> = { ua: unit("ua", "fa"), ub: unit("ub", "fb") };
const sp = (o: Partial<ActivitySearchParams> = {}): ActivitySearchParams => ({ query: "", dateFrom: "", dateTo: "", type: "", status: "", farmerId: "", companionId: "", province: "", regency: "", sortKey: "date", sortDir: "desc", page: 1, pageSize: 50, ...o });
const input = (o: Partial<ActivityCreateInput> = {}): ActivityCreateInput => ({
  farmerId: "fa", type: "pendampingan-budidaya", date: "2026-11-30", startTime: "08:00", endTime: "10:00", title: "Pendampingan budidaya padi", description: "Memeriksa pertumbuhan tanaman dan memberi arahan perawatan.",
  provinceName: "P1", regencyName: "K1", landParcelId: null, businessUnitId: null, commodityId: null, cycleId: null, coordinates: null, outcome: "", followUp: "", submit: false, ...o,
});
const form = (o: Partial<ActivityFormValues> = {}): ActivityFormValues => ({ ...emptyActivityForm, farmerId: "fa", farmerName: "Petani A", type: "pendampingan-budidaya", date: "2026-11-30", title: "Pendampingan budidaya padi", description: "Memeriksa pertumbuhan tanaman dan memberi arahan perawatan.", provinceName: "P1", regencyName: "K1", ...o });

test("tipe aktivitas: dari config, unik, tipe tak dikenal ditolak, relasi per tipe", () => {
  assert.ok(activityTypes.length >= 20);
  assert.equal(new Set(activityTypes.map((t) => t.value)).size, activityTypes.length);
  assert.ok(getActivityType("panen") && !getActivityType("tidak-ada"));
  assert.equal(validateActivityIdentity(form({ type: "" }), now).type, "Pilih tipe aktivitas.");
  assert.match(validateActivityIdentity(form({ type: "ngawur" }), now).type, /tidak dikenali/);
  assert.deepEqual(visibleRelations("koordinasi-kelompok"), []);
  assert.ok(visibleRelations("panen").includes("unit"));
  const n = normalizeRelations({ type: "koordinasi-kelompok", landParcelId: "l", businessUnitId: "u", commodityId: "c", cycleId: "y" });
  assert.deepEqual([n.landParcelId, n.businessUnitId, n.commodityId, n.cycleId], [null, null, null, null]);
});

test("tidak semua aktivitas butuh lahan atau unit usaha", () => {
  assert.deepEqual(validateActivityRelations(form({ type: "pelatihan-edukasi" })), {});
  assert.deepEqual(validateActivityRelations(form({ type: "koordinasi-kelompok" })), {});
  assert.match(validateActivityRelations(form({ type: "persiapan-lahan" })).landParcelId, /wajib/);
  assert.match(validateActivityRelations(form({ type: "pencatatan-produksi" })).businessUnitId, /wajib/);
  assert.deepEqual(validateActivityRelations(form({ type: "pencatatan-produksi", businessUnitId: "ua" }), false), {});
});

test("BUKTI LAPANGAN: aktivitas di lahan wajib lahan; GPS wajib; minimal 1 foto kamera (server memakai ev=false + pemeriksaan sendiri)", () => {
  assert.match(validateActivityRelations(form({ type: "pencatatan-produksi", businessUnitId: "ua" })).landParcelId, /lahan/);
  assert.deepEqual(validateActivityRelations(form({ type: "pelatihan-edukasi" })), {}, "pelatihan tidak di lahan");
  assert.match(validateActivityDetail(form({ lat: "", lng: "" })).lat, /Lokasi GPS wajib/);
  assert.equal(validateActivityDetail(form({ lat: "", lng: "" }), false).lat, undefined);
  assert.match(validateDocumentation("pemupukan", 0).attachments, /kamera aplikasi/);
  assert.deepEqual(validateDocumentation("pemupukan", 1), {});
  assert.deepEqual(validateDocumentation("pemupukan", 0, false), {});
});

test("validasi tanggal dan waktu", () => {
  assert.match(validateActivityIdentity(form({ date: "" }), now).date, /wajib/);
  assert.match(validateActivityIdentity(form({ date: "2026-02-30" }), now).date, /tidak valid/);
  assert.match(validateActivityIdentity(form({ date: "2026-12-02" }), now).date, /masa depan/);
  assert.deepEqual(validateActivityIdentity(form({ date: "2026-12-01" }), now), {});
  assert.match(validateActivityIdentity(form({ startTime: "25:00" }), now).startTime, /tidak valid/);
  assert.match(validateActivityIdentity(form({ startTime: "10:00", endTime: "09:59" }), now).endTime, /sebelum jam mulai/);
  assert.deepEqual(validateActivityIdentity(form({ startTime: "10:00", endTime: "10:00" }), now), {});
  assert.match(validateActivityIdentity(form({ endTime: "10:00" }), now).startTime, /jam mulai/i);
  assert.deepEqual(validateActivityIdentity(form({ startTime: "", endTime: "" }), now), {});
});

test("judul, deskripsi, lokasi, GPS", () => {
  assert.match(validateActivityIdentity(form({ title: "abc" }), now).title, /minimal/);
  assert.match(validateActivityDetail(form({ description: "pendek" })).description, /minimal/);
  assert.match(validateActivityDetail(form({ provinceName: "" })).provinceName, /wajib/);
  assert.match(validateActivityDetail(form({ lat: "91", lng: "100" })).lat, /-90/);
  assert.match(validateActivityDetail(form({ lat: "1" })).lng, /bujur/i);
  assert.deepEqual(validateActivityDetail(form({ lat: "-7.5", lng: "110,3" })), {});
  assert.equal(buildActivityInput(form({ lat: "-7,5", lng: "110.3", accuracyM: "12" })).coordinates?.lat, -7.5);
});

test("relasi: farmer, lahan, unit, komoditas, siklus (fungsi murni)", () => {
  const ua = UNITS.ua;
  const ctx = { farmerId: "fa", landChecked: true, landOwnerId: "fa", unit: ua, unitChecked: true };
  assert.equal(checkRelations({ landParcelId: "la1", businessUnitId: "ua", commodityId: "cm1", cycleId: "cy1" }, ctx), null);
  assert.equal(checkRelations({ landParcelId: "lb1", businessUnitId: null, commodityId: null, cycleId: null }, { ...ctx, landOwnerId: "fb" })?.code, "LAND_INVALID");
  assert.equal(checkRelations({ landParcelId: "x", businessUnitId: null, commodityId: null, cycleId: null }, { ...ctx, landOwnerId: null })?.code, "LAND_INVALID");
  assert.equal(checkRelations({ landParcelId: null, businessUnitId: "ub", commodityId: null, cycleId: null }, { ...ctx, unit: UNITS.ub })?.code, "UNIT_INVALID");
  assert.equal(checkRelations({ landParcelId: null, businessUnitId: "ua", commodityId: "cmX", cycleId: null }, ctx)?.code, "COMMODITY_INVALID");
  assert.equal(checkRelations({ landParcelId: null, businessUnitId: null, commodityId: "cm1", cycleId: null }, { ...ctx, unit: null, unitChecked: false })?.code, "COMMODITY_INVALID");
  assert.equal(checkRelations({ landParcelId: null, businessUnitId: "ua", commodityId: "cm2", cycleId: "cy1" }, ctx)?.code, "CYCLE_INVALID");
  assert.equal(checkRelations({ landParcelId: null, businessUnitId: "ua", commodityId: null, cycleId: "cy1" }, ctx)?.code, "CYCLE_INVALID");
});




test("status: aturan transisi satu tempat", () => {
  assert.ok(canSubmit("draft") && !canSubmit("submitted"));
  assert.equal(editModeOf("draft"), "draft"); assert.equal(editModeOf("submitted"), "correction"); assert.equal(editModeOf("archived"), null);
  assert.ok(canMarkNeedsCorrection("submitted") && !canMarkNeedsCorrection("draft") && !canMarkNeedsCorrection("archived"));
  assert.ok(canArchive("corrected") && !canArchive("draft") && !canArchive("archived"));
  assert.ok(canTransition("draft", "submitted") && !canTransition("draft", "corrected") && !canTransition("archived", "corrected") && canTransition("needs-correction", "corrected"));
  assert.ok(canRemoveAttachment("draft") && !canRemoveAttachment("submitted"));
  assert.ok(canAddAttachment("submitted") && !canAddAttachment("archived"));
  assert.ok(isImportantChange({ type: "panen" }) && isImportantChange({ businessUnitId: null }) && !isImportantChange({ title: "x" }));
});


test("dokumentasi wajib menurut tipe (aturan yang sama dipakai server)", () => {
  assert.match(validateDocumentation("panen", 0, false).attachments, /wajib/);
  assert.deepEqual(validateDocumentation("panen", 1, false), {});
  assert.deepEqual(validateDocumentation("pemupukan", 0, false), {});
});




test("lampiran: tipe, ukuran, jumlah divalidasi sebelum unggah", async () => {
  assert.match(validateAttachmentFile({ name: "a.exe", type: "application/x-msdownload", size: 10 }, 0)!, /tidak didukung/);
  assert.match(validateAttachmentFile({ name: "a.jpg", type: "image/jpeg", size: 9 * 1024 * 1024 }, 0)!, /melebihi/);
  assert.match(validateAttachmentFile({ name: "a.jpg", type: "image/jpeg", size: 0 }, 0)!, /kosong/);
  assert.match(validateAttachmentFile({ name: "a.jpg", type: "image/jpeg", size: 10 }, 8)!, /Maksimal/);
  assert.equal(validateAttachmentFile({ name: "a.pdf", type: "application/pdf", size: 10 }, 0), null);
});

/** Fikstur UJI (hanya di berkas tes; tidak pernah dimuat aplikasi). */
const report = (o: Partial<ActivityReport> = {}): ActivityReport => ({
  id: "r1", reportNumber: null, farmerId: "fa", farmerName: "Petani A", farmerNationalId: "N-1", companion: ME, type: "pendampingan-budidaya", date: "2026-11-30", startTime: "08:00", endTime: "10:00",
  title: "Pendampingan budidaya padi", description: "Memeriksa pertumbuhan tanaman dan memberi arahan perawatan.", provinceName: "P1", regencyName: "K1", landParcelId: null, landName: null,
  businessUnitId: null, businessUnitName: null, commodityId: null, commodityName: null, cycleId: null, cycleLabel: null, attachments: [], coordinates: null, outcome: "", followUp: "",
  status: "draft", createdAt: "2026-11-30T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z", submittedAt: null, submittedBy: null, version: 1, ...o,
} as ActivityReport);
const ROWS: ActivityReport[] = [
  report({ id: "r1", date: "2026-11-30", status: "draft" }),
  report({ id: "r2", date: "2026-11-28", status: "submitted", reportNumber: "LAP-1", type: "pemupukan" }),
  report({ id: "r3", date: "2026-11-26", status: "corrected", reportNumber: "LAP-2", farmerId: "fb", farmerName: "Petani B", farmerNationalId: null, companion: OTHER, provinceName: "P2" }),
  report({ id: "r4", date: "2026-11-22", status: "needs-correction", reportNumber: "LAP-3", companion: OTHER, type: "pemupukan" }),
  report({ id: "r5", date: "2026-11-18", status: "archived", reportNumber: "LAP-4", farmerId: "fb", farmerName: "Petani B", farmerNationalId: null, companion: OTHER }),
];
test("query: cari, filter, urut, paginasi, hitungan status (fungsi referensi perilaku server)", () => {
  const q = (o: Partial<ActivitySearchParams>) => applyActivitySearch(ROWS, sp(o));
  assert.equal(q({}).total, 5);
  assert.equal(q({ query: "N-1" }).total, q({ farmerId: "fa" }).total);
  assert.equal(q({ query: "LAP-3" }).total, 1);
  assert.equal(q({ query: "Pendamping B" }).total, 3);
  assert.equal(q({ query: "tidak-ada-sama-sekali" }).total, 0);
  assert.ok(q({ type: "pemupukan" }).items.every((i) => i.type === "pemupukan"));
  assert.equal(q({ status: "draft" }).total, 1);
  assert.equal(q({ companionId: "c2" }).total, 3);
  const lim = q({ dateFrom: "2026-11-25", dateTo: "2026-11-30" });
  assert.equal(lim.total, 3); assert.ok(lim.items.every((i) => i.date >= "2026-11-25" && i.date <= "2026-11-30"));
  const p1 = q({ pageSize: 2, page: 1 }), p3 = q({ pageSize: 2, page: 3 }), p9 = q({ pageSize: 2, page: 9 });
  assert.equal(p1.items.length, 2); assert.equal(p3.items.length, 1); assert.equal(p9.page, 3);
  const asc = q({ sortKey: "date", sortDir: "asc" }).items.map((i) => i.date);
  assert.deepEqual(asc, [...asc].sort());
  assert.equal(q({}).counts.total, 5); assert.equal(q({ status: "archived" }).counts.archived, 1);
  assert.ok(q({}).facets.companions.length === 2 && q({}).facets.provinces.length === 2);
});



test("payload: diff laporan hanya field berubah, ringkasan dengan label", () => {
  const r = report({ businessUnitId: "ua", businessUnitName: "Unit ua", commodityId: "cm1", commodityName: "Padi" });
  const { changes, summary } = diffReport(r, { ...formFromReport(r), title: "Judul baru laporan", commodityId: "cm2" });
  assert.deepEqual(Object.keys(changes).sort(), ["commodityId", "title"]);
  assert.deepEqual(summary.map((x) => x.field).sort(), ["Judul", "Komoditas"]);
  assert.equal(summary.find((x) => x.field === "Komoditas")?.previous, "Padi");
  assert.equal(diffReport(r, formFromReport(r)).summary.length, 0);
  assert.equal(validateActivityReason("abc") !== null, true); assert.equal(validateActivityReason("alasan"), null);
});

test("validasi: draf minimum vs submit penuh; langkah pertama tidak valid", () => {
  assert.deepEqual(validateDraftMinimum(form({ title: "", description: "" }), now), {});
  assert.match(validateDraftMinimum(form({ farmerId: "" }), now).farmerId, /petani/i);
  assert.ok(Object.keys(validateActivityAll(form({ title: "" }), 0, now)).includes("title"));
  assert.equal(firstInvalidActivityStep(form({ date: "" }), 0, now), 0);
  assert.equal(firstInvalidActivityStep(form({ type: "persiapan-lahan", date: "2026-11-30" }), 1, now), 1);
  assert.equal(firstInvalidActivityStep(form({ type: "panen", businessUnitId: "ua" }), 0, now, false), 3);
  assert.equal(firstInvalidActivityStep(form({ type: "pemupukan" }), 0, now, false), -1);
  assert.equal(firstInvalidActivityStep(form({ type: "pemupukan", landParcelId: "l1", lat: "-6.9", lng: "107.6" }), 0, now), 3, "tanpa foto kamera");
  assert.equal(firstInvalidActivityStep(form({ type: "pemupukan", landParcelId: "l1", lat: "-6.9", lng: "107.6" }), 1, now), -1);
});

test("offline: draf lokal stabil, bukan laporan server, dipulihkan, ditolak bila tidak valid", async () => {
  const store = createMemoryActivityStore();
  const d = newDraft(form(), now);
  assert.match(d.draftId, /^local-/);
  assert.equal(d.sync.reportId, null); assert.equal(d.sync.state, "local");
  await store.put({ ...d, step: 3, values: { ...d.values, title: "Judul tersimpan" }, attachments: [{ id: "f", fileName: "a.png", mimeType: "image/png", sizeBytes: 3, blob: new Blob(["abc"]), addedAt: now.toISOString() }] });
  const restored = await store.get(d.draftId);
  assert.equal(restored?.draftId, d.draftId); assert.equal(restored?.values.title, "Judul tersimpan"); assert.equal(restored?.step, 3); assert.equal(restored?.attachments.length, 1);
  assert.equal(await (restored!.attachments[0].blob as Blob).text(), "abc");
  assert.equal((await store.list()).length, 1);
  // tidak valid → tidak dikirim (server tidak dipanggil), draf tetap
  const never = new Proxy({}, { get() { return async () => { throw new Error("server tidak boleh dipanggil"); }; } }) as ReturnType<typeof createActivityService>;
  await store.put({ ...d, values: { ...d.values, title: "" } });
  const out = await syncDraft(d.draftId, store, never, () => now);
  assert.equal(out.kind, "invalid");
  assert.ok(await store.get(d.draftId));
  await store.clearAll(); assert.equal((await store.list()).length, 0);
});




test("signature berubah bila isi/lampiran berubah", () => {
  const a = newDraft(form(), now); const b = { ...a, values: { ...a.values, title: "Judul lain lagi" } };
  assert.notEqual(signatureOf(a), signatureOf(b));
  assert.equal(signatureOf(a), signatureOf({ ...a }));
});

test("mode API: kontrak endpoint, Idempotency-Key, tanpa data pengganti, galat dipetakan, guard data rusak", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; method: string; key?: string }[] = [];
  const good = { id: "srv1", reportNumber: null, farmerId: "fa", farmerName: "A", farmerNationalId: null, companion: { id: "c1", name: "P" }, type: "panen", date: "2026-11-30", startTime: "", endTime: "", title: "Judul server", description: "x".repeat(30),
    provinceName: "P", regencyName: "K", landParcelId: null, landName: null, businessUnitId: null, businessUnitName: null, commodityId: null, commodityName: null, cycleId: null, cycleLabel: null, attachments: [], coordinates: null, outcome: "", followUp: "", status: "draft", createdAt: "", updatedAt: "", submittedAt: null, submittedBy: null, version: 1 };
  let mode: "ok" | "409" | "500" | "bad" | "401" | "network" = "ok";
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url).replace("https://api.test", "");
    calls.push({ url: u, method: init?.method ?? "GET", key: (init?.headers as Record<string, string> | undefined)?.["Idempotency-Key"] });
    if (mode === "network") throw new TypeError("net");
    if (mode === "401") return new Response("{}", { status: 401 });
    if (mode === "500") return new Response("{}", { status: 500 });
    if (mode === "409") return new Response(JSON.stringify({ code: "VERSION_CONFLICT", message: "Konflik", serverRevision: 7 }), { status: 409 });
    if (mode === "bad") return new Response(JSON.stringify({ ...good, cycleId: "c", commodityId: null }), { status: 200 });
    return new Response(JSON.stringify(u.includes("/search") ? { items: [], total: 0, page: 1, pageSize: 5, counts: { total: 0, draft: 0, submitted: 0, needsCorrection: 0, corrected: 0, archived: 0 }, facets: { provinces: [], regencies: [], companions: [] } } : good), { status: 200 });
  }) as typeof fetch;
  try {
    const s = createActivityService("https://api.test");
    const sr = await s.search(sp()); assert.equal(sr.kind, "ok");
    const c = await s.create(input({ type: "panen" }), "KEY1"); assert.equal(c.kind, "ok");
    assert.deepEqual(calls.slice(-1)[0], { url: "/ipit/activity-reports", method: "POST", key: "KEY1" });
    await s.submit("srv1", { expectedVersion: 1 }, "KEY1:submit"); assert.deepEqual(calls.slice(-1)[0], { url: "/ipit/activity-reports/srv1/submit", method: "POST", key: "KEY1:submit" });
    await s.correct("srv1", { changes: { title: "Judul koreksi" }, reason: "alasan koreksi", expectedVersion: 1 }); assert.equal(calls.slice(-1)[0].url, "/ipit/activity-reports/srv1/corrections");
    await s.markNeedsCorrection("srv1", { reason: "alasan", expectedVersion: 1 }); assert.equal(calls.slice(-1)[0].url, "/ipit/activity-reports/srv1/needs-correction");
    await s.archive("srv1", { reason: "alasan", expectedVersion: 1 }); assert.equal(calls.slice(-1)[0].url, "/ipit/activity-reports/srv1/archive");
    await s.uploadAttachment("srv1", { id: "att9", fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 3, blob: new Blob(["x"]) }); assert.deepEqual(calls.slice(-1)[0], { url: "/ipit/activity-reports/srv1/attachments", method: "POST", key: "att9" });
    await s.removeAttachment("srv1", "att9"); assert.equal(calls.slice(-1)[0].method, "DELETE");
    await s.byFarmer("fa"); assert.equal(calls.slice(-1)[0].url, "/ipit/farmers/fa/activity-reports");
    await s.summary("2026-11-01", null); assert.equal(calls.slice(-1)[0].url, "/ipit/activity-reports/summary?from=2026-11-01");
    mode = "409"; const cf = await s.update("srv1", { changes: { title: "Judul lain" }, expectedVersion: 1 });
    assert.ok(cf.kind === "rejected" && cf.code === "VERSION_CONFLICT" && cf.serverVersion === 7);
    mode = "500"; const e5 = await s.get("srv1"); assert.equal(e5.kind, "error"); assert.ok(!JSON.stringify(e5).includes("contoh"));
    mode = "401"; assert.equal((await s.get("srv1")).kind, "unauthenticated");
    mode = "network"; const ne = await s.create(input(), "K2"); assert.ok(ne.kind === "error" && /terhubung/.test(ne.message));
    mode = "bad"; assert.equal((await s.get("srv1")).kind, "error");
    assert.equal(isReport({ ...good, commodityId: "c" }), false); assert.equal(isReport({ ...good, status: "approved" }), false); assert.equal(isReport(good), true);
  } finally { globalThis.fetch = realFetch; }
});


test("tanpa alamat server: semua operasi galat konfigurasi, tanpa permintaan jaringan", async () => {
  const realFetch = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => { n++; return new Response("{}"); }) as typeof fetch;
  try {
    const s = createActivityService("");
    for (const r of [await s.search(sp()), await s.summary(null, null), await s.create(input(), "z"), await s.uploadAttachment("r", { id: "a", fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 1, blob: new Blob(["x"]) })]) {
      assert.equal(r.kind, "error"); if (r.kind === "error") assert.match(r.message, /belum dikonfigurasi/);
    }
    assert.equal(n, 0);
  } finally { globalThis.fetch = realFetch; }
});

// Aturan tanggal input: kalender WIB (UTC+7). Enam titik waktu wajib (docs/TIMEZONE-REGRESSION-REPORT.md).
const WIB_CASES: [string, string, string][] = [
  ["00:00 WIB", "2026-12-03T17:00:00Z", "2026-12-04"], ["06:59 WIB", "2026-12-03T23:59:00Z", "2026-12-04"], ["07:00 WIB", "2026-12-04T00:00:00Z", "2026-12-04"],
  ["21:59 WIB", "2026-12-04T14:59:00Z", "2026-12-04"], ["22:00 WIB", "2026-12-04T15:00:00Z", "2026-12-04"], ["23:59 WIB", "2026-12-04T16:59:00Z", "2026-12-04"],
];
const nextDay = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
const prevDay = (d: string) => new Date(Date.parse(d + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
for (const [label, utc, wibDate] of WIB_CASES) test(`tanggal WIB ${label}: hari ini (${wibDate}) & kemarin diterima, esok ditolak`, () => {
  const now = new Date(utc);
  assert.equal(todayIso(now), wibDate);
  assert.deepEqual(validateActivityIdentity(form({ date: wibDate }), now), {});
  assert.deepEqual(validateActivityIdentity(form({ date: prevDay(wibDate) }), now), {});
  assert.match(validateActivityIdentity(form({ date: nextDay(wibDate) }), now).date, /masa depan/);
});
test("batas aturan WIB: 00:30 WIT (=22:30 WIB hari sebelumnya) tanggal lokal WIT belum diterima — konsekuensi UTC+7 yang terdokumentasi", () => {
  assert.match(validateActivityIdentity(form({ date: "2026-12-04" }), new Date("2026-12-03T15:30:00Z")).date, /masa depan/);
});
