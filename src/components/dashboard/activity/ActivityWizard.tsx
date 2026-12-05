"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Save, Send } from "lucide-react";
import { needsLandGeofence } from "@/config/activity";
import { typeLabel } from "@/features/ipit/activity/labels";
import { newDraft } from "@/features/ipit/activity/offline/store";
import { syncDraft } from "@/features/ipit/activity/offline/sync";
import type { ActivityDraft } from "@/features/ipit/activity/offline/types";
import type { ActivityFormValues, ActivityReport } from "@/features/ipit/activity/types";
import { emptyActivityForm, firstInvalidActivityStep, validateActivityStep, validateAttachmentFile, validateDraftMinimum } from "@/features/ipit/activity/validation";
import { visibleRelations } from "@/features/ipit/activity/rules";
import type { FieldErrors } from "@/features/ipit/types";
import { activityService } from "@/services/ipit/activity";
import { farmerService } from "@/services/ipit/farmers";
import { landService } from "@/services/ipit/land";
import { businessService } from "@/services/ipit/business";
import { Stepper } from "@/components/ipit/register/Stepper";
import { FieldError } from "@/components/ui/form";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { FarmerPicker } from "../land/FarmerPicker";
import { AttachmentPicker, DetailFields, IdentityFields, OutcomeFields, RelationFields, useLandPolygon, type AttachmentView, type SetField } from "./ActivityFormFields";
import type { CapturedPhoto } from "./CameraCapture";
import { SyncBadge } from "./badges";
import { getActivityLocal } from "./localStore";

const LABELS = ["Identitas aktivitas", "Petani dan relasi", "Detail aktivitas", "Dokumentasi", "Hasil dan tindak lanjut", "Tinjau dan kirim"];
const base = "/ipit/dashboard/laporan";
const SAVE_DELAY_MS = 600;

type Done = { report: ActivityReport };

