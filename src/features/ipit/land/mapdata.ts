import type { PolygonGeometry, Position, SurveyVertex } from "./types";

/** Data GeoJSON untuk peta (MapLibre) — murni, dapat diuji. `kind` dipakai untuk gaya layer. */
export type MapKind = "active" | "pending" | "draft" | "vertex" | "current";
export type MapFeature = { type: "Feature"; properties: { kind: MapKind; label?: string; low?: boolean }; geometry: { type: "Polygon"; coordinates: Position[][] } | { type: "Point"; coordinates: Position } | { type: "LineString"; coordinates: Position[] } };
export type MapData = { type: "FeatureCollection"; features: MapFeature[] };

export function buildMapData(o: { geometry?: PolygonGeometry | null; pending?: PolygonGeometry | null; vertices?: SurveyVertex[]; closedDraft?: PolygonGeometry | null; current?: { lng: number; lat: number } | null; markers?: "all" | "start" }): MapData {
  const f: MapFeature[] = [];
  if (o.geometry) f.push({ type: "Feature", properties: { kind: "active" }, geometry: o.geometry });
  if (o.pending) f.push({ type: "Feature", properties: { kind: "pending" }, geometry: o.pending });
  if (o.closedDraft) f.push({ type: "Feature", properties: { kind: "draft" }, geometry: o.closedDraft });
  else if (o.vertices && (o.vertices.length >= 2 || (o.markers === "start" && o.current && o.vertices.length >= 1))) {
    // mode jejak: garis langsung tersambung ke posisi SEKARANG (tidak menunggu titik berikutnya tercatat)
    const live = o.markers === "start" && o.current ? [[o.current.lng, o.current.lat] as Position] : [];
    f.push({ type: "Feature", properties: { kind: "draft" }, geometry: { type: "LineString", coordinates: [...o.vertices.map((v) => [v.lng, v.lat] as Position), ...live] } });
    // garis bantu putus-putus dari ujung jejak kembali ke titik awal (bentuk poligon bila ditutup sekarang)
    if (o.markers === "start" && o.vertices.length >= 3) { const a = o.current ?? o.vertices[o.vertices.length - 1]!, b = o.vertices[0]!; f.push({ type: "Feature", properties: { kind: "draft", label: "penutup" }, geometry: { type: "LineString", coordinates: [[a.lng, a.lat], [b.lng, b.lat]] } }); }
  }
  // mode jejak otomatis: ratusan titik → hanya titik awal yang ditandai (garis sudah menunjukkan jejak)
  (o.markers === "start" && !o.closedDraft ? (o.vertices ?? []).slice(0, 1) : o.vertices ?? []).forEach((v, i) => f.push({ type: "Feature", properties: { kind: "vertex", label: String(i + 1), low: v.lowAccuracy }, geometry: { type: "Point", coordinates: [v.lng, v.lat] } }));
  if (o.current) f.push({ type: "Feature", properties: { kind: "current" }, geometry: { type: "Point", coordinates: [o.current.lng, o.current.lat] } });
  return { type: "FeatureCollection", features: f };
}

/** [[barat, selatan], [timur, utara]] dari seluruh fitur; null bila kosong. */
export function boundsOfData(d: MapData): [Position, Position] | null {
  const pts: Position[] = [];
  for (const ft of d.features) {
    const g = ft.geometry;
    if (g.type === "Point") pts.push(g.coordinates);
    else if (g.type === "LineString") pts.push(...g.coordinates);
    else pts.push(...g.coordinates[0]);
  }
  if (!pts.length) return null;
  return [[Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))], [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]];
}
