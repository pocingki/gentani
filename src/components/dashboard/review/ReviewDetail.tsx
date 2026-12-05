"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { reviewService } from "@/services/ipit/review/review.service";
import type { AiResult, Flag, ReviewDetail as Detail, ReviewResult } from "@/features/ipit/review/types";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { BackLink, Card, Gate, idr, LedgerBadge, Notice, ReasonAction, ReviewBadge, RiskBadge, Stat, useReview, when } from "./shared";

const SEV = { high: "danger", medium: "pending", info: "neutral" } as const;
const SEV_LABEL = { high: "Perlu verifikasi segera", medium: "Perlu diperiksa", info: "Informasi" } as const;
const ELIG = { eligible: ["Memenuhi aturan", "success"], "needs-review": ["Perlu pertimbangan reviewer", "pending"], ineligible: ["Belum memenuhi aturan", "danger"] } as const;
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
const txt = (v: unknown) => (typeof v === "string" ? v : "");

function PhotoAi({ r, file }: { r: AiResult; file?: string }) {
  const o = r.output;
  return (
    <div className="rounded-lg border border-mist p-3">
      <p className="text-sm font-semibold">Agen Verifikasi Bukti · foto: {file ?? r.attachmentId}</p>
      <dl className="mt-2 grid gap-3 text-sm md:grid-cols-2">
        <div><dt className="font-semibold">Objek terlihat</dt><dd>{list(o.visibleObjects).join(", ") || "—"}</dd></div>
        <div><dt className="font-semibold">Interpretasi AI (bukan fakta)</dt><dd>{txt(o.aiInterpretation) || "—"}</dd></div>
        <div><dt className="font-semibold">Klaim pendamping</dt><dd>{txt(o.companionClaim) || "—"}</dd></div>
        <div><dt className="font-semibold">Tidak diketahui</dt><dd>{list(o.unknown).join("; ") || "—"}</dd></div>
        <div><dt className="font-semibold">Kecocokan dengan tipe aktivitas</dt><dd>{txt(o.activityTypeFit)}</dd></div>
        <div><dt className="font-semibold">Kualitas foto</dt><dd>{txt(o.quality)} {list(o.qualityNotes).join("; ")}</dd></div>
        {list(o.concerns).length > 0 && <div className="md:col-span-2"><dt className="font-semibold">Hal yang perlu dicek manusia</dt><dd>{list(o.concerns).join("; ")}</dd></div>}
      </dl>
    </div>
  );
}
const JOB_LABEL: Record<string, string> = { report: "Agen Aktivitas Lapangan", photo: "Agen Verifikasi Bukti (foto)", consistency: "Agen Verifikasi Bukti (kecocokan)", reward: "Agen Kelayakan Reward" };
function AiPanel({ d }: { d: Detail }) {
  const names = new Map(d.evidenceFiles.map((f) => [f.id, f.fileName]));
  const cur = d.report.version;
  const latest = (k: string) => d.ai.results.find((r) => r.kind === k && r.reportVersion === cur);
  const rep = latest("report"), cons = latest("consistency"), rw = latest("reward");
  const photos = d.ai.results.filter((r) => r.kind === "photo" && r.reportVersion === cur);
  const retry = async (id: string) => { await reviewService.retryAiJob(id); location.reload(); };
  const failed = d.ai.jobs.filter((j) => j.current && (j.status === "failed" || j.status === "unavailable"));
  return (
    <Card title="Tinjauan AI (masukan pendukung)" id="ai">
      <Notice>{d.ai.notice}</Notice>
      {!d.ai.configured && <p role="status" className="rounded-lg bg-[#fbe5d3] px-4 py-3 text-sm text-[#7a3a0b]">AI tidak tersedia{d.ai.unavailableReason ? `: ${d.ai.unavailableReason}` : ""}. Laporan ini perlu ditinjau manual sepenuhnya; tidak ada persetujuan otomatis.</p>}
      {failed.map((j) => (
        <p key={j.id} role="status" className="flex flex-wrap items-center gap-3 text-sm text-[#7a3a0b]">Tugas AI {JOB_LABEL[j.kind] ?? j.kind} {j.status === "failed" ? "gagal" : "tidak tersedia"} ({j.attempts}× percobaan){j.error ? `: ${j.error}` : ""} — tinjau manual.
          <button type="button" onClick={() => retry(j.id)} className="min-h-11 rounded-full border border-leaf px-4 font-semibold text-leaf hover:bg-leaf hover:text-white">Coba lagi</button></p>
      ))}
      {rep && <div className="rounded-lg border border-mist p-3 text-sm"><p className="font-semibold">Agen Aktivitas Lapangan{rep.output.category ? ` · kategori: ${txt(rep.output.category)}` : ""}</p><p>{txt(rep.output.summary)}</p>
        {list(rep.output.anomalies).length > 0 && <p className="mt-1 text-[#7a3a0b]"><span className="font-semibold">Hal janggal (periksa):</span> {list(rep.output.anomalies).join("; ")}</p>}
        {list(rep.output.missingInformation).length > 0 && <p className="mt-1"><span className="font-semibold">Informasi belum ada:</span> {list(rep.output.missingInformation).join("; ")}</p>}</div>}
      {photos.map((p) => <PhotoAi key={p.id} r={p} file={p.attachmentId ? names.get(p.attachmentId) : undefined} />)}
      {cons && <div className="rounded-lg border border-mist p-3 text-sm"><p className="font-semibold">Agen Verifikasi Bukti · kecocokan foto, GPS, waktu & uraian: {txt(cons.output.consistency)}</p>
        {(cons.output.issues as { field: string; note: string }[] | undefined)?.map((i, n) => <p key={n}>• {i.field}: {i.note}</p>)}</div>}
      {rw && <div className="rounded-lg border border-mist p-3 text-sm"><p className="font-semibold">Agen Kelayakan Reward (saran, tidak menetapkan reward): {txt(rw.output.recommendation)}</p><p>{list(rw.output.rationale).join("; ")}</p></div>}
      {d.ai.results.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer font-semibold">Metadata model & biaya</summary>
        <ul className="mt-2 space-y-1">{d.ai.results.map((r) => <li key={r.id}>{r.kind} · {r.provider}/{r.model} · prompt {r.promptVersion} · keyakinan {r.confidence ?? "—"} · token {r.tokensIn ?? "?"}/{r.tokensOut ?? "?"} · biaya {r.costUsd == null ? "tidak diketahui" : `US$ ${r.costUsd.toFixed(4)}`} · v{r.reportVersion}</li>)}</ul></details>}
    </Card>
  );
}
function Flags({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) return <p className="text-sm text-muted">Tidak ada bendera pada penilaian ini.</p>;
  return <ul className="space-y-2">{flags.map((f) => <li key={f.id} className="rounded-lg border border-mist p-3 text-sm"><Badge tone={SEV[f.severity]}>{SEV_LABEL[f.severity]}</Badge> <span className="ml-1 font-semibold">{f.code}</span><p className="mt-1">{f.message}</p></li>)}</ul>;
}