/** Wizard laporan. Setiap perubahan disimpan otomatis ke draf LOKAL (bukan server). Pengiriman memakai syncDraft (idempoten, dapat dilanjutkan). */
export function ActivityWizard({ farmerId, draftId }: { farmerId?: string; draftId?: string }) {
  const [draft, setDraft] = useState<ActivityDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [masked, setMasked] = useState<string | undefined>();
  const [saved, setSaved] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean; retryable: boolean } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [focusTick, setFocusTick] = useState(0);
  const [stepTick, setStepTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<ActivityDraft | null>(null);
  const toast = useToast();
  const land = useLandPolygon(draft && needsLandGeofence(draft.values.type) ? draft.values.landParcelId : "");

  const persist = useCallback(async (d: ActivityDraft) => {
    latest.current = d;
    try { await getActivityLocal().store.put(d); setSaved(new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })); }
    catch { setSaved(null); setError({ message: "Draf tidak dapat disimpan di perangkat ini (penyimpanan penuh atau diblokir).", conflict: false, retryable: false }); }
  }, []);
  const schedule = useCallback((d: ActivityDraft) => {
    latest.current = d;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void persist(d); }, SAVE_DELAY_MS);
  }, [persist]);
  const flush = useCallback(async () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } if (latest.current) await persist(latest.current); }, [persist]);

  // Muat draf yang ada (?draft=) atau buat draf baru. Draf lokal baru baru ditulis setelah ada isian pertama.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { store, persistent: p } = getActivityLocal();
      setPersistent(p);
      if (draftId) {
        const d = await store.get(draftId).catch(() => null);
        if (cancelled) return;
        if (!d) { setLoadError("Draf lokal tidak ditemukan di perangkat ini. Mungkin sudah dikirim atau dihapus."); return; }
        setDraft(d); latest.current = d; setStep(Math.min(d.step, LABELS.length - 1));
        return;
      }
      let values: ActivityFormValues = { ...emptyActivityForm };
      if (farmerId) {
        const r = await farmerService.get(farmerId);
        if (cancelled) return;
        if (r.kind === "ok") { values = { ...values, farmerId: r.data.id, farmerName: r.data.fullName, provinceName: r.data.address.provinceName, regencyName: r.data.address.regencyName }; setMasked(r.data.nikMasked); }
      }
      const d = newDraft(values); setDraft(d); latest.current = d;
    })();
    return () => { cancelled = true; };
  }, [draftId, farmerId]);
  useEffect(() => { if (!draft?.values.farmerId || masked) return; farmerService.get(draft.values.farmerId).then((r) => { if (r.kind === "ok") setMasked(r.data.nikMasked); }); }, [draft?.values.farmerId, masked]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);
  useEffect(() => { if (stepTick) { headingRef.current?.focus(); headingRef.current?.scrollIntoView({ block: "start" }); } }, [stepTick]);
  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  useEffect(() => { if (done) document.getElementById("act-done-title")?.focus(); }, [done]);
  // Pratinjau berkas lokal: URL objek dibuat dari Blob draf dan dilepas saat tidak dipakai.
  useEffect(() => {
    if (!draft) return;
    const next: Record<string, string> = {};
    for (const a of draft.attachments) next[a.id] = previews[a.id] ?? URL.createObjectURL(a.blob);
    for (const [id, url] of Object.entries(previews)) if (!next[id]) URL.revokeObjectURL(url);
    if (Object.keys(next).length !== Object.keys(previews).length || Object.keys(next).some((k) => next[k] !== previews[k])) setPreviews(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.attachments]);
  useEffect(() => () => { Object.values(previews).forEach((u) => URL.revokeObjectURL(u)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (fn: (d: ActivityDraft) => ActivityDraft, immediate = false) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const n = fn({ ...cur, updatedAt: new Date().toISOString() });
      if (immediate) void persist(n); else schedule(n);
      return n;
    });
  };
  const set: SetField = (key, value) => {
    update((d) => {
      let values = { ...d.values, [key]: value } as ActivityFormValues;
      if (key === "type") {
        const vis = new Set(visibleRelations(values.type));
        values = { ...values, landParcelId: vis.has("land") ? values.landParcelId : "", businessUnitId: vis.has("unit") ? values.businessUnitId : "", commodityId: vis.has("commodity") && values.businessUnitId ? values.commodityId : "", cycleId: vis.has("cycle") && values.commodityId ? values.cycleId : "" };
        if (!vis.has("unit")) values = { ...values, businessUnitId: "", commodityId: "", cycleId: "" };
      }
      return { ...d, values };
    });
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  };
  const goTo = (n: number) => { setStep(n); setError(null); setErrors({}); setStepTick((t) => t + 1); update((d) => ({ ...d, step: n })); };

  /** Wilayah aktivitas diisi dari alamat petani HANYA bila masih kosong; pendamping dapat mengubahnya. */
  async function prefillRegion(fid: string) {
    const r = await farmerService.get(fid);
    if (r.kind !== "ok") return;
    update((d) => d.values.farmerId !== fid ? d : { ...d, values: { ...d.values, provinceName: d.values.provinceName || r.data.address.provinceName, regencyName: d.values.regencyName || r.data.address.regencyName } });
  }

  /** Foto dari kamera aplikasi disimpan ke draf lokal beserta titik GPS & waktu jepretnya. */
  function addPhoto(p: CapturedPhoto): string | null {
    if (!draft) return null;
    const fileName = `foto-${p.capture.capturedAt.replace(/[:.]/g, "-")}.jpg`;
    const bad = validateAttachmentFile({ name: fileName, type: "image/jpeg", size: p.blob.size }, draft.attachments.length);
    if (bad) return bad;
    update((d) => ({ ...d, attachments: [...d.attachments, { id: crypto.randomUUID(), fileName, mimeType: "image/jpeg", sizeBytes: p.blob.size, blob: p.blob, addedAt: new Date().toISOString(), capture: p.capture }] }), true);
    setErrors((e) => { const { attachments: _a, ...rest } = e; void _a; return rest; });
    return null;
  }
  const removeFile = (id: string) => update((d) => ({ ...d, attachments: d.attachments.filter((a) => a.id !== id) }), true);

  async function saveDraft() {
    if (!draft) return;
    const errs = validateDraftMinimum(draft.values);
    if (Object.keys(errs).length) { setErrors(errs); if (step !== 0 && (errs.farmerId || errs.type || errs.title)) { /* tetap di langkah ini; pesan di bawah */ } setError({ message: "Draf minimal perlu petani, tipe aktivitas, dan judul.", conflict: false, retryable: false }); return setFocusTick((t) => t + 1); }
    await flush(); await persist({ ...draft, step });
    toast.push(persistent ? "Draf disimpan di perangkat ini. Belum dikirim ke server." : "Draf hanya di memori halaman ini (penyimpanan permanen browser tidak tersedia).");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (step < LABELS.length - 1) {
      const errs = validateActivityStep(step, draft.values, draft.attachments.length);
      setErrors(errs);
      if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
      return goTo(step + 1);
    }
    const bad = firstInvalidActivityStep(draft.values, draft.attachments.length);
    if (bad >= 0) return goTo(bad);
    setConfirm(true);
  }

  async function send() {
    if (!draft) return;
    setConfirm(false); setSubmitting(true); setError(null);
    await flush(); await persist({ ...draft, step });
    const out = await syncDraft(draft.draftId, getActivityLocal().store, activityService);
    setSubmitting(false);
    if (out.kind === "synced") { setDone({ report: out.report }); return; }
    if (out.kind === "invalid") { setErrors(out.fieldErrors); setError({ message: "Isian belum lengkap. Perbaiki bagian yang ditandai.", conflict: false, retryable: false }); const bad = firstInvalidActivityStep(draft.values, draft.attachments.length); if (bad >= 0) goTo(bad); return; }
    setDraft(out.draft ?? draft);
    setError({ message: out.message, conflict: out.conflict, retryable: out.retryable });
  }

  if (loadError) return (
    <div className="space-y-4"><PageHeader title="Tambah Laporan" description="Catat aktivitas pendampingan." />
      <div role="alert" className="rounded-xl border border-[#e3b4ad] bg-[#fdf1ef] p-5 text-sm text-[#7d2217]">{loadError}<div className="mt-3"><Link href={base} className="font-semibold text-leaf hover:underline">Kembali ke daftar laporan</Link></div></div></div>
  );
  if (!draft) return <p role="status" className="text-sm text-muted">Menyiapkan formulir…</p>;

  if (done) {
    const { report } = done;
    return (
      <section aria-labelledby="act-done-title" className="space-y-5 rounded-xl border border-mist bg-white p-6 sm:p-8">
        <h1 id="act-done-title" tabIndex={-1} className="font-display text-2xl font-extrabold text-forest outline-none">Laporan terkirim ke server</h1>
        <p className="text-[0.95rem]">{`Laporan "${report.title}" diterima server${report.reportNumber ? ` dengan nomor ${report.reportNumber}` : ""}.`}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`${base}/${encodeURIComponent(report.id)}`} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Lihat detail laporan</Link>
          <Link href={`${base}/tambah`} className="rounded-full border border-[#7d8d82] px-5 py-3 text-sm font-semibold hover:border-leaf">Tambah laporan lain</Link>
          <Link href={base} className="rounded-full border border-[#7d8d82] px-5 py-3 text-sm font-semibold hover:border-leaf">Ke daftar laporan</Link>
        </div>
      </section>
    );
  }

  const v = draft.values;
  const isLast = step === LABELS.length - 1;
  const views: AttachmentView[] = draft.attachments.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, at: a.addedAt, previewUrl: previews[a.id] ?? null }));
  return (
    <div className="space-y-6">
      <PageHeader title="Tambah Laporan" description="Catat aktivitas pendampingan. Isian tersimpan otomatis sebagai draf di perangkat ini." />
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted" data-testid="draft-status">
        <SyncBadge state={draft.sync.state} />
        <span>{saved ? `Draf tersimpan di perangkat ini pukul ${saved}.` : "Draf belum disimpan."} Draf bukan laporan di server.</span>
        {!persistent && <span className="text-[#7d2217]">Penyimpanan permanen tidak tersedia: draf hilang saat halaman dimuat ulang.</span>}
      </p>
      <Stepper current={step} labels={LABELS} />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="mb-6 font-display text-xl font-bold text-forest outline-none">{LABELS[step]}</h2>
        <div aria-live="polite" className="sr-only">{Object.keys(errors).length > 0 && `Terdapat ${Object.keys(errors).length} isian yang perlu diperbaiki.`}</div>

        {step === 0 && <IdentityFields values={v} errors={errors} set={set} />}
        {step === 1 && (
          <div className="space-y-6">
            <FarmerPicker selected={v.farmerId ? { id: v.farmerId, name: v.farmerName || "Petani terpilih", nikMasked: masked } : null} error={errors.farmerId}
              onSelect={(f) => { update((d) => ({ ...d, values: { ...d.values, farmerId: f.id, farmerName: f.name, landParcelId: "", businessUnitId: "", commodityId: "", cycleId: "" } })); setMasked(f.nikMasked); setErrors((x) => { const { farmerId: _f, ...r } = x; void _f; return r; }); void prefillRegion(f.id); }}
              onClear={() => { update((d) => ({ ...d, values: { ...d.values, farmerId: "", farmerName: "", landParcelId: "", businessUnitId: "", commodityId: "", cycleId: "" } })); setMasked(undefined); }} />
            {v.farmerId && <RelationFields values={v} errors={errors} set={set} />}
          </div>
        )}
        {step === 2 && <DetailFields values={v} errors={errors} set={set} />}
        {step === 3 && <AttachmentPicker items={views} onCapture={addPhoto} onRemove={removeFile} error={errors.attachments} land={land}
          note="Foto disimpan di perangkat ini sampai laporan terkirim." />}
        {step === 4 && <OutcomeFields values={v} errors={errors} set={set} />}
        {step === 5 && <Review draft={draft} masked={masked} onEdit={goTo} />}

        {error && (
          <div className="mt-6 space-y-2" role="alert" data-testid="submit-error">
            <FieldError>{error.message}</FieldError>
            {error.conflict && <p className="text-sm text-muted">Laporan di server sudah berubah. Draf Anda tetap aman di perangkat ini; buka laporan di server untuk melihat versi terbaru sebelum mengirim ulang.</p>}
            {error.retryable && !error.conflict && <p className="text-sm text-muted">Draf tetap aman di perangkat ini. Tekan “Kirim laporan” lagi: pengiriman dilanjutkan tanpa membuat laporan ganda.</p>}
          </div>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => goTo(step - 1)} disabled={step === 0 || submitting}
            className={cn("inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf", step === 0 && "hidden sm:invisible sm:inline-flex")}>
            <ArrowLeft aria-hidden className="size-4" /> Kembali
          </button>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={() => void saveDraft()} disabled={submitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-leaf px-6 text-[0.95rem] font-semibold text-leaf hover:bg-mist"><Save aria-hidden className="size-4" /> Simpan draf di perangkat</button>
            <button type="submit" disabled={submitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
              {submitting ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Mengirim…</> : isLast ? <>Kirim laporan <Send aria-hidden className="size-4" /></> : <>Lanjut <ArrowRight aria-hidden className="size-4" /></>}
            </button>
          </div>
        </div>
      </form>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Kirim laporan ini?" description="Setelah dikirim, laporan tidak dapat diubah langsung. Perubahan berikutnya dilakukan sebagai koreksi dengan alasan dan tercatat di riwayat.">
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(false)} className="rounded-full border border-[#7d8d82] px-5 py-2.5 text-sm font-semibold">Periksa lagi</button>
          <button type="button" onClick={() => void send()} className="rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Ya, kirim laporan</button>
        </div>
      </Dialog>
    </div>
  );
}

/** Bagian ringkasan (didefinisikan di tingkat modul: komponen yang dibuat saat render kehilangan state di setiap render). */
function Sec({ id, title, step, onEdit, children }: { id: string; title: string; step: number; onEdit: (s: number) => void; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}><div className="mb-2 flex items-center justify-between"><h3 id={id} className="font-display text-base font-bold text-forest">{title}</h3><button type="button" onClick={() => onEdit(step)} className="text-sm font-semibold text-leaf hover:underline">Ubah<span className="sr-only"> {title}</span></button></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">{children}</dl></section>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) { return (<><dt className="text-muted">{k}</dt><dd className="break-words">{v || <span className="text-muted">—</span>}</dd></>); }
/** Nama relasi untuk ringkasan (sebelumnya ID mentah tampil). Gagal memuat → tetap tampilkan ID sebagai cadangan, tidak menebak. */
function useRelationNames(v: ActivityFormValues) {
  const [n, setN] = useState<{ land?: string; unit?: string; commodity?: string; cycle?: string }>({});
  useEffect(() => {
    let off = false;
    void (async () => {
      const out: typeof n = {};
      if (v.landParcelId) { const r = await landService.get(v.landParcelId); if (r.kind === "ok") out.land = r.data.name; }
      if (v.businessUnitId) {
        const r = await businessService.get(v.businessUnitId);
        if (r.kind === "ok") {
          out.unit = r.data.name;
          out.commodity = r.data.commodities.find((c) => c.id === v.commodityId)?.name;
          out.cycle = r.data.cycles.find((c) => c.id === v.cycleId)?.label;
        }
      }
      if (!off) setN(out);
    })();
    return () => { off = true; };
  }, [v.landParcelId, v.businessUnitId, v.commodityId, v.cycleId]);
  return n;
}
function Review({ draft, masked, onEdit }: { draft: ActivityDraft; masked?: string; onEdit: (s: number) => void }) {
  const v = draft.values;
  const names = useRelationNames(v);
  return (
    <div className="space-y-6" data-testid="review">
      <Sec onEdit={onEdit} id="r-a" title="Identitas aktivitas" step={0}><Row k="Tipe" v={v.type ? typeLabel(v.type) : ""} /><Row k="Tanggal" v={v.date} /><Row k="Waktu" v={[v.startTime, v.endTime].filter(Boolean).join(" – ")} /><Row k="Judul" v={v.title} /></Sec>
      <Sec onEdit={onEdit} id="r-b" title="Petani dan relasi" step={1}><Row k="Petani" v={v.farmerName} /><Row k="NIK" v={masked} /><Row k="Lahan" v={v.landParcelId && (names.land ?? v.landParcelId)} /><Row k="Unit usaha" v={v.businessUnitId && (names.unit ?? v.businessUnitId)} /><Row k="Komoditas" v={v.commodityId && (names.commodity ?? v.commodityId)} /><Row k="Siklus produksi" v={v.cycleId && (names.cycle ?? v.cycleId)} /></Sec>
      <Sec onEdit={onEdit} id="r-c" title="Detail aktivitas" step={2}><Row k="Deskripsi" v={v.description} /><Row k="Lokasi" v={[v.regencyName, v.provinceName].filter(Boolean).join(", ")} /><Row k="Koordinat" v={v.lat && v.lng ? `${v.lat}, ${v.lng}${v.accuracyM ? ` (akurasi ±${v.accuracyM} m)` : ""}` : "Tidak dicatat"} /></Sec>
      <Sec onEdit={onEdit} id="r-d" title="Dokumentasi" step={3}><Row k="Berkas" v={draft.attachments.length ? draft.attachments.map((a) => a.fileName).join(", ") : "Tidak ada"} /></Sec>
      <Sec onEdit={onEdit} id="r-e" title="Hasil dan tindak lanjut" step={4}><Row k="Hasil" v={v.outcome} /><Row k="Tindak lanjut" v={v.followUp} /></Sec>
    </div>
  );
}
