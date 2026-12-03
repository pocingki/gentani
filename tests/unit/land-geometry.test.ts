import { test } from "node:test";
import assert from "node:assert/strict";
import {
  areaM2, buildPolygon, centroidOf, checkPolygon, checkRing, closeRing, distanceM, hasSelfIntersection, makeProjection, previewAreaM2, ringAreaM2,
} from "../../src/features/ipit/land/geometry";
import { assessOverlap } from "../../src/features/ipit/land/overlap";
import type { PolygonGeometry, Position } from "../../src/features/ipit/land/types";

/** Koordinat uji dibangun dari offset meter terhadap titik acuan buatan; bukan lokasi lahan nyata. */
function rect(origin: Position, x0: number, y0: number, w: number, h: number): Position[] {
  const p = makeProjection(origin);
  return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(([x, y]) => p.toLngLat(x, y));
}
const O: Position = [100, -2];
const geo = (ring: Position[]): PolygonGeometry => ({ type: "Polygon", coordinates: [closeRing(ring)] });
const rel = (a: number, b: number) => Math.abs(a - b) / b;

test("luas geodesik: persegi 100 m ≈ 10.000 m² di khatulistiwa, lintang menengah, dan lintang tinggi", () => {
  for (const origin of [[100, -2], [110, -7], [20, 60]] as Position[]) {
    const g = geo(rect(origin, 0, 0, 100, 100));
    assert.ok(rel(areaM2(g), 10000) < 0.001, `lat ${origin[1]}: ${areaM2(g)}`);
  }
  const r = buildPolygon(rect(O, 0, 0, 200, 50));
  assert.ok(r.valid && rel(r.areaM2, 10000) < 0.001 && rel(r.areaHa, 1) < 0.001);
});
test("luas BUKAN kartesian derajat: derajat² × konstanta tetap meleset jauh pada lintang tinggi", () => {
  const ring = closeRing(rect([20, 60], 0, 0, 100, 100));
  const dLng = Math.abs(ring[1][0] - ring[0][0]), dLat = Math.abs(ring[3][1] - ring[0][1]);
  const naive = dLng * dLat * 111320 * 111320; // mengabaikan cos(lintang)
  assert.ok(rel(naive, 10000) > 0.5);
  assert.ok(rel(ringAreaM2(ring), 10000) < 0.001);
});
test("centroid persegi panjang = titik tengah", () => {
  const ring = closeRing(rect(O, 0, 0, 120, 80));
  const p = makeProjection(O);
  const c = centroidOf(ring);
  assert.ok(distanceM(c, p.toLngLat(60, 40)) < 0.05);
  const L = closeRing([[0, 0], [100, 0], [100, 50], [50, 50], [50, 100], [0, 100]].map(([x, y]) => p.toLngLat(x, y)));
  const cl = centroidOf(L);
  assert.ok(distanceM(cl, p.toLngLat(41.6667, 41.6667)) < 0.2); // centroid bentuk-L (analitik: 125/3)
});
test("penutupan: poligon dari titik terbuka ditutup; cincin tak tertutup ditolak", () => {
  const open = rect(O, 0, 0, 50, 50);
  const r = buildPolygon(open);
  assert.ok(r.valid);
  if (r.valid) { const ring = r.geometry.coordinates[0]; assert.deepEqual(ring[0], ring[ring.length - 1]); assert.equal(ring.length, 5); assert.equal(r.vertexCount, 4); }
  const c = checkRing(open);
  assert.ok(!c.valid && c.issues[0].code === "NOT_CLOSED");
});
test("minimal tiga titik berbeda; titik segaris = luas nol", () => {
  const p = makeProjection(O);
  const two = [p.toLngLat(0, 0), p.toLngLat(10, 0)];
  assert.equal((buildPolygon(two) as { issues: { code: string }[] }).issues[0].code, "TOO_FEW_VERTICES");
  assert.equal((buildPolygon([two[0], two[1], two[0]]) as { issues: { code: string }[] }).issues[0].code, "TOO_FEW_VERTICES");
  const line = [0, 5, 10].map((x) => p.toLngLat(x, 0));
  assert.equal((buildPolygon(line) as { issues: { code: string }[] }).issues[0].code, "ZERO_AREA");
  assert.ok(buildPolygon([p.toLngLat(0, 0), p.toLngLat(10, 0), p.toLngLat(0, 10)]).valid);
});
test("titik duplikat ditolak", () => {
  const [a, b, c] = rect(O, 0, 0, 10, 10);
  const r = buildPolygon([a, b, c, b]);
  assert.ok(!r.valid && r.issues[0].code === "DUPLICATE_VERTICES");
});
test("koordinat tidak valid ditolak", () => {
  const ok = rect(O, 0, 0, 10, 10);
  for (const bad of [[NaN, 0], [100, 91], [181, 0], [Infinity, 0], ["100", "-2"]] as unknown[]) {
    const r = buildPolygon([...ok.slice(0, 3), bad as Position]);
    assert.ok(!r.valid && r.issues[0].code === "INVALID_COORDINATE", String(bad));
  }
  assert.ok(!checkRing(null).valid);
});
test("self-intersection: dasi (bow-tie) dan cincin bersentuhan ditolak; bentuk-L cekung sah", () => {
  const p = makeProjection(O);
  const bow = [[0, 0], [10, 10], [10, 0], [0, 10]].map(([x, y]) => p.toLngLat(x, y));
  const r = buildPolygon(bow);
  assert.ok(!r.valid && r.issues[0].code === "SELF_INTERSECTION");
  assert.ok(hasSelfIntersection(closeRing(bow)));
  const pinch = [[0, 0], [10, 0], [10, 10], [5, 0], [0, 10]].map(([x, y]) => p.toLngLat(x, y)); // menyentuh ruas lain
  assert.ok(!buildPolygon(pinch).valid);
  const L = [[0, 0], [100, 0], [100, 50], [50, 50], [50, 100], [0, 100]].map(([x, y]) => p.toLngLat(x, y));
  const lv = buildPolygon(L);
  assert.ok(lv.valid && rel(lv.areaM2, 7500) < 0.001);
});
test("orientasi dinormalkan berlawanan jarum jam dan presisi koordinat dipertahankan", () => {
  const cw = rect(O, 0, 0, 30, 30).reverse();
  const r = buildPolygon(cw);
  assert.ok(r.valid);
  if (r.valid) {
    const ring = r.geometry.coordinates[0];
    const p = makeProjection(ring[0]);
    const xy = ring.map(p.toXY);
    let s = 0; for (let i = 0; i < xy.length - 1; i++) s += xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
    assert.ok(s > 0);
  }
  const precise: Position[] = [[100.123456789012, -2.987654321098], [100.123556789012, -2.987654321098], [100.123556789012, -2.987554321098]];
  const pr = buildPolygon(precise);
  assert.ok(pr.valid);
  if (pr.valid) for (const q of precise) assert.ok(pr.geometry.coordinates[0].some((c) => c[0] === q[0] && c[1] === q[1]));
});
test("checkPolygon: hanya Polygon satu cincin", () => {
  assert.ok(!checkPolygon({ type: "Point", coordinates: [0, 0] }).valid);
  assert.ok(!checkPolygon({ type: "Polygon", coordinates: [] }).valid);
  const ring = closeRing(rect(O, 0, 0, 10, 10));
  assert.ok(!checkPolygon({ type: "Polygon", coordinates: [ring, ring] }).valid); // lubang tidak didukung
  assert.ok(checkPolygon({ type: "Polygon", coordinates: [ring] }).valid);
  assert.equal(previewAreaM2(rect(O, 0, 0, 10, 10)) !== null, true);
  assert.equal(previewAreaM2(rect(O, 0, 0, 10, 10).slice(0, 2)), null);
});

