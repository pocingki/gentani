"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { MAP_SATELLITE_STYLE_URL, MAP_STYLE_URL } from "@/config/land";
import { boundsOfData, type MapData } from "@/features/ipit/land/mapdata";

/**
 * Kanvas MapLibre GL JS. Dimuat dinamis (hanya di browser). Gaya peta berasal dari
 * NEXT_PUBLIC_MAP_STYLE_URL — tidak ada kunci rahasia di env publik. Komponen ini hanya menggambar `data`.
 */
export function LandMapCanvas({ data, label, height = 420, fit = true, follow = null, onReady }: {
  data: MapData; label: string; height?: number; fit?: boolean;
  /** Ikuti posisi ini (mode jejak): peta digeser tanpa animasi hanya bila posisi mendekati tepi layar; zoom tidak diubah-ubah. */
  follow?: { lng: number; lat: number } | null; onReady?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const readyRef = useRef(false);
  const latest = useRef({ data, fit });
  useEffect(() => { latest.current = { data, fit }; }); // ref diperbarui setelah commit (tidak menulis ref saat render)
  const [error, setError] = useState<string | null>(null);
  const [sat, setSat] = useState(false);
  const styleUrl = sat && MAP_SATELLITE_STYLE_URL ? MAP_SATELLITE_STYLE_URL : MAP_STYLE_URL;

  useEffect(() => {
    let cancelled = false;
    let map: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    readyRef.current = false;
    (async () => {
      try {
        const ml = await import("maplibre-gl"); // maplibre-gl 6.x: ESM, named export saja (tanpa default)
        if (cancelled || !box.current) return;
        // Worker disajikan dari situs sendiri (public/vendor, disalin saat build); ?v= menyegarkan cache saat versi berganti.
        ml.setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
        map = new ml.Map({ container: box.current, style: styleUrl, center: [118, -2], zoom: 3.5, attributionControl: { compact: true } });
        mapRef.current = map;
        map.addControl(new ml.NavigationControl({ showCompass: true }), "top-right");
        map.addControl(new ml.ScaleControl({ unit: "metric" }), "bottom-left");
        map.addControl(new ml.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), "top-right");
        map.on("error", (e: { error?: Error }) => { if (!readyRef.current) setError(e.error?.message ?? "Gaya peta gagal dimuat."); });
        // Atribusi peta wajib menurut lisensi OpenStreetMap/OpenFreeMap: tetap ada, tetapi diciutkan menjadi ikon ⓘ (dibuka bila diketuk).
        const collapseAttrib = () => box.current?.querySelectorAll(".maplibregl-ctrl-attrib").forEach((el) => { el.removeAttribute("open"); el.classList.remove("maplibregl-compact-show"); });
        map.on("resize", collapseAttrib);
        map.on("load", () => {
          if (cancelled) return;
          collapseAttrib();
          readyRef.current = true;
          setError(null);
          map.addSource("land", { type: "geojson", data: latest.current.data });
          map.addLayer({ id: "land-fill", type: "fill", source: "land", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ["match", ["get", "kind"], "pending", "#d9a521", "draft", "#75A96B", "#176B45"], "fill-opacity": 0.28 } });
          map.addLayer({ id: "land-line", type: "line", source: "land", filter: ["any", ["==", ["geometry-type"], "Polygon"], ["==", ["geometry-type"], "LineString"]], paint: { "line-color": ["match", ["get", "kind"], "pending", "#a77a0c", "#104B34"], "line-width": 3, "line-dasharray": ["case", ["==", ["get", "label"], "penutup"], ["literal", [1, 2]], ["literal", [1, 0]]] } });
          map.addLayer({ id: "land-vertex", type: "circle", source: "land", filter: ["==", ["get", "kind"], "vertex"], paint: { "circle-radius": 6, "circle-color": ["case", ["get", "low"], "#d9a521", "#ffffff"], "circle-stroke-color": "#104B34", "circle-stroke-width": 2 } });
          map.addLayer({ id: "land-current", type: "circle", source: "land", filter: ["==", ["get", "kind"], "current"], paint: { "circle-radius": 8, "circle-color": "#1d6fd1", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
          const b = boundsOfData(latest.current.data);
          if (b && latest.current.fit) map.fitBounds(b, { padding: 48, maxZoom: 19, duration: 0 });
          onReady?.();
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Peta gagal dimuat.");
      }
    })();
    return () => { cancelled = true; try { map?.remove(); } catch { /* sudah dilepas */ } mapRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleUrl]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    m.getSource("land")?.setData(data);
    if (follow) {
      if (m.getZoom() < 16) { m.jumpTo({ center: [follow.lng, follow.lat], zoom: 18 }); return; }
      const p = m.project([follow.lng, follow.lat]); const c = m.getCanvas(); const w = c.clientWidth, h = c.clientHeight;
      if (p.x < w * 0.2 || p.x > w * 0.8 || p.y < h * 0.2 || p.y > h * 0.8) m.jumpTo({ center: [follow.lng, follow.lat] });
      return;
    }
    const b = boundsOfData(data);
    if (b && fit) m.fitBounds(b, { padding: 48, maxZoom: 19, duration: 300 });
  }, [data, fit, follow]);

  if (error) return (
    <div role="alert" className="rounded-xl border border-[#e0b4ab] bg-[#fbeeeb] p-5 text-sm text-[#7a2517]">
      <p className="font-semibold">Peta tidak dapat ditampilkan.</p>
      <p className="mt-1">{error}</p>
      <p className="mt-2">Periksa koneksi internet lalu muat ulang halaman. Pengukuran GPS tetap berjalan tanpa peta.</p>
    </div>
  );
  return (
    <div className="relative">
      <div ref={box} role="region" aria-label={label} data-testid="map-canvas" style={{ height }} className="w-full overflow-hidden rounded-xl border border-mist bg-paper" />
      {MAP_SATELLITE_STYLE_URL && (
        <button type="button" onClick={() => setSat((s) => !s)} aria-pressed={sat} className="absolute bottom-3 right-3 min-h-10 rounded-full bg-white px-4 text-sm font-semibold shadow ring-1 ring-mist hover:bg-paper">
          {sat ? "Peta standar" : "Citra satelit"}
        </button>
      )}
    </div>
  );
}
