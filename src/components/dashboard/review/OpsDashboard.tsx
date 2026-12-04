"use client";

import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, idr, Notice, Stat, useReview, when } from "./shared";

export function OpsDashboard() {
  const { result, reload } = useReview(() => reviewService.dashboard(), []);
  return (
    <div className="space-y-6">
      <PageHeader title="Dasbor Operasi" description="Angka dihitung langsung dari basis data sesuai cakupan peran Anda." />
      <Gate result={result} subject="Dasbor operasi" onRetry={reload}>
        {(d) => (
          <>
            {d.containsDemoData && <Notice>Peringatan integritas: basis data ini berisi akun/data uji non-produksi (domain @demo.ipit.local, hanya dari seed pengujian). Angka di bawah mencampur data uji dengan data lapangan.</Notice>}
            <p className="text-xs text-muted">Sumber: {d.source} · dibuat {when(d.generatedAt)}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Petani" value={d.farmers} /><Stat label="Pendamping aktif" value={d.companions} />
              <Stat label="Laporan masuk" value={d.reports.incoming} /><Stat label="Draf" value={d.reports.draft} />
              <Stat label="Menunggu tinjauan" value={d.reports.awaitingReview} hint={`${d.reports.escalated} dieskalasi`} />
              <Stat label="Disahkan" value={d.reports.validated} /><Stat label="Perlu koreksi" value={d.reports.needsCorrection} /><Stat label="Ditolak" value={d.reports.rejected} />
              <Stat label="Perlu verifikasi" value={d.reports.suspicious} hint={d.definitions.suspicious} /><Stat label="Foto perlu ditinjau" value={d.photosNeedingReview} hint={d.definitions.photosNeedingReview} />
            </div>
            <Card title="Reward (catatan, bukan pembayaran)">
              <div className="grid gap-3 sm:grid-cols-3"><Stat label="Disahkan" value={idr(d.rewards.approved.amountIdr)} hint={`${d.rewards.approved.count} entri`} /><Stat label="Menunggu" value={idr(d.rewards.pending.amountIdr)} hint={`${d.rewards.pending.count} entri`} /><Stat label="Ditahan" value={idr(d.rewards.onHold.amountIdr)} hint={`${d.rewards.onHold.count} entri`} /></div>
            </Card>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Per tipe aktivitas">{d.byType.length === 0 ? <p className="text-muted">Belum ada data.</p> : <ul>{d.byType.map((t) => <li key={t.type} className="flex justify-between"><span>{t.label}</span><span className="font-semibold">{t.count}</span></li>)}</ul>}</Card>
              <Card title="Per provinsi">{d.byRegion.length === 0 ? <p className="text-muted">Tidak tersedia untuk peran ini atau belum ada data.</p> : <ul>{d.byRegion.map((t) => <li key={t.province} className="flex justify-between"><span>{t.province}</span><span className="font-semibold">{t.count}</span></li>)}</ul>}</Card>
            </div>
            {d.byCompanion.length > 0 && <Card title="Per pendamping (10 teratas)"><ul>{d.byCompanion.map((c) => <li key={c.companionId} className="flex justify-between"><span>{c.name}</span><span>{c.reports} laporan · {c.approved} disahkan</span></li>)}</ul></Card>}
            {d.ai && (
              <Card title="Layanan AI">
                <p>{d.ai.configured ? "AI terkonfigurasi." : "AI tidak terkonfigurasi — laporan ditinjau manual."} Tugas: {Object.entries(d.ai.jobsByStatus).map(([k, v]) => `${k} ${v}`).join(" · ")}. Fallback manual: {d.ai.manualFallback}.</p>
                <p className="text-muted">Hasil {d.ai.results} · token {d.ai.tokensIn}/{d.ai.tokensOut} · biaya {d.ai.costUsd == null ? "tidak diketahui" : `US$ ${d.ai.costUsd.toFixed(4)}`}{d.ai.costNote ? ` — ${d.ai.costNote}` : ""}</p>
              </Card>
            )}
          </>)}
      </Gate>
    </div>
  );
}