/* ── Overlap ── */
const sq = (x: number, y: number, w = 100, h = 100) => geo(rect(O, x, y, w, h));
test("overlap: tidak berhubungan → null", () => {
  assert.equal(assessOverlap(sq(0, 0), sq(500, 500)), null);
  assert.equal(assessOverlap(sq(0, 0), sq(105, 0)), null); // celah 5 m > toleransi 1 m
});
test("overlap: berbagi batas, deviasi kecil, tumpang tindih nyata, duplikat — dibedakan", () => {
  const shared = assessOverlap(sq(0, 0), sq(100, 0));
  assert.equal(shared?.kind, "shared-boundary");
  const minor = assessOverlap(sq(0, 0), sq(99.5, 0));
  assert.equal(minor?.kind, "minor-deviation");
  const real = assessOverlap(sq(0, 0), sq(50, 0));
  assert.equal(real?.kind, "overlap");
  assert.ok(real && Math.abs(real.ratio - 0.5) < 0.03 && Math.abs(real.overlapAreaM2 - 5000) < 250);
  const dup = assessOverlap(sq(0, 0), sq(0.2, 0.2));
  assert.equal(dup?.kind, "duplicate");
  const inside = assessOverlap(sq(0, 0, 100, 100), sq(30, 30, 20, 20));
  assert.equal(inside?.kind, "overlap");
  assert.ok(inside && inside.ratio > 0.95);
});
test("toleransi overlap dapat dikonfigurasi", () => {
  assert.equal(assessOverlap(sq(0, 0), sq(97, 0))?.kind, "overlap"); // 3 m irisan, toleransi 1 m
  assert.equal(assessOverlap(sq(0, 0), sq(97, 0), { toleranceM: 5 })?.kind, "minor-deviation");
  assert.equal(assessOverlap(sq(0, 0), sq(105, 0), { toleranceM: 6 })?.kind, "shared-boundary");
});
