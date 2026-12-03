import test from "node:test";
import assert from "node:assert/strict";
import { boundsOfData, buildMapData } from "../../src/features/ipit/land/mapdata";
import { diffLand, formFromParcel } from "../../src/features/ipit/land/payload";
import type { LandParcel, PolygonGeometry, SurveyVertex } from "../../src/features/ipit/land/types";

const poly: PolygonGeometry = { type: "Polygon", coordinates: [[[110, -7], [110.001, -7], [110.001, -7.001], [110, -7.001], [110, -7]]] };
const vx = (lng: number, lat: number, low = false): SurveyVertex => ({ lng, lat, accuracyM: 5, recordedAt: "2026-12-01T00:00:00Z", lowAccuracy: low });

test("buildMapData: kosong tanpa fitur dan bounds null", () => {
  const d = buildMapData({});
  assert.equal(d.features.length, 0);
  assert.equal(boundsOfData(d), null);
});
test("buildMapData: poligon aktif + pending + titik, bounds mencakup semuanya", () => {
  const d = buildMapData({ geometry: poly, pending: poly, vertices: [vx(110, -7), vx(110.001, -7, true)], current: { lng: 110.002, lat: -7.002 } });
  assert.deepEqual(d.features.map((f) => f.properties.kind), ["active", "pending", "draft", "vertex", "vertex", "current"]);
  assert.equal(d.features.find((f) => f.properties.kind === "vertex" && f.properties.low)?.properties.label, "2");
  const b = boundsOfData(d)!;
  assert.deepEqual(b, [[110, -7.002], [110.002, -7]]);
});
test("buildMapData: draf tertutup memakai poligon, bukan garis", () => {
  const d = buildMapData({ vertices: [vx(110, -7), vx(110.001, -7), vx(110.001, -7.001)], closedDraft: poly });
  assert.equal(d.features.find((f) => f.properties.kind === "draft")?.geometry.type, "Polygon");
});
test("formFromParcel/diffLand: tanpa perubahan → ringkasan kosong; ubah nama → tercatat; tak menyentuh geometri", () => {
  const p = { id: "x", farmerId: "f", farmerName: "F", name: "A", location: { provinceName: "P", regencyName: "K", districtName: "C", villageName: "V", detail: "" }, usages: ["sawah"], mainUsage: "sawah", commodity: "", tenure: "milik-sendiri", tenureNote: "", hasFormalTitle: null, accessConditions: "", notes: "", geometry: poly } as unknown as LandParcel;
  const f = formFromParcel(p);
  assert.equal(diffLand(p, f).summary.length, 0);
  const d = diffLand(p, { ...f, name: "B" });
  assert.equal(d.summary.length, 1);
  assert.equal(d.input.name, "B");
  assert.equal("geometry" in d.input, false);
});
