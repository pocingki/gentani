"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { STATUS_HELP, timeRange, typeLabel } from "@/features/ipit/activity/labels";
import { canArchive, canMarkNeedsCorrection, editModeOf } from "@/features/ipit/activity/rules";
import type { ActivityHistoryEntry, ActivityReport } from "@/features/ipit/activity/types";
import { validateActivityReason } from "@/features/ipit/activity/validation";
import { formatDateTime, formatShortDate } from "@/features/ipit/dashboard/format";
import { activityService } from "@/services/ipit/activity";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { AttachmentPicker, type AttachmentView } from "./ActivityFormFields";
import { ReportStatusBadge } from "./badges";
import { FileAppealButton } from "../review/AppealsView";
import { canFileAppeal } from "@/features/ipit/review/appeals";
import { useSession } from "../shell/SessionContext";

const base = "/ipit/dashboard/laporan";
const btn = "inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white";
const KIND: Record<ActivityHistoryEntry["kind"], string> = { dibuat: "Dibuat", diubah: "Diubah", dikirim: "Dikirim", "koreksi-diminta": "Ditandai perlu koreksi", dikoreksi: "Dikoreksi", dokumentasi: "Dokumentasi ditambah", diarsipkan: "Diarsipkan" };

export function ActivityDetail({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => activityService.get(id), [id]);
  const hist = useAsyncResult(() => activityService.getHistory(id), [id, result?.kind === "ok" ? result.data.version : 0]);
  if (result === null) return <LoadingNote>Memuat laporan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Laporan aktivitas" />;
  return <Detail r={result.data} history={hist.result} reload={reload} />;
}

