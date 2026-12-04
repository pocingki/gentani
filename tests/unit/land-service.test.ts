import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createLandService } from "../../src/services/ipit/land";
import { applyLandSearch } from "../../src/features/ipit/land/query";
import { buildPolygon, makeProjection } from "../../src/features/ipit/land/geometry";
import { buildLandCreateInput, emptyLandForm, firstInvalidLandStep, validateLandBasics, validateLandLocation, validatePhotoFile } from "../../src/features/ipit/land/validation";
import { afterReview, afterSubmit, canStartSurvey } from "../../src/features/ipit/land/rules";
import { STATUS_HELP, STATUS_LABEL } from "../../src/features/ipit/land/labels";
import type { LandListItem, LandSearchParams, SurveySubmitInput } from "../../src/features/ipit/land/types";

const today = new Date("2026-12-01T00:00:00Z");
const params = (o: Partial<LandSearchParams> = {}): LandSearchParams => ({ query: "", province: "", status: "", usage: "", verification: "", sortKey: "name", sortDir: "asc", page: 1, pageSize: 50, ...o });
const P = makeProjection([100, -2]);
const sq = (x: number, y: number, s = 100) => { const r = buildPolygon([[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => P.toLngLat(a, b))); if (!r.valid) throw new Error("fx"); return r; };
const submitOf = (x: number, y: number, o: Partial<SurveySubmitInput> = {}): SurveySubmitInput => {
  const g = sq(x, y);
  return { draftId: "d1", baseRevision: 0, geometry: g.geometry, vertices: g.geometry.coordinates[0].slice(0, 4).map(([lng, lat]) => ({ lng, lat, accuracyM: 5, recordedAt: "2026-12-01T00:00:00Z", lowAccuracy: false })), areaM2: g.areaM2, centroid: g.centroid, surveyedAt: "2026-12-01T00:00:00Z", method: "gps-keliling", lowAccuracyAcknowledged: false, reason: "", photos: [], ...o };
};

/** Fikstur UJI (hanya di berkas tes). */
const lx = (i: number, o: Partial<LandListItem> = {}): LandListItem => ({
  id: `l${i}`, landId: i === 2 ? "LHN-2026-000002" : null, name: `Lahan ${String.fromCharCode(64 + i)}`, farmerId: i <= 2 ? "f1" : `f${i}`, farmerName: i <= 2 ? "Petani Uji A" : "Petani Uji B",
  provinceName: i % 2 ? "Jawa Barat" : "Jawa Tengah", regencyName: "K", villageName: "V", areaM2: null, mainUsage: i === 5 ? "kebun" : "sawah",
  status: i === 6 ? "tidak-aktif" : "belum-diukur", verification: { status: "belum-diajukan" } as unknown as LandListItem["verification"], hasGeometry: false, updatedAt: `2026-0${i}-01`, ...o,
});
test("tanpa alamat server: galat konfigurasi, tanpa jaringan, tanpa data pengganti", async () => {
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response("{}"); }) as typeof fetch;
  try {
    const svc = createLandService("");
    const r = await svc.search(params());
    assert.equal(r.kind, "error"); if (r.kind === "error") assert.match(r.message, /belum dikonfigurasi/);
    assert.equal((await svc.submitSurvey("l1", submitOf(0, 0), "k")).kind, "error");
    assert.equal((await svc.uploadPhoto("l1", { id: "p", category: "batas-1", description: "", fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 3, capturedAt: "2026-12-01T00:00:00Z", location: null, blob: new Blob(["abc"]), uploadStatus: "lokal" })).kind, "error");
    assert.equal(calls, 0);
  } finally { globalThis.fetch = realFetch; }
});
test("pencarian/filter/urut/paginasi (fungsi referensi perilaku server)", () => {
  const all = [1, 2, 3, 4, 5, 6, 7].map((i) => lx(i));
  assert.equal(applyLandSearch(all, params({ query: "LHN-2026-000002" })).total, 1);
  assert.equal(applyLandSearch(all, params({ query: "petani uji a" })).total, 2);
  assert.equal(applyLandSearch(all, params({ status: "tidak-aktif" })).total, 1);
  assert.ok(applyLandSearch(all, params({ usage: "sawah" })).items.every((l) => l.mainUsage === "sawah"));
  assert.equal(applyLandSearch(all, params({ farmerId: "f1" })).total, 2);
  const p1 = applyLandSearch(all, params({ pageSize: 4 })), p2 = applyLandSearch(all, params({ pageSize: 4, page: 2 }));
  assert.equal(p1.items.length, 4); assert.equal(p2.items.length, all.length - 4);
  assert.ok(p1.items[0].name.localeCompare(p1.items[1].name, "id") <= 0);
});
test("mode API: buat lahan via POST + Idempotency-Key; ubah via PATCH dengan versi; tinjau via POST review", async () => {
  const realFetch = globalThis.fetch; const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (u: string, init?: RequestInit) => { calls.push({ url: String(u), init }); return new Response(JSON.stringify({ code: "VERSION_CONFLICT", message: "berubah" }), { status: 409, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  try {
    const svc = createLandService("https://api.test");
    const input = buildLandCreateInput({ ...emptyLandForm, farmerId: "f2", name: "Lahan uji", provinceName: "P", regencyName: "K", districtName: "C", villageName: "V", usages: ["sawah"], mainUsage: "sawah", tenure: "sewa" });
    await svc.create(input, "k1");
    assert.equal(calls[0]!.init?.method, "POST"); assert.equal(calls[0]!.url, "https://api.test/ipit/land"); assert.equal(new Headers(calls[0]!.init?.headers as HeadersInit).get("Idempotency-Key"), "k1");
    const u = await svc.update("l1", { changes: { notes: "catatan" }, reason: "koreksi", expectedVersion: 2 });
    assert.ok(u.kind === "rejected" && u.code === "VERSION_CONFLICT"); assert.equal(calls[1]!.init?.method, "PATCH");
    await svc.review("l1", { decision: "approve", note: "" });
    assert.equal(calls[2]!.url, "https://api.test/ipit/land/l1/review");
  } finally { globalThis.fetch = realFetch; }
});
test("aturan transisi: geometri valid saja tidak membuat terverifikasi", () => {
  assert.deepEqual(afterSubmit({ status: "belum-diukur", geometry: null }), { status: "menunggu-verifikasi", verification: "menunggu", pending: false });
  assert.equal(afterReview("return").status, "perlu-perbaikan"); assert.equal(afterReview("reject").status, "ditolak");
  assert.equal(canStartSurvey({ status: "menunggu-verifikasi", geometry: null }), false);
  assert.equal(canStartSurvey({ status: "belum-diukur", geometry: null }), true);
  for (const k of Object.keys(STATUS_LABEL)) assert.ok((STATUS_HELP as Record<string, string>)[k].length > 10);
  assert.equal(Object.keys(STATUS_LABEL).length, 8);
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
test("mode API: galat tetap galat; pencarian via POST body; Idempotency-Key; 409 GEOMETRY_CONFLICT membawa serverRevision; geometri server tidak valid ditolak", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  const stub = (status: number, body: unknown = {}) => { globalThis.fetch = (async (u: string, init?: RequestInit) => { calls.push({ url: String(u), init }); return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }) as typeof fetch; };
  try {
    const svc = createLandService("https://api.test");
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
