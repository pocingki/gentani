"use client";

import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { Card, Notice } from "../review/shared";
import { btn } from "../governance/shared";
import { inputClass } from "@/components/ui/form";
import { IPIT_API_URL } from "@/services/ipit/api-client";
import {
  buildReport, clockSkew, collectEnvironment, countLocalDrafts, describeCapture, idbRoundTrip, redactSamples, sampleGeolocation, summarizeAccuracy, type DiagnosticReport, type GeoSample,
} from "@/features/ipit/diagnostics/device-diagnostics";

/**
 * Alat bukti uji perangkat Android (D1–D15). Hanya membaca perangkat & menjalankan uji lokal; laporan JSON disalin/diunduh PENGUJI
 * dan dilampirkan ke lembar hasil (docs/field/android-results-template.csv). Tidak ada data yang dikirim ke server.
 */
export function DeviceDiagnostics() {
  const [label, setLabel] = useState(""); const [note, setNote] = useState(""); const [coords, setCoords] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [geo, setGeo] = useState<GeoSample[] | null>(null); const [cam, setCam] = useState<ReturnType<typeof describeCapture>>(null); const [copied, setCopied] = useState(false);

  const runGeo = async () => { setBusy("gps"); setGeo(await sampleGeolocation(typeof navigator !== "undefined" ? navigator.geolocation : null, 5)); setBusy(null); };
  const onCapture = (f: File | undefined) => {
    if (!f) return; const url = URL.createObjectURL(f); const img = new Image();
    img.onload = () => { setCam(describeCapture(f, { w: img.naturalWidth, h: img.naturalHeight })); URL.revokeObjectURL(url); };
    img.onerror = () => { setCam(describeCapture(f, null)); URL.revokeObjectURL(url); };
    img.src = url;
  };
  const run = async () => {
    setBusy("laporan"); setCopied(false);
    const nav = navigator as unknown as Parameters<typeof collectEnvironment>[0];
    const env = await collectEnvironment(nav, window);
    const idb = await idbRoundTrip(typeof indexedDB !== "undefined" ? indexedDB : null);
    const localDrafts = await countLocalDrafts(typeof indexedDB !== "undefined" ? indexedDB : null);
    let clock: unknown = { skewSec: null, ok: null, note: "backend belum dikonfigurasi" }; let release: string | null = null;
    if (IPIT_API_URL) {
      try { const t0 = Date.now(); const r = await fetch(`${IPIT_API_URL}/ipit/ready`, { cache: "no-store" }); const t1 = Date.now(); const j = await r.json().catch(() => null) as { release?: string; time?: string } | null; release = j?.release ?? null; clock = { ...clockSkew(j?.time ?? null, t0, t1), rttMs: t1 - t0 }; } // header Date tidak terbaca lintas-origin (CORS)
      catch { clock = { skewSec: null, ok: null, note: "server tidak terjangkau (offline?)" }; }
    }
    const nt = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    const timing = nt ? { ttfbMs: Math.round(nt.responseStart), domContentLoadedMs: Math.round(nt.domContentLoadedEventEnd), loadMs: Math.round(nt.loadEventEnd), transferKb: Math.round((nt.transferSize ?? 0) / 1024) } : null;
    setReport(buildReport({ deviceLabel: label, testerNote: note, release, env, idb, localDrafts, geo: geo ? { summary: summarizeAccuracy(geo), samples: redactSamples(geo, coords), coordsIncluded: coords } : null, camera: cam, clock, timing }));
    setBusy(null);
  };
  const json = report ? JSON.stringify(report, null, 2) : "";
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json], { type: "application/json" })); a.download = `diagnostik-${(report?.deviceLabel || "perangkat").replace(/[^A-Za-z0-9_-]/g, "_")}-${report?.createdAt.slice(0, 19).replace(/[:T]/g, "")}.json`; a.click(); URL.revokeObjectURL(a.href); };
  const s = geo ? summarizeAccuracy(geo) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Diagnostik Perangkat (uji lapangan)" description="Bukti untuk uji Android D1–D15: kemampuan perangkat, GPS, kamera, penyimpanan lokal, jam, jaringan. Tidak ada data yang dikirim ke server." />
      <Notice>Gunakan hanya untuk uji dengan data SINTETIS. Koordinat lokasi tidak dimasukkan ke laporan kecuali Anda mencentangnya.</Notice>
      <Card title="1. Identitas uji" id="identitas">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="dg-label" className="mb-1.5 block text-sm font-semibold">Kode perangkat (mis. HP-01)</label><input id="dg-label" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} className={inputClass} /></div>
          <div><label htmlFor="dg-note" className="mb-1.5 block text-sm font-semibold">Catatan (lokasi uji, sinyal, kasus D-xx)</label><input id="dg-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} /></div>
        </div>
      </Card>
      <Card title="2. GPS (D4/D5)" id="gps">
        <p className="text-sm text-muted">Mengambil 5 posisi akurasi tinggi berurutan (tanpa cache). Lakukan di luar ruangan, lalu ulangi di bawah pohon/atap.</p>
        <button type="button" className={btn.primary} onClick={runGeo} disabled={!!busy}>{busy === "gps" ? "Mengambil posisi…" : "Uji GPS"}</button>
        {s && <p className="text-sm" data-testid="gps-summary">Berhasil {s.okCount}/{s.n}; akurasi median {s.medianM?.toFixed(1) ?? "—"} m (min {s.minM?.toFixed(1) ?? "—"}, maks {s.maxM?.toFixed(1) ?? "—"}); fix pertama {s.firstFixMs ?? "—"} ms; ≤ {s.thresholdM} m: {s.withinThreshold}.</p>}
        {geo?.some((g) => !g.ok) && <p className="text-sm text-[#8a2a1c]">{geo.filter((g): g is Extract<GeoSample, { ok: false }> => !g.ok).map((g) => g.message).join("; ")}</p>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={coords} onChange={(e) => setCoords(e.target.checked)} className="size-4" /> Sertakan koordinat (dibulatkan ~1 m) — hanya untuk uji poligon D5</label>
      </Card>
      <Card title="3. Kamera (D3)" id="kamera">
        <p className="text-sm text-muted">Ambil satu foto LANGSUNG dari kamera belakang. Foto tidak diunggah dan tidak disimpan; hanya ukuran/dimensinya yang dicatat.</p>
        <input type="file" accept="image/*" capture="environment" onChange={(e) => onCapture(e.target.files?.[0])} className="text-sm" aria-label="Ambil foto uji dari kamera" />
        {cam && <p className="text-sm" data-testid="camera-summary">{cam.type}, {cam.sizeKb} KB, {cam.width ?? "?"}×{cam.height ?? "?"} px{cam.over5Mb ? " — > 5 MB" : ""}{cam.freshFromCamera ? "" : " — bukan foto baru (galeri?)"}</p>}
      </Card>
      <Card title="4. Buat laporan" id="laporan">
        <button type="button" className={btn.primary} onClick={run} disabled={!!busy}>{busy === "laporan" ? "Memeriksa…" : "Jalankan diagnostik & buat laporan"}</button>
        {report && (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn.outline} onClick={async () => { await navigator.clipboard?.writeText(json).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? "Tersalin" : "Salin JSON"}</button>
              <button type="button" className={btn.outline} onClick={download}>Unduh JSON</button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-lg bg-paper p-3 text-xs" data-testid="diagnostic-json">{json}</pre>
          </>
        )}
      </Card>
    </div>
  );
}
