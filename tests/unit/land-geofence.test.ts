import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGeofence, distanceOutsideM } from "../../src/features/ipit/land/geofence";
import { makeProjection } from "../../src/features/ipit/land/geometry";
import type { PolygonGeometry } from "../../src/features/ipit/land/types";

const P = makeProjection([107.6, -6.9]);
const at = (x: number, y: number) => { const [lng, lat] = P.toLngLat(x, y); return { lat, lng }; };
const SQ: PolygonGeometry = { type: "Polygon", coordinates: [[[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]].map(([x, y]) => P.toLngLat(x!, y!))] };

test("geofence: di dalam = 0 m; di luar = jarak ke batas; toleransi 5 m", () => {
  assert.equal(distanceOutsideM(SQ, at(20, 20)), 0);
  assert.ok(Math.abs(distanceOutsideM(SQ, at(43, 20)) - 3) < 0.05);
  assert.ok(Math.abs(distanceOutsideM(SQ, at(43, 44)) - 5) < 0.05, "di luar sudut: jarak ke titik sudut");
  assert.equal(checkGeofence(SQ, at(44.9, 20), 5).ok, true);
  assert.equal(checkGeofence(SQ, at(45.2, 20), 5).ok, false);
  assert.equal(checkGeofence(SQ, at(-30, -30), 5).ok, false);
});
