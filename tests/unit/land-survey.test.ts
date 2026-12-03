import { test } from "node:test";
import assert from "node:assert/strict";
import { initialSurvey, lowAccuracyCount, previewArea, startWatch, surveyReducer, type Fix, type GeolocationLike, type SurveyAction, type SurveyState } from "../../src/features/ipit/land/survey";
import { makeProjection } from "../../src/features/ipit/land/geometry";
import type { Position } from "../../src/features/ipit/land/types";

const O: Position = [100, -2];
const P = makeProjection(O);
const T0 = Date.parse("2026-12-01T00:00:00Z");
const fixAt = (x: number, y: number, acc: number | null = 5, t = T0): Fix => { const [lng, lat] = P.toLngLat(x, y); return { lat, lng, accuracyM: acc, timestamp: t }; };
const run = (s: SurveyState, ...a: SurveyAction[]) => a.reduce(surveyReducer, s);
const recording = () => run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) }, { type: "START" });
const addAt = (s: SurveyState, x: number, y: number, acc = 5, t = T0) => run(s, { type: "FIX", fix: fixAt(x, y, acc, t) }, { type: "ADD" });

test("izin diberikan: fix pertama menandai granted dan sinyal ok; START merekam", () => {
  const s = run(initialSurvey, { type: "FIX", fix: fixAt(0, 0) });
  assert.equal(s.permission, "granted"); assert.equal(s.signal, "ok");
  assert.equal(surveyReducer(s, { type: "START" }).phase, "merekam");
});
test("izin ditolak: START diblokir dan ada instruksi", () => {
  const s = run(initialSurvey, { type: "FIX_ERROR", code: 1 }, { type: "START" });
  assert.equal(s.permission, "denied"); assert.equal(s.phase, "siap"); assert.match(s.notice ?? "", /izin lokasi ditolak/i);
});
test("GPS tidak tersedia: startWatch tanpa Geolocation memanggil unavailable; permission unavailable memblokir START", () => {
  let called = 0;
  startWatch(undefined, { fix: () => {}, error: () => {}, unavailable: () => called++ });
  assert.equal(called, 1);
  const s = run(initialSurvey, { type: "PERMISSION", value: "unavailable" }, { type: "START" });
  assert.equal(s.phase, "siap");
});
test("timeout dan posisi tidak tersedia: sinyal ditandai, titik tidak dicatat", () => {
  let s = run(recording(), { type: "FIX_ERROR", code: 3 });
  assert.equal(s.signal, "timeout");
  s = surveyReducer(s, { type: "ADD" });
  assert.equal(s.vertices.length, 0); assert.ok(s.notice);
  s = run(recording(), { type: "FIX_ERROR", code: 2 });
  assert.equal(s.signal, "lost");
});
test("akurasi rendah TIDAK dicatat diam-diam: perlu konfirmasi eksplisit dan ditandai lowAccuracy", () => {
  let s = recording();
  s = addAt(s, 0, 0, 60);
  assert.equal(s.vertices.length, 0); assert.ok(s.pendingLowAccuracy); assert.equal(s.signal, "low-accuracy");
  assert.equal(surveyReducer(s, { type: "CANCEL_LOW" }).pendingLowAccuracy, null);
  const c = surveyReducer(s, { type: "CONFIRM_LOW" });
  assert.equal(c.vertices.length, 1); assert.equal(c.vertices[0].lowAccuracy, true); assert.equal(c.vertices[0].accuracyM, 60);
  assert.equal(lowAccuracyCount(c), 1);
  const unknown = addAt(run(initialSurvey, { type: "FIX", fix: fixAt(0, 0, null) }, { type: "START" }), 0, 0, NaN as unknown as number);
  assert.ok(unknown.pendingLowAccuracy || unknown.vertices.length === 0); // akurasi tak diketahui = rendah
});
test("sinyal hilang: TICK menandai lost bila pembaruan berhenti; ADD ditolak; titik lama tetap", () => {
  let s = addAt(recording(), 0, 0);
  assert.equal(s.vertices.length, 1);
  s = surveyReducer(s, { type: "TICK", now: T0 + 30_000 });
  assert.equal(s.signal, "lost"); assert.match(s.notice ?? "", /sinyal gps hilang/i);
  s = surveyReducer(s, { type: "ADD" });
  assert.equal(s.vertices.length, 1);
  s = surveyReducer(s, { type: "FIX", fix: fixAt(10, 0, 5, T0 + 31_000) });
  assert.equal(s.signal, "ok"); // pulih
});
test("jeda dan lanjut: ADD diblokir saat jeda", () => {
  let s = addAt(recording(), 0, 0);
  s = surveyReducer(s, { type: "PAUSE" });
  assert.equal(s.phase, "jeda");
  assert.equal(addAt(s, 20, 0).vertices.length, 1);
  s = surveyReducer(s, { type: "RESUME" });
  assert.equal(s.phase, "merekam");
  assert.equal(addAt(s, 20, 0).vertices.length, 2);
});
test("urungkan titik terakhir dan hapus titik tertentu", () => {
  let s = recording();
  s = addAt(s, 0, 0); s = addAt(s, 30, 0); s = addAt(s, 30, 30); s = addAt(s, 0, 30);
  assert.equal(s.vertices.length, 4);
  s = surveyReducer(s, { type: "UNDO" }); assert.equal(s.vertices.length, 3);
  s = surveyReducer(s, { type: "REMOVE", index: 1 });
  assert.equal(s.vertices.length, 2);
  assert.equal(surveyReducer(s, { type: "REMOVE", index: 9 }).vertices.length, 2);
  assert.equal(surveyReducer(initialSurvey, { type: "UNDO" }).vertices.length, 0);
});
test("koordinat tidak valid dari perangkat diabaikan; titik terlalu dekat ditolak", () => {
  let s = recording();
  const before = s.lastFix;
  s = surveyReducer(s, { type: "FIX", fix: { lat: 95, lng: 0, accuracyM: 5, timestamp: T0 } });
  assert.deepEqual(s.lastFix, before); assert.match(s.notice ?? "", /tidak valid/);
  s = surveyReducer(s, { type: "FIX", fix: { lat: NaN, lng: 0, accuracyM: 5, timestamp: T0 } });
  assert.deepEqual(s.lastFix, before);
  s = addAt(recording(), 0, 0); s = addAt(s, 0.5, 0);
  assert.equal(s.vertices.length, 1); assert.match(s.notice ?? "", /terlalu dekat/);
});
test("tutup poligon: valid menghasilkan geometri dan luas; <3 titik dan dasi ditolak; setelah tutup tidak bisa ubah titik", () => {
  let s = recording();
  s = addAt(s, 0, 0); s = addAt(s, 100, 0);
  assert.equal(surveyReducer(s, { type: "CLOSE" }).issues[0].code, "TOO_FEW_VERTICES");
  s = addAt(s, 100, 100); s = addAt(s, 0, 100);
  assert.ok(Math.abs((previewArea(s) ?? 0) - 10000) < 20);
  const c = surveyReducer(s, { type: "CLOSE" });
  assert.equal(c.phase, "ditutup"); assert.ok(c.closed && Math.abs(c.closed.areaM2 - 10000) < 20);
  assert.equal(surveyReducer(c, { type: "UNDO" }).vertices.length, 4);
  assert.equal(addAt(c, 50, 50).vertices.length, 4);
  const re = surveyReducer(c, { type: "REOPEN" });
  assert.equal(re.phase, "jeda"); assert.equal(re.closed, null);
  let bow = recording();
  bow = addAt(bow, 0, 0); bow = addAt(bow, 100, 100); bow = addAt(bow, 100, 0); bow = addAt(bow, 0, 100);
  const bc = surveyReducer(bow, { type: "CLOSE" });
  assert.equal(bc.phase, "merekam"); assert.equal(bc.issues[0].code, "SELF_INTERSECTION"); assert.equal(previewArea(bow), null);
});
test("RESTORE mengembalikan titik dan status tertutup dari draf", () => {
  let s = recording();
  for (const [x, y] of [[0, 0], [60, 0], [60, 60], [0, 60]]) s = addAt(s, x, y);
  const closed = surveyReducer(s, { type: "CLOSE" });
  const r = surveyReducer(initialSurvey, { type: "RESTORE", vertices: closed.vertices, closed: true });
  assert.equal(r.phase, "ditutup"); assert.ok(r.closed);
  const r2 = surveyReducer(initialSurvey, { type: "RESTORE", vertices: closed.vertices.slice(0, 2), closed: true });
  assert.equal(r2.phase, "jeda"); assert.equal(r2.closed, null); assert.equal(r2.vertices.length, 2);
});
test("startWatch meneruskan fix, memetakan kode galat, dan menghentikan pemantauan", () => {
  const log: string[] = [];
  let ok!: Parameters<GeolocationLike["watchPosition"]>[0]; let err!: Parameters<GeolocationLike["watchPosition"]>[1]; let opts: object | undefined;
  const geo: GeolocationLike = { watchPosition: (a, b, o) => { ok = a; err = b; opts = o; return 7; }, clearWatch: (id) => log.push("clear" + id) };
  const fixes: Fix[] = []; const errs: number[] = [];
  const stop = startWatch(geo, { fix: (f) => fixes.push(f), error: (c) => errs.push(c), unavailable: () => {} });
  ok({ coords: { latitude: -2, longitude: 100, accuracy: 12 }, timestamp: 5 });
  err({ code: 1 }); err({ code: 3 }); err({ code: 2 });
  assert.deepEqual(fixes, [{ lat: -2, lng: 100, accuracyM: 12, timestamp: 5 }]); assert.deepEqual(errs, [1, 3, 2]);
  assert.deepEqual(opts, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  stop(); assert.deepEqual(log, ["clear7"]);
});
