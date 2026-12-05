"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { LoaderCircle } from "lucide-react";
import { MAP_STYLE_URL, photoConfig } from "@/config/land";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import { buildMapData } from "@/features/ipit/land/mapdata";
import { createLocalStore } from "@/features/ipit/land/offline/draft-store";
import { buildSubmitPayload, createSyncEngine } from "@/features/ipit/land/offline/sync";
import type { DraftRecord, LandLocalStore, QueueEntry } from "@/features/ipit/land/offline/types";
import { OVERLAP_LABEL, overlapNeedsReview } from "@/features/ipit/land/overlap";
import { canStartSurvey, needsReasonForSurvey } from "@/features/ipit/land/rules";
import { backNearStart } from "@/features/ipit/land/track";
import { initialSurvey, lowAccuracyCount, previewArea, queryGeolocationPermission, startWatch, surveyReducer, type GeolocationLike, type SurveyMode } from "@/features/ipit/land/survey";
import type { LandParcel, OverlapItem } from "@/features/ipit/land/types";
import { validateSurveyReason } from "@/features/ipit/land/validation";
import { landService } from "@/services/ipit/land";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { GeometryPreview } from "./GeometryPreview";
import { LandStatusBadge } from "./badges";
import { MapConfigNotice } from "./LandMap";
import { PhotoCapture } from "./PhotoCapture";
import type { LocalPhoto } from "@/features/ipit/land/offline/types";

