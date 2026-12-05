import { test } from "node:test";
import assert from "node:assert/strict";
import { initialSurvey, surveyReducer, type Fix, type SurveyAction, type SurveyState } from "../../src/features/ipit/land/survey";
import { makeProjection, buildPolygon } from "../../src/features/ipit/land/geometry";
import { autoStepM, backNearStart, cleanTrack, removeLoops, simplifyTrack } from "../../src/features/ipit/land/track";
import { buildMapData } from "../../src/features/ipit/land/mapdata";
import type { Position, SurveyVertex } from "../../src/features/ipit/land/types";

// Jejak sintetis di bidang lokal (meter) — bukan data lapangan.
const P = makeProjection([107.6, -6.9] as Position);
const T0 = Date.parse("2026-12-06T00:00:00Z");
const fixAt = (x: number, y: number, acc: number | null = 4, t = T0): Fix => { const [lng, lat] = P.toLngLat(x, y); return { lat, lng, accuracyM: acc, timestamp: t }; };
const run = (s: SurveyState, ...a: SurveyAction[]) => a.reduce(surveyReducer, s);
const vx = (x: number, y: number): SurveyVertex => { const [lng, lat] = P.toLngLat(x, y); return { lng, lat, accuracyM: 4, recordedAt: new Date(T0).toISOString(), lowAccuracy: false }; };
/** Berjalan mengelilingi persegi 50×50 m setiap 1 m, dengan goyangan GPS ±0,4 m (deterministik). */
function walkSquare(step = 1, wobble = 0.4): [number, number][] {
  const pts: [number, number][] = []; let k = 0;
  const j = () => (Math.sin(k++ * 12.9898) * 43758.5453 % 1) * wobble;
  for (let x = 0; x < 50; x += step) pts.push([x + j(), j()]);
  for (let y = 0; y < 50; y += step) pts.push([50 + j(), y + j()]);
  for (let x = 50; x > 0; x -= step) pts.push([x + j(), 50 + j()]);
  for (let y = 50; y > 0; y -= step) pts.push([j(), y + j()]);
  return pts;
}

test("JEJAK OTOMATIS: garis mengikuti langkah tanpa tombol; belokan ikut terekam; titik rapat & goyangan saat diam tidak menjadi titik", () => {
  let s = run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) }, { type: "START", mode: "otomatis" });
  assert.equal(s.mode, "otomatis");
  s = surveyReducer(s, { type: "FIX", fix: fixAt(0, 0) });
  assert.equal(s.vertices.length, 1, "posisi pertama langsung menjadi titik awal");
  for (let i = 0; i < 20; i++) s = surveyReducer(s, { type: "FIX", fix: fixAt((i % 3) * 0.5, (i % 2) * 0.5) }); // diam, GPS goyang ±0,5 m
  assert.equal(s.vertices.length, 1, "diam di tempat tidak menambah titik");
  for (const [x, y] of walkSquare()) s = surveyReducer(s, { type: "FIX", fix: fixAt(x, y) });
  assert.ok(s.vertices.length > 50 && s.vertices.length < 120, `titik otomatis sepanjang jejak: ${s.vertices.length}`);
  assert.equal(autoStepM(4), 1.5); assert.equal(autoStepM(10), 3); assert.equal(autoStepM(40), 3, "dibatasi 3 m agar garis tetap mengikuti walau akurasi sedang"); assert.equal(autoStepM(null), 1.5);
});

test("JEJAK OTOMATIS: akurasi rendah dilewati (tidak dicatat diam-diam) dan diberi tahu; manual tetap butuh tombol", () => {
  let s = run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) }, { type: "START", mode: "otomatis" }, { type: "FIX", fix: fixAt(0, 0) });
  s = surveyReducer(s, { type: "FIX", fix: fixAt(30, 0, 45) });
  assert.equal(s.vertices.length, 1); assert.equal(s.skippedLow, 1); assert.match(s.notice!, /Menunggu akurasi GPS/);
  s = surveyReducer(s, { type: "FIX", fix: fixAt(30, 0, 4) });
  assert.equal(s.vertices.length, 2); assert.equal(s.notice, null, "pemberitahuan hilang setelah akurasi membaik");
  // jeda: tidak merekam
  s = run(s, { type: "PAUSE" }, { type: "FIX", fix: fixAt(60, 0) }); assert.equal(s.vertices.length, 2);
  // mode manual: FIX tidak menambah titik tanpa ADD
  let m = run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) }, { type: "START" }, { type: "FIX", fix: fixAt(30, 0) });
  assert.equal(m.mode, "manual"); assert.equal(m.vertices.length, 0);
  m = surveyReducer(m, { type: "ADD" }); assert.equal(m.vertices.length, 1);
});

