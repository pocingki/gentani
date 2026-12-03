import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createLandDemoStore, createLandService } from "../../src/services/ipit/land";
import { applyLandSearch } from "../../src/features/ipit/land/query";
import { buildPolygon, makeProjection } from "../../src/features/ipit/land/geometry";
import { buildLandCreateInput, emptyLandForm, firstInvalidLandStep, validateLandBasics, validateLandLocation, validatePhotoFile } from "../../src/features/ipit/land/validation";
import { afterReview, afterSubmit, canStartSurvey } from "../../src/features/ipit/land/rules";
import { STATUS_HELP, STATUS_LABEL } from "../../src/features/ipit/land/labels";
import type { LandSearchParams, SurveySubmitInput } from "../../src/features/ipit/land/types";

const today = new Date("2026-12-01T00:00:00Z");
const params = (o: Partial<LandSearchParams> = {}): LandSearchParams => ({ query: "", province: "", status: "", usage: "", verification: "", sortKey: "name", sortDir: "asc", page: 1, pageSize: 50, ...o });
const P = makeProjection([100, -2]);
const sq = (x: number, y: number, s = 100) => { const r = buildPolygon([[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => P.toLngLat(a, b))); if (!r.valid) throw new Error("fx"); return r; };
const submitOf = (x: number, y: number, o: Partial<SurveySubmitInput> = {}): SurveySubmitInput => {
  const g = sq(x, y);
  return { draftId: "d1", baseRevision: 0, geometry: g.geometry, vertices: g.geometry.coordinates[0].slice(0, 4).map(([lng, lat]) => ({ lng, lat, accuracyM: 5, recordedAt: "2026-12-01T00:00:00Z", lowAccuracy: false })), areaM2: g.areaM2, centroid: g.centroid, surveyedAt: "2026-12-01T00:00:00Z", method: "gps-keliling", lowAccuracyAcknowledged: false, reason: "", photos: [], ...o };
};

test("demo: data contoh berlabel, TANPA koordinat/poligon/luas, lahan di provinsi berbeda untuk petani yang sama", () => {
  const s = createLandDemoStore(() => today);
  const all = s.all();
  assert.ok(all.length >= 5);
  for (const l of all) { assert.equal(l.hasGeometry, false); assert.equal(l.areaM2, null); }
  const json = JSON.stringify([...all.map((l) => s.get(l.id))]);
  assert.ok(!/"coordinates"|"centroid":\[|"areaM2":\d/.test(json));
  const f1 = all.filter((l) => l.farmerId === "demo-f1");
  assert.equal(new Set(f1.map((l) => l.provinceName)).size, 2);
  assert.ok(all.every((l) => !l.landId || l.landId.startsWith("DEMO-")));
});
test("service demo: tanpa jaringan; pencarian, filter, urut, paginasi", async () => {
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response("{}"); }) as typeof fetch;
  try {
    const svc = createLandService("", createLandDemoStore(() => today));
    const r = await svc.search(params());
    assert.equal(r.kind, "ok"); if (r.kind === "ok") assert.equal(r.demo, true);
    const all = createLandDemoStore(() => today).all();
    assert.equal(applyLandSearch(all, params({ query: "DEMO-L-0002" })).total, 1);
    assert.equal(applyLandSearch(all, params({ query: "petani contoh a" })).total, 2);
    assert.ok(applyLandSearch(all, params({ query: "provinsi contoh b" })).total >= 2);
    assert.equal(applyLandSearch(all, params({ status: "tidak-aktif" })).total, 1);
    assert.ok(applyLandSearch(all, params({ usage: "sawah" })).items.every((l) => l.mainUsage === "sawah"));
    assert.equal(applyLandSearch(all, params({ farmerId: "demo-f1" })).total, 2);
    assert.equal(applyLandSearch(all, params({ verification: "terverifikasi" })).total, 0);
    const p1 = applyLandSearch(all, params({ pageSize: 4 })), p2 = applyLandSearch(all, params({ pageSize: 4, page: 2 }));
    assert.equal(p1.items.length, 4); assert.equal(p2.items.length, all.length - 4);
    assert.ok(p1.items[0].name.localeCompare(p1.items[1].name, "id") <= 0);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = realFetch; }
});
test("demo: buat lahan idempoten; ID Lahan tidak dibuat frontend; belum diukur", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  const input = buildLandCreateInput({ ...emptyLandForm, farmerId: "demo-f2", name: "Lahan uji", provinceName: "P", regencyName: "K", districtName: "C", villageName: "V", usages: ["sawah"], mainUsage: "sawah", tenure: "sewa" });
  const a = await svc.create(input, "k1", { farmerName: "Petani Contoh B" });
  const b = await svc.create(input, "k1");
  assert.ok(a.kind === "ok" && b.kind === "ok");
  if (a.kind === "ok" && b.kind === "ok") { assert.equal(a.data.landId, null); assert.equal(a.data.status, "belum-diukur"); assert.equal(a.persisted, false); assert.equal(a.data.id, b.data.id); }
  const list = await svc.search(params());
  if (list.kind === "ok") assert.equal(list.data.total, 7);
});
test("demo: ubah informasi → versi naik; konflik versi ditolak; geometri tidak berubah lewat update", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  const g = await svc.get("demo-l1"); if (g.kind !== "ok") throw new Error("x");
  const u = await svc.update("demo-l1", { changes: { notes: "catatan" }, reason: "koreksi", expectedVersion: g.data.version });
  assert.equal(u.kind, "ok");
  const stale = await svc.update("demo-l1", { changes: { notes: "lagi" }, reason: "koreksi", expectedVersion: g.data.version });
  assert.equal(stale.kind, "rejected"); if (stale.kind === "rejected") assert.equal(stale.code, "VERSION_CONFLICT");
});
test("survei demo: kirim → Menunggu Verifikasi (BUKAN terverifikasi), revisi geometri tercatat, kirim ulang kunci sama tidak ganda", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  const r = await svc.submitSurvey("demo-l1", submitOf(0, 0), "key1");
  assert.ok(r.kind === "ok");
  if (r.kind !== "ok") return;
  assert.equal(r.data.status, "menunggu-verifikasi"); assert.equal(r.data.verification.status, "menunggu"); assert.equal(r.data.geometryRevision, 1);
  assert.ok(r.data.areaM2 && Math.abs(r.data.areaM2 - 10000) < 20);
  const again = await svc.submitSurvey("demo-l1", submitOf(0, 0), "key1");
  assert.ok(again.kind === "ok");
  const h = await svc.getHistory("demo-l1");
  assert.ok(h.kind === "ok" && h.data.length === 1 && h.data[0].previousGeometry === null && h.data[0].changedBy && h.data[0].source === "survei-gps");
});
test("survei demo: geometri tidak valid ditolak server; konflik revisi ditolak; survei ulang butuh alasan", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  const bad = submitOf(0, 0); bad.geometry = { type: "Polygon", coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] };
  assert.equal((await svc.submitSurvey("demo-l1", bad, "k-bad")).kind, "invalid");
  const conflict = await svc.submitSurvey("demo-l1", submitOf(0, 0, { baseRevision: 3 }), "k-c");
  assert.ok(conflict.kind === "rejected" && conflict.code === "GEOMETRY_CONFLICT" && conflict.serverRevision === 0);
  assert.equal((await svc.submitSurvey("demo-l1", submitOf(0, 0), "k1")).kind, "ok");
  const noReason = await svc.submitSurvey("demo-l1", submitOf(10, 10, { baseRevision: 1 }), "k2");
  assert.ok(noReason.kind === "rejected" && noReason.code === "REASON_REQUIRED");
});
test("verifikasi terpisah: setujui → terverifikasi; survei ulang menjadi revisi TERTUNDA dan tidak menimpa poligon terverifikasi", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  await svc.submitSurvey("demo-l1", submitOf(0, 0), "k1");
  const approved = await svc.review("demo-l1", { decision: "approve", note: "" });
  assert.ok(approved.kind === "ok" && approved.data.status === "terverifikasi" && approved.data.verification.reviewedBy);
  const verifiedGeom = approved.kind === "ok" ? approved.data.geometry : null;
  const re = await svc.submitSurvey("demo-l1", submitOf(40, 40, { baseRevision: 1, reason: "Koreksi batas timur" }), "k2");
  assert.ok(re.kind === "ok");
  if (re.kind === "ok") {
    assert.deepEqual(re.data.geometry, verifiedGeom); // poligon berlaku TIDAK diganti
    assert.ok(re.data.pendingRevision && re.data.pendingRevision.revision === 2); assert.equal(re.data.status, "terverifikasi");
  }
  const rej = await svc.review("demo-l1", { decision: "return", note: "x" });
  assert.equal(rej.kind, "rejected"); // catatan minimal 5 karakter
  const ret = await svc.review("demo-l1", { decision: "reject", note: "Batas tidak sesuai" });
  assert.ok(ret.kind === "ok" && ret.data.pendingRevision === null && ret.data.geometry && ret.data.status === "terverifikasi");
  const h = await svc.getHistory("demo-l1");
  assert.ok(h.kind === "ok" && h.data.length === 2 && h.data[0].previousGeometry !== null);
});
test("survei demo: geometri valid saja tidak membuat terverifikasi; status & aturan transisi", () => {
  assert.deepEqual(afterSubmit({ status: "belum-diukur", geometry: null }), { status: "menunggu-verifikasi", verification: "menunggu", pending: false });
  assert.equal(afterReview("return").status, "perlu-perbaikan"); assert.equal(afterReview("reject").status, "ditolak");
  assert.equal(canStartSurvey({ status: "menunggu-verifikasi", geometry: null }), false);
  assert.equal(canStartSurvey({ status: "belum-diukur", geometry: null }), true);
  for (const k of Object.keys(STATUS_LABEL)) assert.ok((STATUS_HELP as Record<string, string>)[k].length > 10);
  assert.equal(Object.keys(STATUS_LABEL).length, 8);
});
test("overlap demo: dibandingkan hanya dengan geometri hasil survei sesi ini", async () => {
  const svc = createLandService("", createLandDemoStore(() => today));
  const none = await svc.checkOverlap("demo-l2", sq(0, 0).geometry);
  assert.ok(none.kind === "ok" && none.data.items.length === 0);
  await svc.submitSurvey("demo-l1", submitOf(0, 0), "k1");
  const hit = await svc.checkOverlap("demo-l2", sq(50, 0).geometry);
  assert.ok(hit.kind === "ok" && hit.data.items[0].kind === "overlap" && hit.data.items[0].parcel?.id === "demo-l1");
  const shared = await svc.checkOverlap("demo-l2", sq(100, 0).geometry);
  assert.ok(shared.kind === "ok" && shared.data.items[0].kind === "shared-boundary");
});
test("validasi form lahan: sertifikat/hak formal TIDAK wajib; tenure lain wajib dijelaskan", () => {
  assert.ok(Object.keys(validateLandBasics(emptyLandForm)).length >= 3);
  const base = { ...emptyLandForm, farmerId: "f", name: "L", usages: ["sawah" as const], mainUsage: "sawah" as const, provinceName: "P", regencyName: "K", districtName: "C", villageName: "V", tenure: "milik-pihak-lain-dikelola" as const };
  assert.deepEqual(validateLandLocation(base), {}); // tanpa hasFormalTitle & tanpa dokumen: sah
  assert.ok(validateLandLocation({ ...base, tenure: "lainnya" }).tenureNote);
  assert.ok(validateLandBasics({ ...base, usages: ["sawah", "kebun"], mainUsage: "" }).mainUsage);
  assert.equal(firstInvalidLandStep(base), -1);
  assert.equal(buildLandCreateInput({ ...base, hasFormalTitle: "tidak" }).hasFormalTitle, false);
  assert.equal(buildLandCreateInput(base).hasFormalTitle, null);
});
test("foto: tipe dan ukuran divalidasi", () => {
  assert.equal(validatePhotoFile({ type: "image/jpeg", size: 1000 }), null);
  assert.ok(validatePhotoFile({ type: "image/gif", size: 1000 }));
  assert.ok(validatePhotoFile({ type: "image/png", size: 9 * 1024 * 1024 }));
  assert.ok(validatePhotoFile({ type: "image/png", size: 0 }));
});
test("mode API: galat TIDAK jatuh ke demo; pencarian via POST body; Idempotency-Key; 409 GEOMETRY_CONFLICT membawa serverRevision; geometri server tidak valid ditolak", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  const stub = (status: number, body: unknown = {}) => { globalThis.fetch = (async (u: string, init?: RequestInit) => { calls.push({ url: String(u), init }); return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }) as typeof fetch; };
  try {
    const svc = createLandService("https://api.test", createLandDemoStore(() => today));
    for (const [st, kind] of [[401, "unauthenticated"], [403, "forbidden"], [500, "error"]] as const) { stub(st); const r = await svc.search(params()); assert.equal(r.kind, kind); }
    stub(200, { foo: 1 }); assert.equal((await svc.search(params())).kind, "error");
    globalThis.fetch = (async () => { throw new TypeError("net"); }) as typeof fetch;
    assert.equal((await svc.get("x")).kind, "error");
    calls.length = 0;
    stub(200, { items: [], total: 0, page: 1, pageSize: 5, facets: { provinces: [] } });
    await svc.search(params({ query: "budi" }));
    assert.equal(calls[0].init?.method, "POST"); assert.ok(!calls[0].url.includes("budi") && !calls[0].url.includes("?"));
    stub(409, { code: "GEOMETRY_CONFLICT", message: "berubah", serverRevision: 7 });
    const r = await svc.submitSurvey("p1", submitOf(0, 0), "idem-1");
    assert.ok(r.kind === "rejected" && r.code === "GEOMETRY_CONFLICT" && r.serverRevision === 7);
    assert.equal(new Headers(calls[calls.length - 1].init?.headers as HeadersInit).get("Idempotency-Key"), "idem-1");
    stub(422, { message: "tidak valid" }); assert.equal((await svc.submitSurvey("p1", submitOf(0, 0), "k")).kind, "invalid");
    const parcel = { id: "p1", landId: null, farmerId: "f", farmerName: "F", name: "L", location: {}, geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] }, geometryRevision: 1, status: "draft", version: 1, photos: [], survey: {}, verification: {}, pendingRevision: null };
    stub(200, parcel); assert.equal((await svc.get("p1")).kind, "error"); // dasi dari server tidak dirender
  } finally { globalThis.fetch = realFetch; }
});
function walk(d: string): string[] { return readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; }); }
test("kode lahan: tanpa console.*, localStorage/sessionStorage, analitik; tanpa koordinat nyata tertanam", () => {
  const files = [...walk("src/features/ipit/land"), ...walk("src/services/ipit/land"), ...walk("src/components/dashboard/land")];
  assert.ok(files.length >= 14);
  for (const f of files) {
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    assert.ok(!/\bconsole\./.test(code), `${f}: console`);
    assert.ok(!/(localStorage|sessionStorage)/.test(code), `${f}: storage`);
    assert.ok(!/(gtag|analytics|dataLayer)/i.test(code), `${f}: analytics`);
    assert.ok(!/-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/.test(code), `${f}: koordinat tertanam`);
  }
});
