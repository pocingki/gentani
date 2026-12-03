"use client";

import Link from "next/link";
import { useState } from "react";
import { Map as MapIcon, Pencil, Ruler } from "lucide-react";
import { formatDateTime } from "@/features/ipit/dashboard/format";
import { STATUS_HELP, TENURE_LABEL, formatAreaBoth } from "@/features/ipit/land/labels";
import { canResubmitVerification, canStartSurvey } from "@/features/ipit/land/rules";
import { canReview } from "@/features/ipit/land/rules";
import type { GeometryRevision, LandParcel, ReviewDecision } from "@/features/ipit/land/types";
import { photoConfig, photoCategories } from "@/config/land";
import { farmerService } from "@/services/ipit/farmers";
import { landService } from "@/services/ipit/land";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { GeometryPreview } from "./GeometryPreview";
import { LandIdText, LandStatusBadge, UsageChips, VerificationBadge } from "./badges";

const base = "/ipit/dashboard/lahan";
const btn = "inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white";

export function LandDetail({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => landService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat data lahan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data lahan" />;
  return <Detail p={result.data} demo={result.demo} reload={reload} />;
}

function Sec({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (<section aria-labelledby={id} className="rounded-xl border border-mist bg-white p-5 sm:p-6"><h2 id={id} className="mb-3 font-display text-lg font-bold text-forest">{title}</h2>{children}</section>);
}
function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (<dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{rows.map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v || <span className="text-muted">—</span>}</dd></div>))}</dl>);
}

