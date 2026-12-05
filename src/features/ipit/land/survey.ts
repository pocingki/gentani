import { gpsConfig } from "@/config/land";
import { buildPolygon, distanceM, isValidPosition, previewAreaM2 } from "./geometry";
import type { GeometryCheck, GeometryIssue, SurveyVertex } from "./types";
import { autoStepM, cleanTrack } from "./track";

/**
 * Logika survei GPS sebagai mesin status MURNI (tanpa DOM) agar dapat diuji. Geolocation API dihubungkan lewat
 * `startWatch` di bawah. Batasan: GPS latar belakang di browser tidak andal (layar terkunci/tab ditangguhkan
 * menghentikan pembaruan); logika ini hanya menerima pembaruan saat halaman aktif dan menandai sinyal "hilang"
 * bila pembaruan berhenti.
 */
export type Fix = { lat: number; lng: number; accuracyM: number | null; timestamp: number };
export type SurveyPhase = "siap" | "merekam" | "jeda" | "ditutup";
export type Permission = "unknown" | "granted" | "denied" | "unavailable";
export type Signal = "none" | "ok" | "low-accuracy" | "timeout" | "lost";
/** otomatis = garis mengikuti langkah (titik direkam sendiri); manual = tekan "Catat titik" di tiap sudut. */
export type SurveyMode = "otomatis" | "manual";

export type SurveyState = {
  phase: SurveyPhase;
  mode: SurveyMode;
  /** Pembaruan GPS berakurasi rendah yang dilewati mode otomatis (tidak dijadikan titik). */
  skippedLow: number;
  permission: Permission;
  signal: Signal;
  lastFix: Fix | null;
  vertices: SurveyVertex[];
  /** Hasil validasi saat poligon ditutup (valid). */
  closed: Extract<GeometryCheck, { valid: true }> | null;
  issues: GeometryIssue[];
  /** Titik berakurasi rendah yang menunggu konfirmasi eksplisit pengguna. */
  pendingLowAccuracy: Fix | null;
  notice: string | null;
};

export type SurveyAction =
  | { type: "PERMISSION"; value: Permission }
  | { type: "FIX"; fix: Fix }
  | { type: "FIX_ERROR"; code: 1 | 2 | 3 }
  | { type: "TICK"; now: number }
  | { type: "START"; mode?: SurveyMode } | { type: "SET_MODE"; mode: SurveyMode } | { type: "PAUSE" } | { type: "RESUME" }
  | { type: "ADD"; confirmLowAccuracy?: boolean }
  | { type: "CONFIRM_LOW" } | { type: "CANCEL_LOW" }
  | { type: "UNDO" }
  | { type: "REMOVE"; index: number }
  | { type: "CLOSE" } | { type: "REOPEN" }
  | { type: "RESTORE"; vertices: SurveyVertex[]; closed: boolean }
  | { type: "RESET" };

export const initialSurvey: SurveyState = {
  phase: "siap", mode: "manual", skippedLow: 0, permission: "unknown", signal: "none", lastFix: null, vertices: [], closed: null, issues: [], pendingLowAccuracy: null, notice: null,
};

export const isLowAccuracy = (accuracyM: number | null, warn = gpsConfig.warnAccuracyM) => accuracyM === null || !Number.isFinite(accuracyM) || accuracyM > warn;

const toVertex = (f: Fix): SurveyVertex => ({
  lng: f.lng, lat: f.lat, accuracyM: f.accuracyM, recordedAt: new Date(f.timestamp).toISOString(), lowAccuracy: isLowAccuracy(f.accuracyM),
});

function addVertex(s: SurveyState, f: Fix): SurveyState {
  const prev = s.vertices[s.vertices.length - 1];
  if (prev && distanceM([prev.lng, prev.lat], [f.lng, f.lat]) < gpsConfig.minVertexDistanceM)
    return { ...s, pendingLowAccuracy: null, notice: `Titik terlalu dekat dengan titik sebelumnya (kurang dari ${gpsConfig.minVertexDistanceM} m). Berjalanlah ke sudut berikutnya.` };
  return { ...s, vertices: [...s.vertices, toVertex(f)], pendingLowAccuracy: null, notice: null, issues: [] };
}

