import { test } from "node:test";
import assert from "node:assert/strict";
import { createBusinessService, isUnit } from "../../src/services/ipit/business";
import { applyBusinessSearch } from "../../src/features/ipit/business/query";
import { buildBusinessCreateInput, buildCycleInput, emptyBusinessForm, firstInvalidUnitStep, parseNumber, validateCommodity, validateCycle, validateCycleStatusChange, validateUnitBasics, validateUnitInfra, validateUnitLocation } from "../../src/features/ipit/business/validation";
import { canAddCycle, canDeleteCommodity, canTransition, isImportantChange, nextCycleStatuses } from "../../src/features/ipit/business/rules";
import { diffUnit, formFromUnit } from "../../src/features/ipit/business/payload";
import type { BusinessCreateInput, BusinessFormValues, BusinessListItem, BusinessSearchParams, BusinessUnit } from "../../src/features/ipit/business/types";

const now = new Date("2026-12-01T00:00:00Z");
const sp = (o: Partial<BusinessSearchParams> = {}): BusinessSearchParams => ({ query: "", sector: "", status: "", province: "", regency: "", sortKey: "name", sortDir: "asc", page: 1, pageSize: 50, ...o });
const input = (o: Partial<BusinessCreateInput> = {}): BusinessCreateInput => ({
  farmerId: "fa", name: "Unit Baru", description: "", sector: "pertanian", businessType: "Budidaya", startYear: 2021, operationalStatus: "aktif",
  location: { provinceName: "P1", regencyName: "K1", districtName: "", villageName: "", address: "" }, coordinates: null,
  infrastructure: { inputs: "", infrastructure: "", equipment: "", conditionNotes: "" }, productionCapacity: null, productionCapacityUnit: "", notes: "", landParcelIds: [], ...o,
});
const cin = (name = "Padi", o = {}) => ({ name, category: "tanaman-pangan", variety: "", productionUnit: "kg", notes: "", ...o });
/** Fikstur UJI (hanya di berkas tes; tidak pernah dimuat aplikasi). */
const unitFx = (o: Partial<BusinessUnit> = {}): BusinessUnit => ({
  id: "u1", farmerId: "fa", farmerName: "Petani A", farmerNationalId: "N-1", name: "Unit A", description: "", sector: "pertanian", businessType: "Budidaya", startYear: 2020, operationalStatus: "aktif",
  location: { provinceName: "P", regencyName: "K", districtName: "", villageName: "", address: "" }, coordinates: null, infrastructure: { inputs: "", infrastructure: "", equipment: "", conditionNotes: "" },
  productionCapacity: null, productionCapacityUnit: "", notes: "", lands: [],
  commodities: [{ id: "cm1", businessUnitId: "u1", name: "Padi", category: "tanaman-pangan", variety: "", productionUnit: "kg", notes: "", createdAt: "", updatedAt: "" }],
  cycles: [{ id: "cy1", businessUnitId: "u1", commodityId: "cm1", label: "Musim 1", startDate: "2026-01-01", estimatedEndDate: null, actualEndDate: null, quantity: null, unit: "", status: "berjalan", targetProduction: null, targetUnit: "", notes: "", createdAt: "", updatedAt: "" }],
  createdBy: "x", createdAt: "", updatedBy: "x", updatedAt: "", version: 1, ...o,
} as BusinessUnit);
const form = (o: Partial<BusinessFormValues> = {}): BusinessFormValues => ({ ...emptyBusinessForm, farmerId: "fa", name: "Unit X", sector: "pertanian", businessType: "Budidaya", startYear: "2020", provinceName: "P", regencyName: "K", ...o });







const cyc = (commodityId: string, label: string, o = {}) => ({ commodityId, label, startDate: "2026-10-01", estimatedEndDate: "2027-01-01", quantity: null, unit: "", targetProduction: null, targetUnit: "", notes: "", ...o });



test("aturan transisi siklus & komoditas (fungsi murni; server menegakkan aturan yang sama)", () => {
  assert.deepEqual(nextCycleStatuses("perencanaan"), ["berjalan", "dibatalkan"]);
  assert.equal(canTransition("gagal", "berjalan"), false);
  assert.equal(canTransition("perencanaan", "selesai"), false);
  const u = unitFx();
  assert.equal(canDeleteCommodity(u, u.commodities[0]!), false, "komoditas dengan siklus tidak dapat dihapus");
  assert.equal(canDeleteCommodity(unitFx({ cycles: [] }), u.commodities[0]!), true);
  assert.equal(canAddCycle(u), true); assert.equal(canAddCycle(unitFx({ operationalStatus: "tidak-aktif" })), false);
  assert.ok(isUnit(u)); assert.equal(isUnit(unitFx({ cycles: [{ ...u.cycles[0]!, commodityId: "hilang" }] })), false);
});