function Detail({ p, demo, reload }: { p: LandParcel; demo: boolean; reload: () => void }) {
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const eid = encodeURIComponent(p.id);
  const farmer = useAsyncResult(() => farmerService.get(p.farmerId), [p.farmerId]);
  const f = farmer.result?.kind === "ok" ? farmer.result.data : null;
  const shapes = [
    ...(p.geometry ? [{ ring: p.geometry.coordinates[0], kind: "active" as const, closed: true }] : []),
    ...(p.pendingRevision ? [{ ring: p.pendingRevision.geometry.coordinates[0], kind: "pending" as const, closed: true }] : []),
  ];
  const sv = p.survey;

  return (
    <div className="space-y-6">
      <PageHeader title={p.name} actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/${eid}/peta`} className={btn}><MapIcon aria-hidden className="size-4" /> Lihat peta</Link>
          <Link href={`${base}/${eid}/edit`} className={btn}><Pencil aria-hidden className="size-4" /> Ubah data</Link>
          {canStartSurvey(p) && <Link href={`${base}/${eid}/ukur`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest"><Ruler aria-hidden className="size-4" /> {p.geometry ? "Ukur ulang (GPS)" : "Mulai pengukuran GPS"}</Link>}
        </div>} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span>ID Lahan: <LandIdText id={p.landId} /></span><LandStatusBadge status={p.status} /><VerificationBadge status={p.verification.status} />
        {demo && <span className="rounded-full bg-[#f1ecd6] px-2.5 py-1 text-xs font-bold text-[#5c4d0e]">DEMO</span>}
      </div>
      {!p.landId && <p className="-mt-3 text-xs text-muted">ID Lahan diterbitkan oleh server; tidak dibuat oleh frontend.</p>}

      <section aria-labelledby="st-h" className="rounded-xl border border-mist bg-paper p-5">
        <h2 id="st-h" className="font-display text-base font-bold text-forest">Arti status saat ini</h2>
        <p className="mt-1 text-sm">{STATUS_HELP[p.status]}</p>
        <p className="mt-2 text-xs text-muted">Poligon yang valid tidak otomatis terverifikasi. Verifikasi adalah proses terpisah oleh pihak berwenang.</p>
        {p.status === "belum-diukur" && <p className="mt-2 text-sm">Lahan yang belum diukur tidak menghalangi pendampingan petani.</p>}
      </section>

      {p.pendingRevision && (
        <section role="status" aria-labelledby="pend-h" className="rounded-xl border border-[#e3c98e] bg-[#fbf3dc] p-5">
          <h2 id="pend-h" className="font-display text-base font-bold text-[#5c4d0e]">Ada revisi geometri menunggu verifikasi</h2>
          <p className="mt-1 text-sm text-[#5c4d0e]">Survei ulang ({formatAreaBoth(p.pendingRevision.areaM2)}, diajukan {formatDateTime(p.pendingRevision.submittedAt)}) belum menggantikan poligon yang berlaku. Poligon terverifikasi tetap dipakai sampai revisi disetujui.</p>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Sec id="s-sum" title="Ringkasan">
          <Dl rows={[
            ["Petani", <span key="f"><Link href={`/ipit/dashboard/petani/${encodeURIComponent(p.farmerId)}`} className="font-semibold text-forest hover:underline">{p.farmerName}</Link>{f && <span className="block text-xs text-muted">NIK {f.nikMasked}</span>}</span>],
            ["Luas", p.areaM2 === null ? "Belum diukur" : formatAreaBoth(p.areaM2)],
            ["Titik tengah", p.centroid ? `${p.centroid[1].toFixed(6)}, ${p.centroid[0].toFixed(6)} (WGS84)` : "Belum diukur"],
            ["Penggunaan", <UsageChips key="u" usages={p.usages} main={p.mainUsage} />],
            ["Komoditas", p.commodity],
            ["Dibuat", `${formatDateTime(p.createdAt)} oleh ${p.createdBy}`],
            ["Diperbarui", `${formatDateTime(p.updatedAt)} oleh ${p.updatedBy}`],
          ]} />
        </Sec>
        <Sec id="s-geo" title="Bentuk lahan">
          {shapes.length ? <GeometryPreview shapes={shapes} label={`Pratinjau bentuk lahan ${p.name}`} height={240} /> : <p className="text-sm text-muted">Belum ada batas lahan. Lakukan pengukuran GPS untuk menghasilkan poligon dan luas.</p>}
        </Sec>
      </div>

      <Sec id="s-loc" title="Lokasi dan penguasaan">
        <Dl rows={[
          ["Lokasi", [p.location.villageName, p.location.districtName, p.location.regencyName, p.location.provinceName].filter(Boolean).join(", ")],
          ["Deskripsi lokasi", p.location.detail],
          ["Penguasaan", TENURE_LABEL[p.tenure]], ["Keterangan penguasaan", p.tenureNote],
          ["Hak formal (sertifikat)", p.hasFormalTitle === null ? "Belum dicatat" : p.hasFormalTitle ? "Ada" : "Tidak ada (lahan tetap dicatat karena benar-benar digunakan/dikelola)"],
          ["Kondisi akses", p.accessConditions], ["Catatan", p.notes],
        ]} />
        <p className="mt-3 text-xs text-muted">Lokasi lahan dapat berbeda dari domisili petani dan wilayah pendamping.</p>
      </Sec>

      <Sec id="s-survey" title="Survei dan verifikasi">
        <Dl rows={[
          ["Tanggal survei", sv.surveyedAt ? formatDateTime(sv.surveyedAt) : "Belum ada survei"],
          ["Surveyor", sv.surveyor?.name ?? ""],
          ["Metode", sv.method === "gps-keliling" ? "GPS berjalan keliling batas lahan" : ""],
          ["Jumlah titik batas", sv.vertexCount || ""],
          ["Akurasi GPS", sv.meanAccuracyM !== null ? `rata-rata ${sv.meanAccuracyM.toFixed(1)} m, terburuk ${sv.maxAccuracyM?.toFixed(1)} m` : ""],
          ["Titik akurasi rendah", sv.vertexCount ? `${sv.lowAccuracyVertexCount} dari ${sv.vertexCount}` : ""],
          ["Verifikasi", <span key="v"><VerificationBadge status={p.verification.status} />{p.verification.reviewedBy && <span className="ml-2 text-xs text-muted">oleh {p.verification.reviewedBy}, {p.verification.reviewedAt && formatDateTime(p.verification.reviewedAt)}</span>}</span>],
          ["Catatan verifikasi", p.verification.note],
        ]} />
        <VerifyActions p={p} isAdmin={isAdmin} reload={reload} />
        <Photos p={p} />
      </Sec>

      <History id={p.id} />

      <Sec id="s-unit" title="Unit usaha terkait">
        <p className="text-sm text-muted">Hubungan lahan dengan unit usaha belum tersedia dan akan dibangun pada fase berikutnya. Tidak ada relasi yang ditampilkan.</p>
      </Sec>
    </div>
  );
}

function Photos({ p }: { p: LandParcel }) {
  return (
    <div className="mt-5 border-t border-mist pt-4">
      <h3 className="font-display text-base font-bold text-forest">Foto lapangan</h3>
      <p className="mt-1 text-xs text-muted">Waktu dan lokasi foto adalah klaim perangkat, bukan bukti keaslian. Target minimal {photoConfig.targetCount} foto dari sudut berbeda bila memungkinkan.</p>
      {p.photos.length === 0 ? <p className="mt-2 text-sm text-muted">Belum ada foto tercatat ({p.survey.photoCount} dilaporkan pada survei terakhir).</p> : (
        <ul className="mt-2 divide-y divide-mist text-sm">
          {p.photos.map((ph) => (
            <li key={ph.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{photoCategories.find((c) => c[0] === ph.category)?.[1]} — {ph.fileName}{ph.description && <span className="block text-xs text-muted">{ph.description}</span>}</span>
              <span className="text-xs text-muted">{ph.uploadStatus}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted">Berkas foto disimpan privat di server dan tidak ditautkan secara publik.</p>
    </div>
  );
}

function VerifyActions({ p, isAdmin, reload }: { p: LandParcel; isAdmin: boolean; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [dlg, setDlg] = useState<ReviewDecision["decision"] | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | undefined>();

  async function resubmit() {
    setBusy(true); setMsg(null);
    const r = await landService.requestVerification(p.id);
    setBusy(false);
    if (r.kind === "ok") { toast.push(r.persisted ? "Pengajuan verifikasi dikirim." : "Mode demo: pengajuan hanya di memori."); reload(); } else setMsg(r.kind === "rejected" || r.kind === "error" || r.kind === "invalid" ? r.message : "Tidak diizinkan.");
  }
  async function review() {
    if (!dlg) return;
    if (dlg !== "approve" && note.trim().length < 5) return setErr("Catatan wajib diisi (minimal 5 karakter).");
    setBusy(true);
    const r = await landService.review(p.id, { decision: dlg, note });
    setBusy(false);
    if (r.kind === "ok") { setDlg(null); setNote(""); toast.push("Keputusan verifikasi disimpan."); reload(); } else setErr(r.kind === "rejected" || r.kind === "error" || r.kind === "invalid" ? r.message : "Anda tidak berwenang memverifikasi.");
  }
  const showReview = isAdmin && canReview(p);
  if (!canResubmitVerification(p) && !showReview) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {canResubmitVerification(p) && <button type="button" disabled={busy} onClick={resubmit} className={btn}>Ajukan ulang verifikasi</button>}
      {showReview && (<>
        <button type="button" onClick={() => { setDlg("approve"); setErr(undefined); }} className={btn}>Setujui</button>
        <button type="button" onClick={() => { setDlg("return"); setErr(undefined); }} className={btn}>Kembalikan untuk perbaikan</button>
        <button type="button" onClick={() => { setDlg("reject"); setErr(undefined); }} className="inline-flex min-h-11 items-center rounded-full border border-[#a1301f] px-5 text-sm font-semibold text-[#a1301f] hover:bg-[#a1301f] hover:text-white">Tolak</button>
        <span className="text-xs text-muted">Aksi verifikator; server yang menegakkan wewenang.</span>
      </>)}
      {msg && <p role="alert" className="w-full text-sm text-[#a1301f]">{msg}</p>}
      <Dialog open={dlg !== null} onClose={() => setDlg(null)} title={dlg === "approve" ? "Setujui hasil survei" : dlg === "return" ? "Kembalikan untuk perbaikan" : "Tolak hasil survei"} description="Keputusan dicatat beserta nama pemeriksa dan waktu.">
        <Field id="rv-note" label="Catatan" required={dlg !== "approve"} optional={dlg === "approve"} error={err}>
          {(pp) => <textarea {...pp} rows={3} className={inputClass} value={note} onChange={(e) => { setNote(e.target.value); setErr(undefined); }} />}
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setDlg(null)} className="rounded-full border border-[#7d8d82] px-5 py-2.5 text-sm font-semibold">Batal</button>
          <button type="button" disabled={busy} onClick={review} className="rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Simpan keputusan</button>
        </div>
        {err && <FieldError>{err}</FieldError>}
      </Dialog>
    </div>
  );
}

function History({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => landService.getHistory(id), [id]);
  return (
    <Sec id="s-hist" title="Riwayat geometri">
      {result === null && <LoadingNote>Memuat riwayat geometri…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Riwayat geometri" />}
      {result?.kind === "ok" && (result.data.length === 0 ? (
        <p className="text-sm text-muted">Belum ada revisi geometri. Setiap perubahan batas yang diterima akan tercatat di sini beserta pelaku, waktu, dan alasan.</p>
      ) : (
        <ol className="space-y-3">
          {result.data.map((r: GeometryRevision) => (
            <li key={r.id} className="rounded-lg border border-mist p-3 text-sm">
              <p className="font-semibold">Revisi {r.revision} · {formatDateTime(r.changedAt)}</p>
              <p>Oleh {r.changedBy} · sumber: {r.source === "survei-gps" ? "survei GPS" : r.source === "koreksi-verifikator" ? "koreksi verifikator" : "impor"} · verifikasi: {r.verification}</p>
              <p>Luas: {r.previousAreaM2 === null ? "—" : formatAreaBoth(r.previousAreaM2)} → {formatAreaBoth(r.newAreaM2)}</p>
              <p className="text-muted">Alasan: {r.reason}</p>
            </li>
          ))}
        </ol>
      ))}
      <p className="mt-3 text-xs text-muted">Riwayat yang berwenang disimpan dan dijaga oleh server; tampilan ini hanya membacanya.</p>
    </Sec>
  );
}