function Sec({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (<section aria-labelledby={id} className="rounded-xl border border-mist bg-white p-5 sm:p-6"><h2 id={id} className="mb-3 font-display text-lg font-bold text-forest">{title}</h2>{children}</section>);
}
function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (<dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{rows.map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-words">{v || <span className="text-muted">—</span>}</dd></div>))}</dl>);
}

type Action = "needs-correction" | "archive" | null;

function Detail({ r, history, reload }: { r: ActivityReport; history: ReturnType<typeof useAsyncResult<ActivityHistoryEntry[]>>["result"]; reload: () => void }) {
  const [action, setAction] = useState<Action>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const role = useSession().user.ipitRole;
  const eid = encodeURIComponent(r.id);
  const mode = editModeOf(r.status);
  const att: AttachmentView[] = r.attachments.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, at: a.uploadedAt, previewUrl: a.url, storage: a.storage }));

  async function run() {
    const msg = validateActivityReason(reason);
    if (msg) return setErr(msg);
    setBusy(true); setErr(null);
    const input = { reason: reason.trim(), expectedVersion: r.version };
    const res = action === "archive" ? await activityService.archive(r.id, input) : await activityService.markNeedsCorrection(r.id, input);
    setBusy(false);
    if (res.kind === "ok") { setAction(null); setReason(""); toast.push(action === "archive" ? "Laporan diarsipkan." : "Laporan ditandai perlu koreksi."); reload(); }
    else if (res.kind === "invalid") setErr(res.message);
    else if (res.kind === "rejected") setErr(res.code === "VERSION_CONFLICT" ? "Laporan sudah berubah di tempat lain. Muat ulang data terbaru lalu coba lagi." : res.message);
    else if (res.kind === "unauthenticated") setErr("Sesi Anda telah berakhir. Silakan login kembali.");
    else if (res.kind === "forbidden") setErr("Akun Anda tidak berhak melakukan tindakan ini.");
    else setErr(res.message);
  }

  return (
    <div className="space-y-6">
      <PageHeader title={r.title} actions={
        <div className="flex flex-wrap gap-2">
          {mode && <Link href={`${base}/${eid}/edit`} className={btn}><Pencil aria-hidden className="size-4" /> {mode === "draft" ? "Ubah draf" : "Koreksi laporan"}</Link>}
          {canMarkNeedsCorrection(r.status) && <button type="button" onClick={() => { setAction("needs-correction"); setReason(""); setErr(null); }} className={btn}>Tandai perlu koreksi</button>}
          {canArchive(r.status) && <button type="button" onClick={() => { setAction("archive"); setReason(""); setErr(null); }} className={btn}>Arsipkan</button>}
        </div>} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span>Nomor laporan: {r.reportNumber ? <span className="font-mono">{r.reportNumber}</span> : <span className="text-muted">belum diterbitkan</span>}</span>
        <ReportStatusBadge status={r.status} />
        <span className="text-muted">Versi {r.version}</span>
      </div>
      {r.reviewStatus === "rejected" && (
        <section aria-labelledby="appeal-title" className="rounded-xl border border-[#e8c4bd] bg-[#fdf3f1] p-4 text-sm">
          <h2 id="appeal-title" className="font-display text-base font-bold text-[#a1301f]">Laporan ditolak reviewer</h2>
          <p className="mt-1">Laporan yang ditolak tidak dapat dikoreksi. Bila keputusan ini dinilai keliru, ajukan banding; banding ditangani peninjau lain, dan statusnya dapat dipantau di menu Banding.</p>
          {canFileAppeal(role) && <div className="mt-3"><FileAppealButton reportId={r.id} kind="report-decision" onFiled={reload} /></div>}
        </section>
      )}
      {!r.reportNumber && <p className="-mt-3 text-xs text-muted">Nomor laporan diterbitkan oleh server saat laporan dikirim; tidak dibuat oleh frontend.</p>}
      <section aria-labelledby="st-h" className="rounded-xl border border-mist bg-paper p-5">
        <h2 id="st-h" className="font-display text-base font-bold text-forest">Arti status saat ini</h2>
        <p className="mt-1 text-sm">{STATUS_HELP[r.status]}</p>
      </section>

      <Sec id="s-umum" title="Ringkasan aktivitas">
        <Dl rows={[["Tipe", typeLabel(r.type)], ["Tanggal", formatShortDate(r.date)], ["Waktu", timeRange(r.startTime, r.endTime)],
          ["Petani", <Link key="f" href={`/ipit/dashboard/petani/${encodeURIComponent(r.farmerId)}`} className="font-semibold text-leaf hover:underline">{r.farmerName}</Link>],
          ["ID Petani", r.farmerNationalId ?? "Belum diterbitkan"], ["Pendamping", r.companion.name], ["Deskripsi", <span key="d" className="whitespace-pre-wrap">{r.description}</span>]]} />
      </Sec>
      <Sec id="s-rel" title="Lahan, unit usaha, komoditas, dan siklus">
        <Dl rows={[["Lahan", r.landName ?? r.landParcelId], ["Unit usaha", r.businessUnitName ?? r.businessUnitId], ["Komoditas", r.commodityName ?? r.commodityId], ["Siklus produksi", r.cycleLabel ?? r.cycleId]]} />
        {!r.landParcelId && !r.businessUnitId && <p className="mt-2 text-xs text-muted">Aktivitas ini tidak dihubungkan ke lahan atau unit usaha tertentu.</p>}
      </Sec>
      <Sec id="s-lok" title="Lokasi">
        <Dl rows={[["Wilayah", [r.regencyName, r.provinceName].filter(Boolean).join(", ")], ["Koordinat", r.coordinates ? `${r.coordinates.lat}, ${r.coordinates.lng}${r.coordinates.accuracyM != null ? ` (akurasi ±${r.coordinates.accuracyM} m)` : ""}` : "Tidak dicatat"]]} />
      </Sec>
      <Sec id="s-dok" title={`Dokumentasi (${att.length})`}>
        <AttachmentList items={att} />
      </Sec>
      <Sec id="s-hasil" title="Hasil dan tindak lanjut">
        <Dl rows={[["Hasil", <span key="o" className="whitespace-pre-wrap">{r.outcome}</span>], ["Tindak lanjut", <span key="u" className="whitespace-pre-wrap">{r.followUp}</span>]]} />
      </Sec>
      <Sec id="s-waktu" title="Waktu dan pengiriman">
        <Dl rows={[["Dibuat", formatDateTime(r.createdAt)], ["Diperbarui", formatDateTime(r.updatedAt)], ["Dikirim", r.submittedAt ? formatDateTime(r.submittedAt) : "Belum dikirim"], ["Dikirim oleh", r.submittedBy]]} />
      </Sec>
      <Sec id="s-riwayat" title="Riwayat">
        {history === null && <LoadingNote>Memuat riwayat…</LoadingNote>}
        {history && history.kind !== "ok" && <p className="text-sm text-[#a1301f]">Riwayat tidak dapat dimuat.</p>}
        {history?.kind === "ok" && (history.data.length === 0 ? <p className="text-sm text-muted">Belum ada riwayat.</p> : (
          <ol className="space-y-3" data-testid="history">
            {history.data.map((h) => (
              <li key={h.id} className="rounded-lg border border-mist p-3 text-sm" data-testid="history-item">
                <p className="font-semibold">{KIND[h.kind]} <span className="font-normal text-muted">· versi {h.version} · {formatDateTime(h.at)} · {h.by}</span></p>
                {h.summary && <p className="mt-1">{h.summary}</p>}
                {h.reason && <p className="mt-1 text-muted">Alasan: {h.reason}</p>}
                {h.changes.length > 0 && <ul className="mt-2 space-y-1 text-xs">{h.changes.map((c) => <li key={c.field}><span className="font-semibold">{c.field}</span>: <span className="text-muted line-through">{c.previous || "(kosong)"}</span> → {c.next || "(kosong)"}</li>)}</ul>}
              </li>
            ))}
          </ol>
        ))}
      </Sec>

      <Dialog open={action !== null} onClose={() => setAction(null)} title={action === "archive" ? "Arsipkan laporan?" : "Tandai perlu koreksi?"}
        description={action === "archive" ? "Laporan yang diarsipkan bersifat final dan tidak dapat diubah. Alasan tercatat di riwayat." : "Pendamping akan diminta mengoreksi laporan. Alasan tercatat di riwayat."}>
        <div className="mt-4 space-y-4">
          <Field id="act-reason" label="Alasan" required error={err ?? undefined}>{(p) => <textarea {...p} rows={3} className={inputClass} value={reason} onChange={(e) => { setReason(e.target.value); setErr(null); }} />}</Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAction(null)} className="rounded-full border border-[#7d8d82] px-5 py-2.5 text-sm font-semibold">Batal</button>
            <button type="button" disabled={busy} onClick={() => void run()} className="rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest disabled:opacity-70">{busy ? "Menyimpan…" : action === "archive" ? "Ya, arsipkan" : "Ya, tandai"}</button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function AttachmentList({ items }: { items: AttachmentView[] }) {
  if (items.length === 0) return <p className="text-sm text-muted">Tidak ada dokumentasi.</p>;
  return <AttachmentPicker items={items} onAdd={() => []} busy note="" readOnly />;
}
