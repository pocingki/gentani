"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { MAP_SATELLITE_STYLE_URL, MAP_STYLE_URL } from "@/config/land";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import type { NationalLandMapItem } from "@/features/ipit/dashboard/types";
import { provinceBounds, provinceKey } from "./provinceKey";

/** Batas daratan Indonesia (Sabang–Merauke, Miangas–Rote) untuk tampilan awal. */
const INDONESIA: [[number, number], [number, number]] = [[94.7, -11.2], [141.2, 6.3]];

/**
 * Peta nasional MapLibre: seluruh Indonesia + lahan terverifikasi. Pada zoom jauh lahan tampil sebagai titik
 * (poligon sawah terlalu kecil untuk terlihat); saat diperbesar tampil poligon batas lahan. Klik → ringkasan + tautan detail.
 */
export function NationalLandMapCanvas({ items, height = 480, focus = null }: { items: NationalLandMapItem[]; height?: number; /** Provinsi yang disorot: peta diperbesar ke poligon lahannya. null = seluruh Indonesia. */ focus?: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [sat, setSat] = useState(false);
  const styleUrl = sat && MAP_SATELLITE_STYLE_URL ? MAP_SATELLITE_STYLE_URL : MAP_STYLE_URL;
  const latest = useRef(items);
  useEffect(() => { latest.current = items; });
  const mapRef = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const focusRef = useRef(focus);
  /** Perbesar ke provinsi (atau kembali ke seluruh Indonesia) + sorot poligonnya. */
  const applyFocus = (m: any, f: string | null, animate: boolean) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const k = provinceKey(f);
    const hl = ["==", ["get", "pk"], k];
    m.setPaintProperty("land-fill", "fill-color", f ? ["case", hl, "#e07b00", "#176B45"] : "#176B45");
    m.setPaintProperty("land-fill", "fill-opacity", f ? ["case", hl, 0.5, 0.2] : 0.35);
    m.setPaintProperty("land-point", "circle-color", f ? ["case", hl, "#e07b00", "#176B45"] : "#176B45");
    m.setPaintProperty("land-point", "circle-radius", f ? ["case", hl, ["interpolate", ["linear"], ["zoom"], 3, 7, 10, 10], ["interpolate", ["linear"], ["zoom"], 3, 3, 10, 6]] : ["interpolate", ["linear"], ["zoom"], 3, 4, 10, 7]);
    const b = f ? provinceBounds(latest.current, f) : INDONESIA;
    if (b) m.fitBounds(b, { padding: 48, maxZoom: 17, duration: animate ? 900 : 0 });
  };
  useEffect(() => {
    focusRef.current = focus;
    const m = mapRef.current; if (m && m.isStyleLoaded() && m.getLayer("land-fill")) applyFocus(m, focus, true);
  }, [focus]);

  useEffect(() => {
    let cancelled = false; let ready = false;
    let map: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !box.current) return;
        ml.setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
        map = new ml.Map({ container: box.current, style: styleUrl, bounds: INDONESIA, fitBoundsOptions: { padding: 16 }, attributionControl: { compact: true } });
        mapRef.current = map;
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(new ml.ScaleControl({ unit: "metric" }), "bottom-left");
        map.on("error", (e: { error?: Error }) => { if (!ready) setError(e.error?.message ?? "Gaya peta gagal dimuat."); });
        // Atribusi wajib (OpenStreetMap/OpenFreeMap) tetap ada, diciutkan menjadi ikon ⓘ.
        const collapse = () => box.current?.querySelectorAll(".maplibregl-ctrl-attrib").forEach((el) => { el.removeAttribute("open"); el.classList.remove("maplibregl-compact-show"); });
        map.on("resize", collapse);
        map.on("load", () => {
          if (cancelled) return;
          ready = true; collapse(); setError(null);
          const list = latest.current;
          map.addSource("lands", { type: "geojson", data: { type: "FeatureCollection", features: list.map((l) => ({ type: "Feature", properties: { id: l.id, pk: provinceKey(l.province) }, geometry: l.geometry })) } });
          map.addSource("land-points", { type: "geojson", data: { type: "FeatureCollection", features: list.map((l) => ({ type: "Feature", properties: { id: l.id, pk: provinceKey(l.province) }, geometry: { type: "Point", coordinates: l.centroid } })) } });
          map.addLayer({ id: "land-fill", type: "fill", source: "lands", minzoom: 11, paint: { "fill-color": "#176B45", "fill-opacity": 0.35 } });
          map.addLayer({ id: "land-line", type: "line", source: "lands", minzoom: 11, paint: { "line-color": "#104B34", "line-width": 2 } });
          map.addLayer({ id: "land-point", type: "circle", source: "land-points", maxzoom: 13, paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 4, 10, 7], "circle-color": "#176B45", "circle-opacity": 0.9, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } });
          if (focusRef.current) applyFocus(map, focusRef.current, false);
          const byId = new Map(list.map((l) => [l.id, l]));
          const open = (e: { features?: { properties?: { id?: string } }[]; lngLat: unknown }) => {
            const l = byId.get(String(e.features?.[0]?.properties?.id ?? "")); if (!l) return;
            // Isi popup dibangun dengan DOM + textContent (bukan HTML mentah dari data).
            const el = document.createElement("div"); el.className = "space-y-1 text-sm";
            const t = document.createElement("p"); t.className = "font-semibold"; t.textContent = l.name; el.appendChild(t);
            const m = document.createElement("p"); m.textContent = [l.landId, [l.regency, l.province].filter(Boolean).join(", "), l.areaM2 !== null ? formatAreaBoth(l.areaM2) : null].filter(Boolean).join(" · "); el.appendChild(m);
            const a = document.createElement("a"); a.href = `/ipit/dashboard/lahan/${encodeURIComponent(l.id)}`; a.textContent = "Lihat detail lahan"; a.className = "font-semibold text-leaf underline"; el.appendChild(a);
            new ml.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(e.lngLat as [number, number]).setDOMContent(el).addTo(map);
          };
          for (const layer of ["land-point", "land-fill"]) {
            map.on("click", layer, open);
            map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
            map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
          }
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Peta gagal dimuat.");
      }
    })();
    return () => { cancelled = true; try { map?.remove(); } catch { /* sudah dilepas */ } mapRef.current = null; };
  }, [styleUrl]);

  if (error) return (
    <div role="alert" className="rounded-xl border border-[#e0b4ab] bg-[#fbeeeb] p-5 text-sm text-[#7a2517]">
      <p className="font-semibold">Peta tidak dapat ditampilkan.</p>
      <p className="mt-1">{error}</p>
      <p className="mt-2">Periksa koneksi internet lalu muat ulang halaman.</p>
    </div>
  );
  return (
    <div className="relative">
      <div ref={box} role="region" aria-label="Peta Indonesia: lokasi lahan terverifikasi" data-testid="national-land-map" style={{ height }} className="w-full overflow-hidden rounded-xl border border-mist bg-paper" />
      {MAP_SATELLITE_STYLE_URL && (
        <button type="button" onClick={() => setSat((s) => !s)} aria-pressed={sat} className="absolute bottom-3 right-3 min-h-10 rounded-full bg-white px-4 text-sm font-semibold shadow ring-1 ring-mist hover:bg-paper">
          {sat ? "Peta standar" : "Citra satelit"}
        </button>
      )}
    </div>
  );
}