export function surveyReducer(s: SurveyState, a: SurveyAction): SurveyState {
  switch (a.type) {
    case "PERMISSION":
      return { ...s, permission: a.value, notice: a.value === "denied" ? "Izin lokasi ditolak. Aktifkan izin lokasi untuk situs ini di pengaturan browser." : s.notice };
    case "FIX": {
      const { lat, lng } = a.fix;
      if (!isValidPosition([lng, lat])) return { ...s, notice: "Koordinat dari perangkat tidak valid dan diabaikan." };
      const low = isLowAccuracy(a.fix.accuracyM);
      const next: SurveyState = { ...s, permission: "granted", lastFix: a.fix, signal: low ? "low-accuracy" : "ok", notice: s.notice?.startsWith("Koordinat dari perangkat") ? null : s.notice };
      if (s.phase !== "merekam" || s.mode !== "otomatis") return next;
      // Mode jejak otomatis: titik direkam sendiri saat pengguna berpindah; pembaruan berakurasi rendah dilewati (tidak dicatat diam-diam).
      if (low) return { ...next, skippedLow: s.skippedLow + 1, notice: `Menunggu akurasi GPS membaik (±${a.fix.accuracyM?.toFixed(0) ?? "?"} m). Garis berlanjut otomatis setelah akurasi ≤ ${gpsConfig.warnAccuracyM} m.` };
      const prev = s.vertices[s.vertices.length - 1];
      if (prev && distanceM([prev.lng, prev.lat], [lng, lat]) < autoStepM(a.fix.accuracyM, gpsConfig.minVertexDistanceM)) return next.notice?.startsWith("Menunggu akurasi") ? { ...next, notice: null } : next;
      if (s.vertices.length >= gpsConfig.maxVertices) return { ...next, notice: `Batas ${gpsConfig.maxVertices} titik tercapai. Tutup poligon sekarang.` };
      return { ...next, vertices: [...s.vertices, toVertex(a.fix)], issues: [], notice: next.notice?.startsWith("Menunggu akurasi") ? null : next.notice };
    }
    case "FIX_ERROR":
      if (a.code === 1) return { ...s, permission: "denied", signal: "none", notice: "Izin lokasi ditolak. Aktifkan izin lokasi untuk situs ini di pengaturan browser." };
      if (a.code === 2) return { ...s, signal: "lost", notice: "Posisi tidak tersedia. Pastikan GPS aktif dan Anda berada di area terbuka." };
      return { ...s, signal: "timeout", notice: "Pencarian posisi melebihi batas waktu. Pindah ke area terbuka lalu tunggu beberapa saat." };
    case "TICK":
      if (s.phase === "merekam" && s.lastFix && (s.signal === "ok" || s.signal === "low-accuracy") && a.now - s.lastFix.timestamp > gpsConfig.staleSignalMs)
        return { ...s, signal: "lost", notice: "Sinyal GPS hilang: tidak ada pembaruan posisi. Titik yang sudah direkam tetap aman." };
      return s;
    case "START":
      if (s.permission === "denied" || s.permission === "unavailable" || s.phase === "ditutup") return s;
      return { ...s, phase: "merekam", mode: a.mode ?? s.mode, notice: null };
    case "SET_MODE": return s.phase === "ditutup" ? s : { ...s, mode: a.mode, pendingLowAccuracy: null, notice: null };
    case "PAUSE": return s.phase === "merekam" ? { ...s, phase: "jeda", pendingLowAccuracy: null } : s;
    case "RESUME": return s.phase === "jeda" ? { ...s, phase: "merekam", notice: null } : s;
    case "ADD": {
      if (s.phase !== "merekam") return { ...s, notice: "Mulai atau lanjutkan perekaman sebelum mencatat titik." };
      if (!s.lastFix) return { ...s, notice: "Belum ada posisi GPS. Tunggu hingga posisi muncul." };
      if (s.signal === "lost" || s.signal === "timeout" || s.signal === "none") return { ...s, notice: "Sinyal GPS belum tersedia atau hilang; titik tidak dicatat." };
      if (!isValidPosition([s.lastFix.lng, s.lastFix.lat])) return { ...s, notice: "Koordinat tidak valid; titik tidak dicatat." };
      if (isLowAccuracy(s.lastFix.accuracyM) && !a.confirmLowAccuracy)
        return { ...s, pendingLowAccuracy: s.lastFix, notice: null };
      return addVertex(s, s.lastFix);
    }
    case "CONFIRM_LOW": return s.pendingLowAccuracy && s.phase === "merekam" ? addVertex(s, s.pendingLowAccuracy) : { ...s, pendingLowAccuracy: null };
    case "CANCEL_LOW": return { ...s, pendingLowAccuracy: null };
    case "UNDO":
      if (s.phase === "ditutup" || s.vertices.length === 0) return s;
      return { ...s, vertices: s.vertices.slice(0, -1), issues: [], notice: null };
    case "REMOVE":
      if (s.phase === "ditutup" || a.index < 0 || a.index >= s.vertices.length) return s;
      return { ...s, vertices: s.vertices.filter((_, i) => i !== a.index), issues: [], notice: null };
    case "CLOSE": {
      if (s.vertices.length < 3) return { ...s, issues: [{ code: "TOO_FEW_VERTICES", message: "Poligon membutuhkan minimal tiga titik batas yang berbeda." }], notice: null };
      // Jejak otomatis dirapikan dulu (titik berlebih & simpul goyangan GPS dibuang); titik manual dipakai apa adanya.
      const vs = s.mode === "otomatis" ? cleanTrack(s.vertices) : s.vertices;
      const r = buildPolygon(vs.map((v) => [v.lng, v.lat]));
      if (!r.valid) return { ...s, issues: r.issues, notice: null };
      return { ...s, vertices: vs, phase: "ditutup", closed: r, issues: [], pendingLowAccuracy: null, notice: null };
    }
    case "REOPEN": return s.phase === "ditutup" ? { ...s, phase: "jeda", closed: null, issues: [] } : s;
    case "RESTORE": {
      const base: SurveyState = { ...initialSurvey, mode: s.mode, permission: s.permission, signal: s.signal, lastFix: s.lastFix, vertices: a.vertices, phase: "jeda" };
      if (!a.closed) return base;
      const r = buildPolygon(a.vertices.map((v) => [v.lng, v.lat]));
      return r.valid ? { ...base, phase: "ditutup", closed: r } : base;
    }
    case "RESET": return { ...initialSurvey, mode: s.mode, permission: s.permission, signal: s.signal, lastFix: s.lastFix };
  }
}

