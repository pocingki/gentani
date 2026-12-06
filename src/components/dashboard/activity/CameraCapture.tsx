"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { fieldEvidence } from "@/config/activity";
import { checkGeofence, geofenceMessage } from "@/features/ipit/land/geofence";
import type { PolygonGeometry } from "@/features/ipit/land/types";
import type { CaptureInfo } from "@/features/ipit/activity/offline/types";
import { CAMERA_LOST, cameraLive } from "@/features/ipit/activity/camera";

export type CapturedPhoto = { blob: Blob; capture: CaptureInfo };
type Fix = { lat: number; lng: number; accuracyM: number | null };

const MAX_SIDE = 1600;

/**
 * KAMERA APLIKASI: foto laporan hanya bisa diambil langsung dari kamera perangkat (tidak ada pilihan galeri/berkas).
 * Gambar dibuat ulang dari kanvas (JPEG tanpa EXIF) dan dibekali titik GPS + waktu saat jepret; server menolak foto tanpa data ini.
 * Bila lahan terukur diberikan, jepretan di luar poligon (> toleransi) ditolak di perangkat; server memeriksa ulang.
 */
export function CameraCapture({ onCapture, disabled, land, buttonId }: { onCapture: (p: CapturedPhoto) => Promise<string | null> | string | null; disabled?: boolean; land?: PolygonGeometry | null; buttonId?: string }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const watch = useRef<number | null>(null);

  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    if (watch.current !== null && typeof navigator !== "undefined") navigator.geolocation?.clearWatch(watch.current); watch.current = null;
    setReady(false);
  }
  useEffect(() => () => stop(), []);
  function lost() { stop(); setOpen(false); setError(CAMERA_LOST); }
  // Kembali dari latar belakang: bila kamera sudah dihentikan sistem, tutup pratinjau (bingkai beku) dan minta buka ulang.
  useEffect(() => {
    if (!open) return;
    const onVis = () => { if (document.visibilityState === "visible" && stream.current && !cameraLive(stream.current)) lost(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null); setFix(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return setError("Kamera tidak tersedia di browser ini (butuh HTTPS dan izin kamera). Gunakan HP dengan browser Chrome terbaru.");
    if (!navigator.geolocation) return setError("GPS tidak tersedia di perangkat ini. Foto laporan wajib disertai lokasi.");
    setOpen(true);
    const onFix = (p: GeolocationPosition) => setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null });
    const onErr = (e: GeolocationPositionError) => setError(e.code === 1 ? "Izin lokasi ditolak. Foto wajib disertai lokasi GPS." : "Lokasi GPS belum didapat. Pastikan GPS aktif dan berada di tempat terbuka.");
    // Satu permintaan segera (titik pertama lebih cepat, juga bila halaman lain sudah memantau GPS) + pemantauan berkelanjutan.
    navigator.geolocation.getCurrentPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 });
    watch.current = navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      stream.current = s;
      s.getVideoTracks().forEach((t) => t.addEventListener("ended", () => { if (stream.current === s) lost(); }));
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
    } catch (e) {
      stop(); setOpen(false);
      setError((e as { name?: string }).name === "NotAllowedError" ? "Izin kamera ditolak. Izinkan kamera di pengaturan browser untuk mengambil foto laporan." : "Kamera tidak dapat dibuka.");
    }
  }
  function close() { stop(); setOpen(false); }

  const fence = land && fix ? checkGeofence(land, fix, fieldEvidence.geofenceToleranceM) : null;
  async function shoot() {
    const v = video.current; if (!v || !fix || !v.videoWidth) return;
    if (!cameraLive(stream.current)) return lost(); // jangan pernah menyimpan bingkai beku dengan waktu/GPS baru
    if (fence && !fence.ok) return setError(geofenceMessage(fence, fieldEvidence.geofenceToleranceM, "Posisi Anda saat memotret"));
    setBusy(true); setError(null);
    const k = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob) { setBusy(false); return setError("Foto gagal dibuat. Coba lagi."); }
    const problem = await onCapture({ blob, capture: { ...fix, capturedAt: new Date().toISOString() } });
    setBusy(false);
    if (problem) setError(problem); else close();
  }

  return (
    <div className="space-y-3" data-testid="camera-capture">
      {!open ? (
        <button type="button" id={buttonId} onClick={() => void start()} disabled={disabled} data-testid="camera-open"
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">
          <Camera aria-hidden className="size-4" /> Ambil foto dengan kamera
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border border-mist bg-paper p-3">
          <video ref={video} playsInline muted autoPlay onLoadedData={() => setReady(true)} data-testid="camera-video" aria-label="Pratinjau kamera" className="aspect-[4/3] w-full rounded-lg bg-black object-cover" />
          <p className="text-xs text-muted" data-testid="camera-gps" role="status">
            {fix ? `Lokasi GPS: ${fix.lat.toFixed(6)}, ${fix.lng.toFixed(6)}${fix.accuracyM !== null ? ` (±${fix.accuracyM} m)` : ""}.` : "Menunggu lokasi GPS…"}
            {fence && ` ${geofenceMessage(fence, fieldEvidence.geofenceToleranceM)}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void shoot()} disabled={!ready || !fix || busy || (fence ? !fence.ok : false)} data-testid="camera-shutter"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">
              <Camera aria-hidden className="size-4" /> {busy ? "Menyimpan…" : "Jepret"}
            </button>
            <button type="button" onClick={close} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#7d8d82] px-5 text-sm font-semibold hover:border-leaf">
              <X aria-hidden className="size-4" /> Tutup kamera
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-[#7d2217]" data-testid="camera-error">{error}</p>}
    </div>
  );
}