test("validasi unit: tahun mulai, koordinat, kapasitas, langkah wizard", () => {
  assert.equal(Object.keys(validateUnitBasics(form(), now)).length, 0);
  assert.ok(validateUnitBasics(form({ startYear: "20" }), now).startYear);
  assert.ok(validateUnitBasics(form({ startYear: "1850" }), now).startYear);
  assert.ok(validateUnitBasics(form({ startYear: "2030" }), now).startYear, "masa depan ditolak untuk unit aktif");
  assert.equal(validateUnitBasics(form({ startYear: "2030", operationalStatus: "belum-beroperasi" }), now).startYear, undefined);
  assert.ok(validateUnitBasics(form({ name: "ab" }), now).name);
  assert.ok(validateUnitBasics(form({ farmerId: "" }), now).farmerId);
  assert.ok(validateUnitBasics(form({ sector: "" }), now).sector);
  assert.ok(validateUnitBasics(form({ businessType: " " }), now).businessType);
  assert.deepEqual(validateUnitLocation(form({ lat: "-7.5", lng: "110.1" })), {});
  assert.ok(validateUnitLocation(form({ lat: "-7.5" })).lng);
  assert.ok(validateUnitLocation(form({ lat: "95", lng: "110" })).lat);
  assert.ok(validateUnitLocation(form({ provinceName: "" })).provinceName);
  assert.deepEqual(validateUnitInfra(form()), {}, "field opsional tidak wajib");
  assert.ok(validateUnitInfra(form({ productionCapacity: "abc", productionCapacityUnit: "kg" })).productionCapacity);
  assert.ok(validateUnitInfra(form({ productionCapacity: "5" })).productionCapacityUnit);
  assert.ok(validateUnitInfra(form({ productionCapacity: "0", productionCapacityUnit: "kg" })).productionCapacity);
  assert.equal(firstInvalidUnitStep(form(), now), -1);
  assert.equal(firstInvalidUnitStep(form({ provinceName: "" }), now), 1);
  assert.equal(parseNumber("2,5"), 2.5);
  assert.equal(parseNumber("-1"), null);
  const built = buildBusinessCreateInput(form({ lat: "-7,5", lng: "110.1", productionCapacity: "10", productionCapacityUnit: " kg " }));
  assert.deepEqual(built.coordinates, { lat: -7.5, lng: 110.1 });
  assert.equal(built.productionCapacityUnit, "kg");
});

test("validateCommodity/validateCycle/validateCycleStatusChange (fungsi murni)", () => {
  assert.ok(validateCommodity({ ...cin(""), category: "x", productionUnit: "" }, []).name);
  const unit = { commodities: [{ id: "c1", name: "Padi", variety: "", category: "", productionUnit: "", notes: "", businessUnitId: "u", createdAt: "", updatedAt: "" }], cycles: [] };
  const v = { commodityId: "c1", label: "M1", startDate: "2026-01-01", estimatedEndDate: "", quantity: "", unit: "", targetProduction: "", targetUnit: "", notes: "" };
  assert.deepEqual(validateCycle(v, unit), {});
  assert.ok(validateCycle({ ...v, commodityId: "zzz" }, unit).commodityId);
  assert.ok(validateCycle({ ...v, targetProduction: "x", targetUnit: "kg" }, unit).targetProduction);
  assert.equal(buildCycleInput({ ...v, quantity: "2,5", unit: "ha" }).quantity, 2.5);
  assert.ok(validateCycleStatusChange({ status: "berjalan", startDate: "2026-01-01" }, { status: "perencanaan", actualEndDate: null, note: "" }, "2026-12-01").status);
  assert.ok(validateCycleStatusChange({ status: "berjalan", startDate: "2026-01-01" }, { status: "dibatalkan", actualEndDate: "2026-02-01", note: "alasan jelas" }, "2026-12-01").actualEndDate);
});

test("pencarian dan filter: nama unit, ID petani nasional, nama petani, komoditas; sektor, status, provinsi, petani; urut; paginasi", () => {
  const li = (i: number, o: Partial<BusinessListItem> = {}, commodityNames: string[] = ["Padi"]) => ({
    id: `u${i}`, farmerId: i <= 2 ? "f1" : `f${i}`, farmerName: i <= 2 ? "Petani Uji A" : i === 3 ? "Petani Uji B" : `Petani Uji ${i}`, farmerNationalId: i <= 2 ? "PTN-0001" : null, name: `Unit Uji ${i}`,
    sector: "pertanian", mainCommodity: commodityNames[0] ?? null, commodityCount: commodityNames.length, provinceName: i % 2 ? "Jawa Barat" : "Jawa Tengah", regencyName: "K", villageName: "V", operationalStatus: "aktif", updatedAt: `2026-0${i}-01`, ...o, commodityNames,
  }) as BusinessListItem & { commodityNames: string[] };
  const all = [li(1), li(2), li(3), li(4, { sector: "peternakan" }, ["Sapi"]), li(5, { operationalStatus: "tidak-aktif" }), li(6, {}, ["Ikan nila"]), li(7)];
  const q = (o: Partial<BusinessSearchParams>) => applyBusinessSearch(all, sp(o));
  assert.equal(q({ query: "unit uji 3" }).total, 1);
  assert.equal(q({ query: "PTN-0001" }).total, 2);
  assert.equal(q({ query: "petani uji b" }).total, 1);
  assert.equal(q({ query: "ikan" }).total, 1);
  assert.equal(q({ sector: "peternakan" }).total, 1);
  assert.equal(q({ status: "tidak-aktif" }).total, 1);
  assert.equal(q({ farmerId: "f1" }).total, 2);
  const prov = q({}).facets.provinces;
  assert.equal(prov.length, 2);
  assert.ok(q({ province: prov[0] }).total >= 1);
  const p1 = q({ pageSize: 5 }), p2 = q({ pageSize: 5, page: 2 });
  assert.equal(p1.items.length, 5); assert.equal(p2.items.length, all.length - 5);
  const asc = q({ sortKey: "name", sortDir: "asc" }).items.map((i) => i.name), desc = q({ sortKey: "name", sortDir: "desc" }).items.map((i) => i.name);
  assert.deepEqual(asc, [...desc].reverse());
  assert.ok(!("commodityNames" in p1.items[0]));
});