export const previewArea = (s: SurveyState): number | null =>
  s.closed ? s.closed.areaM2 : previewAreaM2(s.vertices.map((v) => [v.lng, v.lat]));
export const lowAccuracyCount = (s: SurveyState) => s.vertices.filter((v) => v.lowAccuracy).length;

/* ── Adaptor Geolocation API ── */
export type GeolocationLike = {
  watchPosition(ok: (p: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void, err: (e: { code: number }) => void, opts?: object): number;
  clearWatch(id: number): void;
};
export type WatchHandlers = { fix: (f: Fix) => void; error: (code: 1 | 2 | 3) => void; unavailable: () => void };

/** Memulai pemantauan posisi; mengembalikan fungsi penghenti. Tanpa Geolocation → `unavailable`. */
export function startWatch(geo: GeolocationLike | undefined | null, h: WatchHandlers, cfg = gpsConfig): () => void {
  if (!geo) { h.unavailable(); return () => {}; }
  const id = geo.watchPosition(
    (p) => h.fix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, timestamp: p.timestamp }),
    (e) => h.error(e.code === 1 ? 1 : e.code === 3 ? 3 : 2),
    { enableHighAccuracy: true, timeout: cfg.timeoutMs, maximumAge: 0 },
  );
  return () => geo.clearWatch(id);
}

export async function queryGeolocationPermission(nav: { permissions?: { query: (d: { name: "geolocation" }) => Promise<{ state: string }> } } | undefined): Promise<"granted" | "denied" | "prompt" | "unknown"> {
  try {
    const r = await nav?.permissions?.query({ name: "geolocation" });
    return r && (r.state === "granted" || r.state === "denied" || r.state === "prompt") ? r.state : "unknown";
  } catch { return "unknown"; }
}