export function ReviewDetailView({ id }: { id: string }) {
  const { result, reload } = useReview(() => reviewService.detail(id), [id]);
  const role = useSession().user.ipitRole;
  const [msg, setMsg] = useState<string | null>(null);
  const run = (p: Promise<ReviewResult<unknown>>) => p.then((r) => { if (r.kind === "ok") { setMsg("Keputusan tersimpan."); reload(); return null; } return r.kind === "rejected" || r.kind === "forbidden" ? r.message : "Gagal menyimpan. Coba lagi."; });
  return (
    <div className="space-y-6">
      <BackLink href="/ipit/dashboard/tinjauan">← Antrean tinjauan</BackLink>
      <Gate result={result} subject="Detail tinjauan" onRetry={reload}>
        {(d) => {
          const a = d.assessment; const canDecide = d.reviewStatus === "pending" || d.reviewStatus === "escalated";
          return (
            <>
              <PageHeader title={d.report.title} description={`${d.report.reportNumber ?? "Tanpa nomor"} · ${d.activityTypeLabel} · ${d.report.date} · versi ${d.report.version}`} actions={<ReviewBadge s={d.reviewStatus} />} />
              {msg && <p role="status" className="rounded-lg bg-moss px-4 py-3 text-sm font-semibold text-forest">{msg}</p>}
              <Card title="Isi laporan (klaim pendamping)"><p className="whitespace-pre-line">{d.report.description}</p></Card>

              <Card title="Bukti terlampir" id="ev">
                {d.evidenceFiles.length === 0 ? <p className="text-muted">Tidak ada berkas.</p> : (
                  <ul className="grid gap-3 sm:grid-cols-2">{d.evidenceFiles.map((f) => (
                    <li key={f.id} className="rounded-lg border border-mist p-3 text-sm">
                      {f.url && f.mimeType.startsWith("image/") && (
                        // Bukti privat via URL bertanda + sesi: sengaja <img> langsung, BUKAN next/image (optimizer akan mem-proxy/cache berkas privat di server).
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.url} alt={`Bukti: ${f.fileName}`} className="mb-2 max-h-56 w-full rounded object-contain" />
                      )}
                      <p className="font-semibold">{f.fileName}</p><p className="text-muted">{f.mimeType} · {Math.round(f.sizeBytes / 1024)} KB{f.width ? ` · ${f.width}×${f.height}px` : ""}</p>
                      <p className="break-all text-xs text-muted">SHA-256 {f.sha256}</p>{f.perceptualHash && <p className="text-xs text-muted">pHash {f.perceptualHash}</p>}
                    </li>))}</ul>)}
                <p className="text-xs text-muted">Foto tidak membuktikan aktivitas terjadi; ia hanya satu bukti pendukung yang perlu dinilai manusia.</p>
              </Card>

              <Card title="Penilaian bukti dan risiko" id="as">
                {!a ? <p className="text-muted">Belum ada penilaian bukti.</p> : (
                  <>
                    {!d.assessmentIsCurrent && <Notice>Penilaian ini untuk versi laporan sebelumnya (v{a.reportVersion}); versi saat ini belum dinilai ulang.</Notice>}
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Stat label="Skor bukti" value={`${a.evidenceScore}/100`} hint="Kelengkapan & konsistensi dokumentasi" />
                      <Stat label="Skor risiko" value={<><span>{a.riskScore}</span> <RiskBadge level={a.riskLevel} /></>} hint="Akumulasi bendera; bukan vonis" />
                      <Stat label="Keyakinan AI" value={a.aiConfidence == null ? "—" : `${Math.round(a.aiConfidence * 100)}%`} hint={a.aiConfidence == null ? "AI tidak menilai" : "Keyakinan model, bukan kebenaran"} />
                      <Stat label="Kelayakan reward" value={d.eligibility ? <Badge tone={ELIG[d.eligibility.status][1]}>{ELIG[d.eligibility.status][0]}</Badge> : "—"} hint="Dari aturan deterministik" />
                    </div>
                    <p className="text-xs text-muted">Keempat nilai ini terpisah. Tidak satu pun menentukan reward sendirian; keputusan akhir ada pada reviewer. Lokasi GPS bukan bukti mutlak.</p>
                    <Flags flags={a.flags} />
                  </>
                )}
              </Card>

              <AiPanel d={d} />

              <Card title="Kelayakan reward (aturan)" id="el">
                {!d.eligibility ? <p className="text-muted">Belum dievaluasi.</p> : (
                  <>
                    <p>Aturan {d.eligibility.ruleKey ?? "—"}{d.eligibility.ruleVersion ? ` v${d.eligibility.ruleVersion}` : ""} · periode {d.eligibility.period ?? "—"} · nominal {idr(d.eligibility.amountIdr)}{d.eligibility.isDemoRule && " (nominal DEMO, bukan kebijakan resmi)"}</p>
                    {d.eligibility.holdRecommended && <p className="font-semibold text-[#7a3a0b]">Disarankan ditahan sampai ditinjau (risiko tinggi).</p>}
                    {[...d.eligibility.reasons, ...d.eligibility.missing].map((t, i) => <p key={i}>• {t}</p>)}
                  </>
                )}
                {d.ledger.length > 0 && <ul className="space-y-2">{d.ledger.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm"><LedgerBadge s={l.approvalStatus} /> {l.entryType} · {idr(l.amountIdr)} · {l.reason ?? ""}</li>)}</ul>}
              </Card>

              {role && role !== "youth_companion" && (
                <Card title="Keputusan reviewer" id="dec">
                  {!canDecide ? <p className="text-muted">Laporan ini sudah diputuskan ({d.reviewStatus}).</p> : (
                    <div className="flex flex-wrap gap-3">
                      <ReasonAction label="Setujui laporan" onSubmit={(r) => run(reviewService.decideReport(id, "approve", r, d.report.version))} />
                      <ReasonAction label="Minta koreksi" tone="neutral" onSubmit={(r) => run(reviewService.decideReport(id, "request-correction", r, d.report.version))} />
                      <ReasonAction label="Eskalasi" tone="neutral" onSubmit={(r) => run(reviewService.decideReport(id, "escalate", r, d.report.version))} />
                      <ReasonAction label="Tolak laporan" tone="danger" onSubmit={(r) => run(reviewService.decideReport(id, "reject", r, d.report.version))} />
                    </div>
                  )}
                  {d.ledger.filter((l) => l.entryType === "reward" && (l.approvalStatus === "pending" || l.approvalStatus === "on-hold")).map((l) => (
                    <div key={l.id} className="space-y-2 border-t border-mist pt-3"><p className="text-sm font-semibold">Reward {idr(l.amountIdr)} — <LedgerBadge s={l.approvalStatus} /></p>
                      <div className="flex flex-wrap gap-3">
                        <ReasonAction label="Setujui reward" onSubmit={(r) => run(reviewService.decideReward(l.id, "approve", r))} />
                        {l.approvalStatus !== "on-hold" && <ReasonAction label="Tahan reward" tone="neutral" onSubmit={(r) => run(reviewService.decideReward(l.id, "hold", r))} />}
                        <ReasonAction label="Tolak reward" tone="danger" onSubmit={(r) => run(reviewService.decideReward(l.id, "reject", r))} />
                      </div></div>))}
                </Card>
              )}

              <Card title="Riwayat keputusan" id="hist">
                {d.decisions.length === 0 ? <p className="text-muted">Belum ada keputusan.</p> : <ul className="space-y-2">{d.decisions.map((x) => <li key={x.id} className="text-sm"><span className="font-semibold">{x.action}</span> oleh {x.byName} · {when(x.at)} · {x.prevStatus} → {x.newStatus}<br /><span className="text-muted">Alasan: {x.reason}</span></li>)}</ul>}
                {role === "super_admin" && <Link className="text-sm font-semibold text-leaf hover:underline" href={`/ipit/dashboard/jejak-audit?entityType=activity_report&entityId=${id}`}>Lihat jejak audit laporan ini</Link>}
              </Card>
            </>
          );
        }}
      </Gate>
    </div>
  );
}