test("diff/payload: hanya field berubah; tidak menyentuh lahan/komoditas/siklus; perubahan penting terdeteksi", () => {
  const u = unitFx();
  const f = formFromUnit(u);
  assert.equal(diffUnit(u, f).summary.length, 0);
  const d = diffUnit(u, { ...f, name: "Nama X", operationalStatus: "tidak-aktif" });
  assert.equal(d.summary.length, 2);
  assert.ok(!("landParcelIds" in d.input) && !("commodities" in d.input) && !("cycles" in d.input));
  assert.equal(isImportantChange(u, d.input), true);
  assert.equal(isImportantChange(u, { name: "x" }), false);
});

test("mode API: tanpa data pengganti; guard menolak referensi menggantung; 409/403/401/500 dipetakan", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; method: string; key?: string }[] = [];
  let mode: "ok" | "dangling" | "409" | "403" | "401" | "500" | "net" = "ok";
  const goodUnit = () => {
    const u = unitFx();
    return { ...u, id: "srv1", commodities: u.commodities.map((c) => ({ ...c, businessUnitId: "srv1" })), cycles: u.cycles.map((c) => ({ ...c, businessUnitId: "srv1" })), lands: u.lands.map((l) => ({ ...l, businessUnitId: "srv1" })) };
  };
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", key: (init?.headers as Record<string, string> | undefined)?.["Idempotency-Key"] });
    if (mode === "net") throw new TypeError("network");
    const body = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
    if (mode === "403") return body({}, 403); if (mode === "401") return body({}, 401); if (mode === "500") return body({}, 500);
    if (mode === "409") return body({ code: "DUPLICATE_NAME", message: "ganda" }, 409);
    if (mode === "dangling") { const u = goodUnit(); u.cycles[0].commodityId = "hilang"; return body(u); }
    return body(goodUnit());
  }) as typeof fetch;
  try {
    const s = createBusinessService("https://api.test");
    const g = await s.get("srv1");
    assert.ok(g.kind === "ok" && calls[0].url === "https://api.test/ipit/business-units/srv1");
    const c = await s.create(input(), "kunci-1");
    assert.equal(c.kind, "ok");
    assert.equal(calls.at(-1)?.method, "POST"); assert.equal(calls.at(-1)?.key, "kunci-1");
    await s.deleteCommodity("srv1", "c9"); assert.equal(calls.at(-1)?.method, "DELETE");
    await s.detachLand("srv1", "l9"); assert.equal(calls.at(-1)?.url, "https://api.test/ipit/business-units/srv1/lands/l9");
    await s.updateCycleStatus("srv1", "p1", { status: "berjalan", actualEndDate: null, note: "" }); assert.equal(calls.at(-1)?.url, "https://api.test/ipit/business-units/srv1/production-cycles/p1/status");
    mode = "dangling"; assert.equal((await s.get("srv1")).kind, "error");
    mode = "409"; const r = await s.create(input(), "k2"); assert.ok(r.kind === "rejected" && r.code === "DUPLICATE_NAME");
    mode = "403"; assert.equal((await s.get("x")).kind, "forbidden");
    mode = "401"; assert.equal((await s.addCommodity("x", cin())).kind, "unauthenticated");
    mode = "500"; assert.equal((await s.get("x")).kind, "error");
    mode = "net"; const n = await s.get("x"); assert.ok(n.kind === "error" && /terhubung/.test(n.message));
    assert.ok(calls.every((x) => x.url.startsWith("https://api.test")), "tidak ada permintaan ke tempat lain");
  } finally { globalThis.fetch = realFetch; }
});


test("tanpa alamat server: galat konfigurasi, tanpa permintaan jaringan", async () => {
  const realFetch = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => { n++; return new Response("{}"); }) as typeof fetch;
  try {
    const s = createBusinessService("");
    for (const r of [await s.search(sp()), await s.create(input(), "k"), await s.get("u1"), await s.addCommodity("u1", cin())]) {
      assert.equal(r.kind, "error"); if (r.kind === "error") assert.match(r.message, /belum dikonfigurasi/);
    }
    assert.equal(n, 0);
  } finally { globalThis.fetch = realFetch; }
});
