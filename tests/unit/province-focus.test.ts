import { test } from "node:test";
import assert from "node:assert/strict";
import { provinceBounds, provinceKey } from "../../src/components/dashboard/home/provinceKey";

const item = (province: string | null, ring: number[][]) => ({ id: "x", landId: null, name: "L", province, regency: null, areaM2: null, verifiedAt: null, centroid: [0, 0] as [number, number], geometry: { type: "Polygon" as const, coordinates: [ring] } });

test("peta nasional: provinsi dari tabel dicocokkan tanpa beda huruf/spasi; batas mencakup semua poligon provinsi itu saja", () => {
  assert.equal(provinceKey("  Jawa   Barat "), "jawa barat"); assert.equal(provinceKey(null), "");
  const items = [
    item("Jawa Barat", [[107.6, -6.9], [107.61, -6.9], [107.61, -6.89], [107.6, -6.9]]),
    item("jawa barat", [[106.8, -6.6], [106.81, -6.6], [106.81, -6.59], [106.8, -6.6]]),
    item("Jawa Timur", [[112.7, -7.3], [112.71, -7.3], [112.71, -7.29], [112.7, -7.3]]),
  ];
  assert.deepEqual(provinceBounds(items, "Jawa Barat"), [[106.8, -6.9], [107.61, -6.59]]);
  assert.equal(provinceBounds(items, "Bali"), null, "provinsi tanpa lahan terverifikasi → tidak ada batas");
});