const Canvas = dynamic(() => import("./LandMapCanvas").then((m) => m.LandMapCanvas), { ssr: false, loading: () => <LoadingNote>Memuat peta…</LoadingNote> });
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `d-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const SIGNAL: Record<string, string> = { none: "Belum ada", ok: "Baik", "low-accuracy": "Akurasi rendah", timeout: "Waktu habis", lost: "Hilang" };
const PHASE: Record<string, string> = { siap: "Siap", merekam: "Merekam", jeda: "Dijeda", ditutup: "Poligon ditutup" };
const btn = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-[0.95rem] font-semibold disabled:opacity-50";
const primary = `${btn} bg-leaf text-white hover:bg-forest`;
const outline = `${btn} border border-leaf text-leaf hover:bg-leaf hover:text-white`;

export function SurveyView({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => landService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat data lahan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data lahan" />;
  const p = result.data;
  if (!canStartSurvey(p)) return (
    <div className="space-y-4">
      <PageHeader title={`Ukur lahan: ${p.name}`} />
      <p role="status" className="rounded-xl border border-mist bg-white p-5 text-sm">Pengukuran tidak dapat dimulai karena status lahan saat ini adalah <LandStatusBadge status={p.status} />. {p.status === "menunggu-verifikasi" ? "Tunggu hasil verifikasi terlebih dahulu." : "Hubungi administrator bila perlu."}</p>
      <Link href={`/ipit/dashboard/lahan/${encodeURIComponent(p.id)}`} className={outline}>Kembali ke detail lahan</Link>
    </div>
  );
  return <Survey parcel={p} />;
}

function Survey({ parcel }: { parcel: LandParcel }) {
  const [s, dispatch] = useReducer(surveyReducer, { ...initialSurvey, mode: "otomatis" as SurveyMode });
  const [draftId, setDraftId] = useState(newId);
  const [baseRevision, setBaseRevision] = useState(parcel.geometryRevision);
  const [reason, setReason] = useState("");
  const [lowAck, setLowAck] = useState(false);
  const [fewPhotosAck, setFewPhotosAck] = useState(false);
  const [ackKey, setAckKey] = useState<unknown>(null);
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [overlapRes, setOverlapRes] = useState<{ key: unknown; value: { items: OverlapItem[] } | "error" } | null>(null);
  const [watching, setWatching] = useState(false);
  const [storeInfo, setStoreInfo] = useState<{ store: LandLocalStore; persistent: boolean } | null>(null);
  const [restore, setRestore] = useState<DraftRecord | null>(null);
  const [entry, setEntry] = useState<QueueEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const startedRef = useRef(false);
  const eid = encodeURIComponent(parcel.id);
  const isResurvey = needsReasonForSurvey(parcel);

  /* Penyimpanan lokal + pemulihan draf/antrean */
  useEffect(() => {
    const info = createLocalStore();
    let live = true;
    (async () => {
      let d: DraftRecord | null = null; let q: QueueEntry | undefined; let failed = false;
      try {
        d = (await info.store.getDraftForParcel(parcel.id)) ?? null;
        q = (await info.store.listQueue()).find((x) => x.parcelId === parcel.id);
      } catch { failed = true; }
      if (!live) return;
      setStoreInfo(info); // setelah pembacaan awal: autosave tidak berjalan sebelum pemulihan draf diperiksa
      if (d) setRestore(d); if (q) setEntry(q); if (failed) setLocalMsg("Penyimpanan lokal tidak dapat dibaca.");
    })();
    return () => { live = false; };
  }, [parcel.id]);

  const engine = useMemo(() => storeInfo && createSyncEngine({
    store: storeInfo.store,
    submit: (payload, key) => landService.submitSurvey(parcel.id, payload, key),
    upload: (pid, photo) => landService.uploadPhoto(pid, photo, setProgress),
  }), [storeInfo, parcel.id]);

  /* GPS */
  useEffect(() => {
    if (!watching) return;
    const stop = startWatch(typeof navigator === "undefined" ? undefined : (navigator.geolocation as GeolocationLike | undefined), {
      fix: (fix) => dispatch({ type: "FIX", fix }),
      error: (code) => dispatch({ type: "FIX_ERROR", code }),
      unavailable: () => dispatch({ type: "PERMISSION", value: "unavailable" }),
    });
    const t = setInterval(() => dispatch({ type: "TICK", now: Date.now() }), 5000);
    return () => { stop(); clearInterval(t); };
  }, [watching]);

  /* Layar tetap menyala selama merekam (Screen Wake Lock; diabaikan bila browser tidak mendukung) */
  const recording = s.phase === "merekam";
  useEffect(() => {
    if (!recording) return;
    let lock: { release: () => Promise<void> } | null = null; let live = true;
    const req = async () => { try { const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock; const l = await wl?.request("screen"); if (live) lock = l ?? null; else void l?.release(); } catch { /* tidak didukung / ditolak */ } };
    void req();
    const vis = () => { if (document.visibilityState === "visible") void req(); };
    document.addEventListener("visibilitychange", vis);
    return () => { live = false; document.removeEventListener("visibilitychange", vis); void lock?.release().catch(() => {}); };
  }, [recording]);

  /* Draf otomatis ke IndexedDB (titik GPS tidak dibuang diam-diam) */
  useEffect(() => {
    if (!storeInfo || done || (s.vertices.length === 0 && photos.length === 0)) return;
    const t = setTimeout(() => {
      const now = new Date().toISOString();
      storeInfo.store.putDraft({
        draftId, parcelId: parcel.id, baseRevision, vertices: s.vertices, closed: s.phase === "ditutup", reason,
        lowAccuracyAcknowledged: lowAck, photos, createdAt: now, updatedAt: now,
      }).catch(() => setLocalMsg("Draf gagal disimpan di perangkat. Jangan menutup halaman sebelum mengirim."));
    }, 300);
    return () => clearTimeout(t);
  }, [storeInfo, s.vertices, s.phase, photos, reason, lowAck, draftId, baseRevision, parcel.id, done]);

  /* Sinkronisasi ulang saat koneksi kembali */
  const syncNow = useCallback(async () => {
    if (!engine) return;
    setBusy(true); setSubmitErr(null);
    const out = await engine.syncAll();
    const mine = out.find((x) => x.parcelId === parcel.id) ?? null;
    setBusy(false); setProgress(null);
    if (!mine || mine.state === "synced") { setEntry(null); if (mine) setDone(true); } else setEntry(mine);
  }, [engine, parcel.id]);
  useEffect(() => {
    const on = () => { void syncNow(); };
    window.addEventListener("online", on);
    return () => { window.removeEventListener("online", on); };
  }, [syncNow]);

  async function enableGps() {
    const perm = await queryGeolocationPermission(typeof navigator === "undefined" ? undefined : (navigator as never));
    if (perm === "denied") dispatch({ type: "PERMISSION", value: "denied" });
    setWatching(true);
  }
  async function start() {
    if (!watching) await enableGps();
    dispatch({ type: "START", mode: s.mode });
    if (!startedRef.current && parcel.status === "belum-diukur") { startedRef.current = true; void landService.startSurvey(parcel.id); }
  }
  function pause() {
    dispatch({ type: "PAUSE" });
    void landService.saveSurveyDraft(parcel.id, { draftId, baseRevision, vertices: s.vertices, closed: false, updatedAt: new Date().toISOString() });
  }
  async function close() {
    dispatch({ type: "CLOSE" });
  }
  // Hasil pemeriksaan tumpang tindih & konfirmasinya terikat pada geometri tertutup saat ini (diturunkan saat render).
  const closedKey = s.phase === "ditutup" && s.closed ? s.closed : null;
  const overlap: { items: OverlapItem[] } | "loading" | "error" | null = closedKey === null ? null : overlapRes?.key === closedKey ? overlapRes.value : "loading";
  const overlapAck = closedKey !== null && ackKey === closedKey;
  const setOverlapAck = (b: boolean) => setAckKey(b ? closedKey : null);
  useEffect(() => {
    if (!closedKey) return;
    let live = true;
    landService.checkOverlap(parcel.id, closedKey.geometry).then((r) => { if (live) setOverlapRes({ key: closedKey, value: r.kind === "ok" ? r.data : "error" }); });
    return () => { live = false; };
  }, [closedKey, parcel.id]);

  function applyRestore(d: DraftRecord) {
    setDraftId(d.draftId); setBaseRevision(d.baseRevision); setReason(d.reason); setLowAck(d.lowAccuracyAcknowledged); setPhotos(d.photos);
    dispatch({ type: "RESTORE", vertices: d.vertices, closed: d.closed }); setRestore(null);
  }
  async function discardRestore(d: DraftRecord) {
    await storeInfo?.store.deleteDraft(d.draftId); setRestore(null);
  }
  async function clearLocal() {
    await storeInfo?.store.clearAll();
    setConfirmClear(false); setRestore(null); setEntry(null); setPhotos([]); dispatch({ type: "RESET" }); setDraftId(newId()); setLocalMsg("Semua data survei lokal di perangkat ini telah dihapus.");
  }

  const area = previewArea(s);
  const lows = lowAccuracyCount(s);
  const needLow = lows > 0 && !lowAck;
  const needReason = isResurvey ? validateSurveyReason(reason) : null;
  const items = overlap && typeof overlap === "object" ? overlap.items : [];
  const needOverlapAck = items.some((i) => overlapNeedsReview(i.kind)) && !overlapAck;
  const fewPhotos = photos.length < photoConfig.targetCount;
  const blockers = [
    s.phase !== "ditutup" ? "Tutup poligon terlebih dahulu." : null,
    needReason, needLow ? "Konfirmasi titik berakurasi rendah." : null,
    needOverlapAck ? "Tinjau dan akui peringatan tumpang tindih." : null,
    fewPhotos && !fewPhotosAck ? `Foto kurang dari ${photoConfig.targetCount}: tambahkan foto atau centang konfirmasi.` : null,
    overlap === "loading" ? "Pemeriksaan tumpang tindih sedang berjalan." : null,
  ].filter(Boolean) as string[];

  async function submit() {
    if (!engine || s.phase !== "ditutup" || !s.closed || blockers.length) return;
    setBusy(true); setSubmitErr(null);
    const now = new Date();
    const draft: DraftRecord = { draftId, parcelId: parcel.id, baseRevision, vertices: s.vertices, closed: true, reason: reason.trim(), lowAccuracyAcknowledged: lowAck, photos, createdAt: now.toISOString(), updatedAt: now.toISOString() };
    try {
      await storeInfo!.store.putDraft(draft);
      await engine.enqueue(draft, buildSubmitPayload(draft, s.closed.geometry, s.closed.areaM2, s.closed.centroid, now));
      const r = await engine.syncOne(draftId);
      setProgress(null);
      if (r?.state === "synced") { setDone(true); setEntry(null); } else setEntry(r);
    } catch { setSubmitErr("Gagal menyimpan antrean di perangkat."); }
    setBusy(false);
  }
  async function resolve(choice: "rebase" | "discard") {
    if (!engine || !entry) return;
    setBusy(true);
    if (choice === "discard") { await engine.resolveConflict(entry.draftId, "discard"); setEntry(null); dispatch({ type: "RESET" }); setPhotos([]); setDraftId(newId()); setBusy(false); return; }
    const fresh = await landService.get(parcel.id);
    if (fresh.kind !== "ok") { setSubmitErr("Gagal memuat geometri terbaru dari server."); setBusy(false); return; }
    await engine.resolveConflict(entry.draftId, "rebase", fresh.data.geometryRevision);
    setBaseRevision(fresh.data.geometryRevision);
    const r = await engine.syncOne(entry.draftId);
    if (r?.state === "synced") { setDone(true); setEntry(null); } else setEntry(r);
    setBusy(false);
  }

  const data = useMemo(() => buildMapData({
    geometry: parcel.geometry, vertices: s.vertices, closedDraft: s.closed?.geometry ?? null, current: s.lastFix, markers: s.mode === "otomatis" ? "start" : "all",
  }), [parcel.geometry, s.vertices, s.closed, s.lastFix, s.mode]);

  if (done) return (
    <div className="space-y-4" data-testid="survey-done">
      <PageHeader title="Pengukuran terkirim" />
      <p role="status" className="rounded-xl border border-mist bg-white p-5 text-sm">Hasil survei diterima. Poligon yang valid belum berarti terverifikasi; verifikator akan memeriksanya secara terpisah.</p>
      <Link href={`/ipit/dashboard/lahan/${eid}`} className={primary}>Lihat detail lahan</Link>
    </div>
  );

  const rec = s.phase === "merekam";
  const locked = s.phase === "ditutup";
  const auto = s.mode === "otomatis";
  const nearStart = rec && auto && backNearStart(s.vertices, s.lastFix);
  return (
    <div className="space-y-6">
      <PageHeader title={`Ukur lahan: ${parcel.name}`} description="Ukur dengan berjalan mengelilingi batas lahan yang sebenarnya." />
      {!online && <p role="status" className="rounded-lg border border-[#e3c98e] bg-[#fbf3dc] p-3 text-sm text-[#5c4d0e]">Anda sedang offline. Pengukuran tetap dapat dilanjutkan; pengiriman dilakukan otomatis saat online kembali selama halaman ini terbuka. Halaman harus sudah terbuka sebelum offline.</p>}
      {storeInfo && !storeInfo.persistent && <p role="alert" className="rounded-lg border border-[#e3c98e] bg-[#fbf3dc] p-3 text-sm text-[#5c4d0e]">Penyimpanan lokal (IndexedDB) tidak tersedia. Draf hanya di memori halaman ini dan hilang bila halaman ditutup.</p>}
      {localMsg && <p role="status" className="text-sm">{localMsg}</p>}

      {restore && (
        <section role="region" aria-label="Draf tersimpan" className="rounded-xl border border-leaf bg-white p-5">
          <h2 className="font-display text-base font-bold text-forest">Ada draf pengukuran yang belum dikirim</h2>
          <p className="mt-1 text-sm">{restore.vertices.length} titik, disimpan {new Date(restore.updatedAt).toLocaleString("id-ID")}.</p>
          {restore.baseRevision !== parcel.geometryRevision && <p role="alert" className="mt-2 text-sm text-[#a1301f]">Geometri lahan di server telah berubah sejak draf ini dibuat. Draf tidak akan menimpa geometri baru tanpa konfirmasi Anda saat dikirim.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primary} onClick={() => applyRestore(restore)}>Lanjutkan draf</button>
            <button type="button" className={outline} onClick={() => void discardRestore(restore)}>Buang draf</button>
          </div>
        </section>
      )}

      <section aria-labelledby="sv-guide" className="rounded-xl border border-mist bg-paper p-5 text-sm">
        <h2 id="sv-guide" className="font-display text-base font-bold text-forest">Cara mengukur</h2>
        {!locked && (
          <fieldset className="mt-3" disabled={rec}>
            <legend className="sr-only">Cara merekam</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cara merekam">
              {([["otomatis", "Jejak otomatis (berjalan)"], ["manual", "Titik manual (per sudut)"]] as const).map(([m, l]) => (
                <label key={m} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold ${s.mode === m ? "border-leaf bg-leaf text-white" : "border-mist bg-white"}`}>
                  <input type="radio" name="sv-mode" className="sr-only" checked={s.mode === m} onChange={() => dispatch({ type: "SET_MODE", mode: m })} />{l}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {auto ? (
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li>Berdiri di batas lahan, di area terbuka, lalu tekan Mulai merekam.</li>
            <li>Berjalan menyusuri batas lahan. Garis tergambar otomatis mengikuti langkah Anda, termasuk saat berbelok atau bergeser; tidak perlu menekan apa pun di tiap sudut.</li>
            <li>Setelah kembali ke dekat titik awal, tekan Selesai &amp; tutup poligon, lalu periksa luas dan bentuknya.</li>
            <li>Ambil foto batas, isi alasan bila survei ulang, lalu kirim.</li>
          </ol>
        ) : (
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li>Berdiri di sudut pertama batas lahan, di area terbuka, lalu tekan Mulai merekam.</li>
            <li>Tunggu akurasi membaik, lalu tekan Catat titik di setiap sudut sambil berjalan mengikuti batas yang sebenarnya.</li>
            <li>Kembali mendekati titik awal, tekan Tutup poligon, lalu periksa luas dan bentuknya.</li>
            <li>Ambil foto batas, isi alasan bila survei ulang, lalu kirim.</li>
          </ol>
        )}
        <p className="mt-2 text-muted">Biarkan layar tetap menyala dan halaman ini terbuka. GPS di latar belakang tidak andal di browser; titik yang sudah dicatat tersimpan di perangkat.</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {!MAP_STYLE_URL && <MapConfigNotice />}
          {MAP_STYLE_URL
            ? <Canvas data={data} label="Peta pengukuran" height={380} fit={s.vertices.length <= 1 || locked} follow={rec && auto ? s.lastFix : null} />
            : <GeometryPreview label="Pratinjau titik batas" height={340} vertices={s.vertices} current={s.lastFix}
                shapes={[...(parcel.geometry ? [{ ring: parcel.geometry.coordinates[0], kind: "active" as const, closed: true }] : []), ...(s.closed ? [{ ring: s.closed.geometry.coordinates[0], kind: "draft" as const, closed: true }] : [])]} />}
        </div>

        <section aria-labelledby="sv-status" className="space-y-3 rounded-xl border border-mist bg-white p-5" data-testid="survey-status">
          <h2 id="sv-status" className="font-display text-base font-bold text-forest">Status GPS</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Status</dt><dd data-testid="sv-phase">{PHASE[s.phase]}</dd>
            <dt className="text-muted">Lintang</dt><dd data-testid="sv-lat">{s.lastFix ? s.lastFix.lat.toFixed(6) : "—"}</dd>
            <dt className="text-muted">Bujur</dt><dd data-testid="sv-lng">{s.lastFix ? s.lastFix.lng.toFixed(6) : "—"}</dd>
            <dt className="text-muted">Akurasi</dt><dd data-testid="sv-acc">{s.lastFix?.accuracyM != null ? `±${s.lastFix.accuracyM.toFixed(1)} m` : "—"}</dd>
            <dt className="text-muted">Sinyal</dt><dd data-testid="sv-signal">{SIGNAL[s.signal]}</dd>
            <dt className="text-muted">Titik</dt><dd data-testid="sv-count">{s.vertices.length}</dd>
            <dt className="text-muted">Luas</dt><dd data-testid="sv-area">{area === null ? "—" : `${formatAreaBoth(area)}${locked ? "" : " (perkiraan)"}`}</dd>
            <dt className="text-muted">Pembaruan</dt><dd>{s.lastFix ? new Date(s.lastFix.timestamp).toLocaleTimeString("id-ID") : "—"}</dd>
          </dl>
          {s.signal === "low-accuracy" && <p className="text-xs text-[#5c4d0e]">Akurasi rendah. Titik yang dicatat dalam kondisi ini tidak dianggap terverifikasi dan perlu konfirmasi Anda.</p>}
          {s.permission === "denied" && <p role="alert" className="text-sm text-[#a1301f]">Izin lokasi ditolak. Buka pengaturan situs di browser, izinkan lokasi, lalu muat ulang halaman. Titik tidak dapat direkam tanpa izin.</p>}
          {s.permission === "unavailable" && <p role="alert" className="text-sm text-[#a1301f]">Perangkat atau browser ini tidak mendukung Geolocation. Gunakan perangkat lain.</p>}
          {s.notice && s.permission !== "denied" && <p role="status" className="text-sm" data-testid="sv-notice">{s.notice}</p>}
        </section>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Kontrol pengukuran">
        {s.phase === "siap" && <button type="button" className={primary} onClick={() => void start()} disabled={s.permission === "denied" || s.permission === "unavailable"}>Mulai merekam</button>}
        {s.phase === "jeda" && <button type="button" className={primary} onClick={() => { if (!watching) void enableGps(); dispatch({ type: "RESUME" }); }}>Lanjutkan</button>}
        {rec && !auto && <button type="button" className={primary} onClick={() => dispatch({ type: "ADD" })}>Catat titik</button>}
        {rec && <button type="button" className={outline} onClick={pause}>Jeda</button>}
        {(rec || s.phase === "jeda") && <button type="button" className={outline} onClick={() => dispatch({ type: "UNDO" })} disabled={s.vertices.length === 0}>Batalkan titik terakhir</button>}
        {(rec || s.phase === "jeda") && <button type="button" className={nearStart ? primary : outline} onClick={() => void close()}>{auto ? "Selesai & tutup poligon" : "Tutup poligon"}</button>}
        {locked && <button type="button" className={outline} onClick={() => dispatch({ type: "REOPEN" })}>Buka kembali untuk diubah</button>}
      </div>
      {nearStart && <p role="status" className="rounded-lg border border-leaf bg-moss p-3 text-sm text-forest" data-testid="sv-near-start">Anda sudah kembali dekat titik awal. Tekan Selesai &amp; tutup poligon bila batas sudah dikelilingi.</p>}
      {s.issues.length > 0 && <ul role="alert" className="space-y-1 text-sm text-[#a1301f]" data-testid="sv-issues">{s.issues.map((i) => <li key={i.code}>{i.message}</li>)}</ul>}

      {s.vertices.length > 0 && (
        <section aria-labelledby="sv-vx" className="rounded-xl border border-mist bg-white p-5">
          <h2 id="sv-vx" className="mb-2 font-display text-base font-bold text-forest">Titik batas ({s.vertices.length})</h2>
          {auto && !locked && <p className="mb-2 text-sm text-muted">Titik direkam otomatis sepanjang jejak. Saat poligon ditutup, titik yang berlebih pada garis lurus dan simpul kecil akibat goyangan GPS dirapikan.</p>}
          <details open={!auto || locked || s.vertices.length <= 12}><summary className="cursor-pointer text-sm font-semibold text-leaf">Lihat daftar titik</summary>
          <ol className="divide-y divide-mist text-sm">
            {(auto && !locked ? s.vertices.slice(-10) : s.vertices).map((v, j, arr) => { const i = s.vertices.length - arr.length + j; return (
              <li key={`${v.recordedAt}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>#{i + 1} · {v.lat.toFixed(6)}, {v.lng.toFixed(6)} · ±{v.accuracyM?.toFixed(1) ?? "?"} m{v.lowAccuracy && <strong className="ml-2 text-[#8a6a00]">akurasi rendah</strong>}</span>
                {!locked && <button type="button" className="text-xs font-semibold text-[#a1301f] hover:underline" onClick={() => dispatch({ type: "REMOVE", index: i })} aria-label={`Hapus titik ${i + 1}`}>Hapus</button>}
              </li>
            ); })}
          </ol>
          {auto && !locked && s.vertices.length > 10 && <p className="mt-1 text-xs text-muted">Menampilkan 10 titik terakhir.</p>}
          </details>
        </section>
      )}

      {locked && (
        <section aria-labelledby="sv-send" className="space-y-5 rounded-xl border border-mist bg-white p-5 sm:p-6">
          <h2 id="sv-send" className="font-display text-lg font-bold text-forest">Periksa dan kirim</h2>
          <p className="text-sm">Poligon valid dengan {s.vertices.length} titik{auto ? " (jejak dirapikan)" : ""}, luas <strong>{formatAreaBoth(s.closed!.areaM2)}</strong>. Valid secara geometri bukan berarti terverifikasi.</p>
          <Overlap overlap={overlap} ack={overlapAck} setAck={setOverlapAck} />
          {lows > 0 && (
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-[#176B45]" checked={lowAck} onChange={(e) => setLowAck(e.target.checked)} />
              <span>{lows} titik direkam dengan akurasi rendah. Saya mengerti titik ini tidak dianggap terverifikasi dan dapat membuat hasil dikembalikan untuk perbaikan.</span></label>
          )}
          {isResurvey && (
            <div><label htmlFor="sv-reason" className="text-sm font-semibold">Alasan survei ulang <span className="text-[#a1301f]">*</span></label>
              <textarea id="sv-reason" rows={2} className="mt-1 w-full rounded-lg border border-[#7d8d82] px-3 py-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!needReason && reason.length > 0} />
              <p className="mt-1 text-xs text-muted">Lahan sudah memiliki batas. Hasil survei ulang yang terverifikasi tidak menimpa poligon berlaku sebelum disetujui.</p></div>
          )}
          <div><h3 className="mb-2 font-display text-base font-bold text-forest">Foto lapangan</h3><PhotoCapture photos={photos} onChange={setPhotos} position={s.lastFix} disabled={busy} /></div>
          {fewPhotos && (
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-[#176B45]" checked={fewPhotosAck} onChange={(e) => setFewPhotosAck(e.target.checked)} />
              <span>Saya kirim dengan kurang dari {photoConfig.targetCount} foto karena belum memungkinkan.</span></label>
          )}
          {blockers.length > 0 && <ul className="list-disc pl-5 text-sm text-muted" data-testid="sv-blockers">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          <button type="button" className={primary} disabled={busy || blockers.length > 0} onClick={() => void submit()} data-testid="sv-submit">
            {busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Mengirim…{progress !== null ? ` ${progress}%` : ""}</> : "Kirim hasil pengukuran"}
          </button>
        </section>
      )}
      {submitErr && <p role="alert" className="text-sm text-[#a1301f]">{submitErr}</p>}

      {entry && (
        <section role="region" aria-label="Status sinkronisasi" data-testid="sync-panel" className="rounded-xl border border-[#e3c98e] bg-[#fbf3dc] p-5 text-sm text-[#5c4d0e]">
          <h2 className="font-display text-base font-bold">{entry.state === "conflict" ? "Konflik geometri" : entry.state === "error" ? "Pengiriman tertunda" : "Menunggu sinkronisasi"}</h2>
          <p className="mt-1">{entry.lastError ?? "Data tersimpan di perangkat dan akan dikirim saat memungkinkan."}</p>
          <p className="mt-1 text-xs">Percobaan: {entry.attempts}. Data lokal tetap aman sampai server menerima.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {entry.state === "conflict" ? (<>
              <button type="button" className={primary} disabled={busy} onClick={() => void resolve("rebase")}>Kirim ulang berdasarkan geometri terbaru</button>
              <button type="button" className={outline} disabled={busy} onClick={() => void resolve("discard")}>Buang draf lokal</button>
            </>) : (entry.retryable || entry.state === "pending") && <button type="button" className={primary} disabled={busy} onClick={() => void syncNow()}>Coba kirim lagi</button>}
          </div>
        </section>
      )}

      <div className="border-t border-mist pt-4 text-sm">
        <button type="button" className="font-semibold text-[#a1301f] hover:underline" onClick={() => setConfirmClear(true)}>Hapus data survei lokal di perangkat ini</button>
        <p className="mt-1 text-xs text-muted">Draf, foto, dan antrean disimpan di IndexedDB perangkat ini. Hapus bila memakai perangkat bersama.</p>
      </div>
      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} title="Hapus data lokal?" description="Draf, titik GPS, foto, dan antrean pengiriman yang belum terkirim akan hilang permanen dari perangkat ini.">
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={outline} onClick={() => setConfirmClear(false)}>Batal</button>
          <button type="button" className={`${btn} bg-[#a1301f] text-white`} onClick={() => void clearLocal()}>Hapus semua</button>
        </div>
      </Dialog>

      <Dialog open={s.pendingLowAccuracy !== null} onClose={() => dispatch({ type: "CANCEL_LOW" })} title="Akurasi GPS rendah" description={`Akurasi saat ini ±${s.pendingLowAccuracy?.accuracyM?.toFixed(0) ?? "?"} m. Titik ini tidak dianggap terverifikasi. Tunggu akurasi membaik atau catat tetap dengan konfirmasi.`}>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={outline} onClick={() => dispatch({ type: "CANCEL_LOW" })}>Tunggu dulu</button>
          <button type="button" className={primary} onClick={() => dispatch({ type: "CONFIRM_LOW" })}>Catat tetap</button>
        </div>
      </Dialog>
    </div>
  );
}

function Overlap({ overlap, ack, setAck }: { overlap: { items: OverlapItem[] } | "loading" | "error" | null; ack: boolean; setAck: (b: boolean) => void }) {
  if (overlap === null) return null;
  if (overlap === "loading") return <LoadingNote>Memeriksa tumpang tindih dengan lahan lain…</LoadingNote>;
  if (overlap === "error") return <p role="status" className="text-sm text-muted">Pemeriksaan tumpang tindih tidak tersedia saat ini. Server tetap memeriksa saat menerima hasil.</p>;
  if (overlap.items.length === 0) return <p className="text-sm text-muted" data-testid="overlap-none">Tidak ada tumpang tindih terdeteksi pada pemeriksaan awal. Ini bersifat saran; pemeriksaan resmi dilakukan server.</p>;
  const needs = overlap.items.some((i) => overlapNeedsReview(i.kind));
  return (
    <div className="space-y-2" data-testid="overlap-list">
      <h3 className="font-display text-base font-bold text-forest">Hasil pemeriksaan tumpang tindih (saran)</h3>
      <ul className="space-y-2 text-sm">
        {overlap.items.map((i, k) => (
          <li key={k} className="rounded-lg border border-mist p-3">
            <strong>{OVERLAP_LABEL[i.kind]}</strong> · {i.overlapAreaM2.toFixed(0)} m² ({(i.ratio * 100).toFixed(0)}%)
            <span className="block text-xs text-muted">{i.parcel ? `${i.parcel.name}${i.parcel.landId ? ` (${i.parcel.landId})` : ""}` : "Lahan milik pihak lain; detail disembunyikan karena Anda tidak berwenang."}</span>
          </li>
        ))}
      </ul>
      {needs && <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-[#176B45]" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>Saya telah meninjau peringatan ini dan tetap mengirim; verifikator akan memeriksa.</span></label>}
    </div>
  );
}

/** Status online browser sebagai sumber eksternal (React useSyncExternalStore). */
function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb); window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}
