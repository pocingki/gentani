"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Save, Send } from "lucide-react";
import { editModeOf, isImportantChange, visibleRelations } from "@/features/ipit/activity/rules";
import { diffReport, formFromReport } from "@/features/ipit/activity/payload";
import type { ActivityFormValues, ActivityReport } from "@/features/ipit/activity/types";
import { validateActivityAll, validateActivityReason, validateAttachmentFile } from "@/features/ipit/activity/validation";
import type { FieldErrors } from "@/features/ipit/types";
import { newIdempotencyKey } from "@/features/ipit/farmers/idempotency";
import { activityService } from "@/services/ipit/activity";
import { Checkbox, Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { AttachmentPicker, DetailFields, IdentityFields, OutcomeFields, RelationFields, useLandPolygon, type AttachmentView, type SetField } from "./ActivityFormFields";
import type { CapturedPhoto } from "./CameraCapture";
import { needsLandGeofence } from "@/config/activity";
import { ReportStatusBadge } from "./badges";

const base = "/ipit/dashboard/laporan";

export function ActivityEditForm({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => activityService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat laporan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Laporan aktivitas" />;
  return <Form key={`${result.data.id}:${result.data.version}`} r={result.data} reload={reload} />;
}

function Form({ r, reload }: { r: ActivityReport; reload: () => void }) {
  const mode = editModeOf(r.status);
  const [values, setValues] = useState<ActivityFormValues>(() => formFromReport(r));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const [att, setAtt] = useState<ActivityReport["attachments"]>(r.attachments);
  const [version, setVersion] = useState(r.version);
  const [focusTick, setFocusTick] = useState(0);
  const [done, setDone] = useState<{ kind: "draft" | "submitted" | "corrected"; report: ActivityReport } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const submitKey = useRef(newIdempotencyKey());
  const land = useLandPolygon(needsLandGeofence(values.type) ? values.landParcelId : "");

  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  useEffect(() => { if (done) document.getElementById("edit-done-title")?.focus(); }, [done]);

  const set: SetField = (key, value) => {
    setValues((v) => {
      let n = { ...v, [key]: value } as ActivityFormValues;
      if (key === "type") { const vis = new Set(visibleRelations(n.type)); n = { ...n, landParcelId: vis.has("land") ? n.landParcelId : "", businessUnitId: vis.has("unit") ? n.businessUnitId : "", commodityId: vis.has("unit") && vis.has("commodity") ? n.commodityId : "", cycleId: vis.has("unit") && vis.has("commodity") && vis.has("cycle") ? n.cycleId : "" }; }
      return n;
    });
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  };

  if (!mode) return (
    <div className="space-y-4"><PageHeader title="Laporan diarsipkan" description={r.title} />
      <p role="status" className="rounded-xl border border-mist bg-paper p-5 text-sm">Laporan yang diarsipkan bersifat final dan tidak dapat diubah.</p>
      <Link href={`${base}/${encodeURIComponent(r.id)}`} className="font-semibold text-leaf hover:underline">Kembali ke detail</Link></div>
  );

  const isDraft = mode === "draft";
  const { changes, summary } = diffReport(r, values);
  const important = isImportantChange(changes);
  const views: AttachmentView[] = att.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, at: a.uploadedAt, previewUrl: a.url, storage: a.storage }));

  function fail(res: Exclude<Awaited<ReturnType<typeof activityService.update>>, { kind: "ok" }>) {
    if (res.kind === "invalid") { setError({ message: res.message, conflict: false }); if (res.fieldErrors) setErrors(res.fieldErrors); setFocusTick((t) => t + 1); }
    else if (res.kind === "rejected") setError({ message: res.code === "VERSION_CONFLICT" ? "Laporan sudah diubah di tempat lain sejak Anda membukanya. Muat ulang data terbaru; perubahan yang belum disimpan di formulir ini akan hilang." : res.message, conflict: res.code === "VERSION_CONFLICT" });
    else if (res.kind === "unauthenticated") setError({ message: "Sesi Anda telah berakhir. Silakan login kembali.", conflict: false });
    else if (res.kind === "forbidden") setError({ message: "Akun Anda tidak berhak mengubah laporan ini.", conflict: false });
    else setError({ message: res.message, conflict: false });
  }

  /** Foto kamera aplikasi langsung diunggah (dengan titik GPS & waktu jepret). */
  async function addPhoto(p: CapturedPhoto): Promise<string | null> {
    const fileName = `foto-${p.capture.capturedAt.replace(/[:.]/g, "-")}.jpg`;
    const bad = validateAttachmentFile({ name: fileName, type: "image/jpeg", size: p.blob.size }, att.length);
    if (bad) return bad;
    const res = await activityService.uploadAttachment(r.id, { id: crypto.randomUUID(), fileName, mimeType: "image/jpeg", sizeBytes: p.blob.size, blob: p.blob, capture: p.capture }, att.length);
    if (res.kind === "ok") { setAtt(res.data.attachments); setVersion(res.data.version); setErrors((e) => { const { attachments: _a, ...rest } = e; void _a; return rest; }); return null; }
    return res.kind === "rejected" || res.kind === "invalid" ? res.message : "Foto gagal diunggah.";
  }
  async function removeFile(aid: string) {
    const res = await activityService.removeAttachment(r.id, aid);
    if (res.kind === "ok") { setAtt(res.data.attachments); setVersion(res.data.version); toast.push("Dokumentasi dihapus dari draf."); } else fail(res as never);
  }

  async function save(submit: boolean) {
    setError(null);
    // Koreksi laporan lama tidak dipaksa ulang bukti lapangan; server memeriksa ulang bila lokasi/lahan/tipe diubah.
    const errs = validateActivityAll(values, att.length, new Date(), mode !== "correction");
    // Draf boleh disimpan dengan isian belum lengkap kecuali identitas dasar; pengiriman dan koreksi harus lengkap.
    const needFull = submit || !isDraft;
    const relevant = needFull ? errs : Object.fromEntries(Object.entries(errs).filter(([k]) => ["farmerId", "type", "title", "date"].includes(k)));
    if (!isDraft) { const m = validateActivityReason(reason); if (m) relevant.reason = m; if (summary.length === 0) relevant.changes = "Belum ada perubahan untuk dikoreksi."; if (important && !ack) relevant.ack = "Konfirmasi perubahan penting terlebih dahulu."; }
    setErrors(relevant);
    if (Object.keys(relevant).length) return setFocusTick((t) => t + 1);
    setBusy(true);
    if (isDraft) {
      let cur = r;
      if (summary.length) {
        const res = await activityService.update(r.id, { changes, expectedVersion: version });
        if (res.kind !== "ok") { setBusy(false); return fail(res); }
        cur = res.data; setVersion(res.data.version);
      }
      if (submit) {
        const res = await activityService.submit(r.id, { expectedVersion: cur.version }, submitKey.current);
        setBusy(false);
        if (res.kind !== "ok") return fail(res);
        return setDone({ kind: "submitted", report: res.data });
      }
      setBusy(false);
      return setDone({ kind: "draft", report: cur });
    }
    const res = await activityService.correct(r.id, { changes, reason: reason.trim(), expectedVersion: version });
    setBusy(false);
    if (res.kind !== "ok") return fail(res);
    setDone({ kind: "corrected", report: res.data });
  }

  if (done) {
    const t = done.kind === "submitted" ? "Laporan terkirim" : done.kind === "corrected" ? "Koreksi tersimpan" : "Draf diperbarui";
    return (
      <section aria-labelledby="edit-done-title" className="space-y-5 rounded-xl border border-mist bg-white p-6 sm:p-8">
        <h1 id="edit-done-title" tabIndex={-1} className="font-display text-2xl font-extrabold text-forest outline-none">{t}</h1>
        <p className="text-[0.95rem]">Perubahan diterima server dan tercatat di riwayat.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`${base}/${encodeURIComponent(done.report.id)}`} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Lihat detail laporan</Link>
          <Link href={base} className="rounded-full border border-[#7d8d82] px-5 py-3 text-sm font-semibold hover:border-leaf">Ke daftar laporan</Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={isDraft ? "Ubah Draf Laporan" : "Koreksi Laporan"} description={r.title} />
      <div className="flex flex-wrap items-center gap-3 text-sm"><ReportStatusBadge status={r.status} /><span className="text-muted">Versi {version}</span></div>
      {!isDraft && <p className="rounded-xl bg-paper p-4 text-sm">Laporan ini sudah dikirim. Isinya tidak diubah diam-diam: koreksi memerlukan alasan, dan versi sebelumnya tetap tersimpan di riwayat. Dokumentasi yang sudah ada tidak dapat dihapus, hanya ditambah.</p>}
      {error && (
        <div role="alert" className="rounded-xl border border-[#e3b4ad] bg-[#fdf1ef] p-4 text-sm text-[#7d2217]" data-testid="edit-error">
          {error.message}
          {error.conflict && <div className="mt-2"><button type="button" onClick={reload} className="font-semibold underline">Muat ulang data terbaru</button></div>}
        </div>
      )}
      <form ref={formRef} noValidate onSubmit={(e) => { e.preventDefault(); void save(false); }} className="space-y-8 rounded-xl border border-mist bg-white p-5 sm:p-8">
        <Part title="Identitas aktivitas"><IdentityFields values={values} errors={errors} set={set} /></Part>
        <Part title="Petani dan relasi">
          <p className="mb-3 text-sm">Petani: <span className="font-semibold">{r.farmerName}</span>. Petani tidak dapat diganti pada laporan yang sudah dibuat.</p>
          <RelationFields values={values} errors={errors} set={set} />
        </Part>
        <Part title="Detail aktivitas"><DetailFields values={values} errors={errors} set={set} /></Part>
        <Part title="Dokumentasi"><AttachmentPicker items={views} onCapture={addPhoto} land={land} onRemove={isDraft ? (aid) => void removeFile(aid) : undefined} error={errors.attachments}
          note={isDraft ? "Berkas langsung diunggah dan dapat dihapus selama masih draf." : "Berkas yang ditambahkan tercatat di riwayat dan tidak dapat dihapus."} /></Part>
        <Part title="Hasil dan tindak lanjut"><OutcomeFields values={values} errors={errors} set={set} /></Part>

        {!isDraft && (
          <Part title="Alasan dan ringkasan koreksi">
            <div className="space-y-4">
              <Field id="reason" label="Alasan koreksi" required error={errors.reason}>{(p) => <textarea {...p} rows={3} className={inputClass} value={reason} onChange={(e) => { setReason(e.target.value); setErrors((x) => { const { reason: _x, ...rest } = x; void _x; return rest; }); }} />}</Field>
              <div data-testid="change-summary" aria-live="polite">
                <p className="mb-1 text-sm font-semibold">Ringkasan perubahan ({summary.length})</p>
                {summary.length === 0 ? <p className="text-sm text-muted">Belum ada perubahan.</p> : (
                  <ul className="space-y-1 text-sm">{summary.map((c) => <li key={c.field}><span className="font-semibold">{c.field}</span>: <span className="text-muted line-through">{c.previous || "(kosong)"}</span> → {c.next || "(kosong)"}</li>)}</ul>
                )}
                {errors.changes && <FieldError>{errors.changes}</FieldError>}
              </div>
              {important && (
                <Checkbox id="ack" checked={ack} error={errors.ack} onChange={(c) => { setAck(c); setErrors((x) => { const { ack: _a, ...rest } = x; void _a; return rest; }); }}>
                  Saya memahami bahwa perubahan tipe, tanggal, atau relasi (lahan, unit, komoditas, siklus) memengaruhi arti laporan dan akan tercatat di riwayat.
                </Checkbox>
              )}
            </div>
          </Part>
        )}

        <div className="flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <Link href={`${base}/${encodeURIComponent(r.id)}`} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf">Batal</Link>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
              {busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Menyimpan…</> : <><Save aria-hidden className="size-4" /> {isDraft ? "Simpan draf" : "Simpan koreksi"}</>}
            </button>
            {isDraft && <button type="button" disabled={busy} onClick={() => void save(true)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-leaf px-7 text-[0.95rem] font-semibold text-leaf hover:bg-mist disabled:opacity-70"><Send aria-hidden className="size-4" /> Simpan dan kirim</button>}
          </div>
        </div>
      </form>
    </div>
  );
}
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (<section><h2 className="mb-4 font-display text-lg font-bold text-forest">{title}</h2>{children}</section>);
}