test("TUTUP JEJAK: dirapikan menjadi poligon valid berisi titik GPS asli; luas ≈ 2.500 m²; jalan melewati titik awal & simpul kecil dipotong", () => {
  let s = run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) }, { type: "START", mode: "otomatis" });
  // jalan memutar, lalu MELEWATI titik awal 6 m (jejak memotong dirinya) + satu simpul kecil di sisi utara
  const pts = walkSquare();
  const loopAt = pts.findIndex(([x, y]) => y > 49 && x < 30);
  pts.splice(loopAt, 0, [28, 53], [25, 53], [25, 49], [28, 47]);
  for (const [x, y] of [...pts, [0, 0], [3, 0.2], [6, 0]] as [number, number][]) s = surveyReducer(s, { type: "FIX", fix: fixAt(x, y) });
  const raw = s.vertices;
  assert.equal(buildPolygon(raw.map((v) => [v.lng, v.lat])).valid, false, "jejak mentah memotong dirinya");
  s = surveyReducer(s, { type: "CLOSE" });
  assert.equal(s.phase, "ditutup", JSON.stringify(s.issues));
  assert.ok(s.closed!.areaM2 > 2300 && s.closed!.areaM2 < 2700, `luas ${s.closed!.areaM2}`);
  assert.ok(s.vertices.length < raw.length, "titik berlebih dibuang");
  assert.ok(s.vertices.filter((v) => !raw.includes(v)).length <= 3, "titik GPS asli + paling banyak beberapa titik potong pada garis jejak");
});

test("track: Douglas–Peucker mempertahankan sudut; removeLoops memilih bagian terluas; saran kembali ke titik awal", () => {
  const line = [vx(0, 0), vx(10, 0.1), vx(20, 0), vx(30, 0.1), vx(40, 0), vx(40, 40)];
  assert.deepEqual(simplifyTrack(line, 1).map((v) => line.indexOf(v)), [0, 4, 5]);
  const bow = [vx(0, 0), vx(40, 0), vx(40, 40), vx(0, 40), vx(0, 20), vx(-3, 22), vx(-3, 18), vx(1, 21)];
  const fixed = removeLoops(bow); assert.ok(buildPolygon(fixed.map((v) => [v.lng, v.lat])).valid); assert.ok(fixed.length < bow.length);
  assert.ok(cleanTrack(bow).length >= 3);
  const walked = walkSquare(5).map(([x, y]) => vx(x, y));
  const [lng, lat] = P.toLngLat(2, 1);
  assert.equal(backNearStart(walked, { lng, lat, accuracyM: 4 }), true);
  const [lng2, lat2] = P.toLngLat(25, 25);
  assert.equal(backNearStart(walked, { lng: lng2, lat: lat2, accuracyM: 4 }), false);
  assert.equal(backNearStart(walked.slice(0, 3), { lng, lat, accuracyM: 4 }), false, "terlalu pendek");
});

test("peta mode jejak: hanya titik awal ditandai + garis bantu penutup; mode manual menandai semua titik", () => {
  const v = [vx(0, 0), vx(10, 0), vx(10, 10), vx(0, 10)];
  const auto = buildMapData({ vertices: v, markers: "start" });
  const [clng, clat] = P.toLngLat(5, 12);
  const live = buildMapData({ vertices: v, markers: "start", current: { lng: clng, lat: clat } });
  const track = live.features.find((f) => f.properties.kind === "draft" && f.properties.label !== "penutup")!;
  assert.deepEqual((track.geometry as { coordinates: number[][] }).coordinates.at(-1), [clng, clat], "garis tersambung ke posisi sekarang");
  const one = buildMapData({ vertices: [v[0]!], markers: "start", current: { lng: clng, lat: clat } });
  assert.equal(one.features.filter((f) => f.geometry.type === "LineString").length, 1, "satu titik + posisi sekarang sudah membentuk garis");
  assert.equal(auto.features.filter((f) => f.properties.kind === "vertex").length, 1);
  assert.equal(auto.features.filter((f) => f.properties.label === "penutup").length, 1);
  const man = buildMapData({ vertices: v });
  assert.equal(man.features.filter((f) => f.properties.kind === "vertex").length, 4);
  assert.equal(man.features.filter((f) => f.properties.label === "penutup").length, 0);
});
