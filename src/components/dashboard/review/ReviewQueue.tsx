"use client";

import Link from "next/link";
import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { inputClass } from "@/components/ui/form";
import { Gate, Pager, ReviewBadge, RiskBadge, useReview, when } from "./shared";

export function ReviewQueue() {
  const [status, setStatus] = useState(""); const [risk, setRisk] = useState(""); const [page, setPage] = useState(1);
  const { result, reload } = useReview(() => reviewService.queue({ status, risk, page }), [status, risk, page]);
  return (
    <div className="space-y-6">
      <PageHeader title="Antrean Tinjauan" description="Laporan terkirim yang menunggu keputusan manusia. Urutan: risiko tertinggi dahulu. Skor dan bendera hanya membantu — keputusan ada pada reviewer." />
      <div className="grid gap-3 sm:grid-cols-2 md:max-w-xl">
        <div><label htmlFor="q-st" className="mb-1 block text-sm font-semibold">Status tinjauan</label><select id="q-st" className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Menunggu & dieskalasi</option><option value="escalated">Hanya dieskalasi</option><option value="all">Semua (termasuk selesai)</option></select></div>
        <div><label htmlFor="q-rk" className="mb-1 block text-sm font-semibold">Tingkat risiko</label><select id="q-rk" className={inputClass} value={risk} onChange={(e) => { setRisk(e.target.value); setPage(1); }}><option value="">Semua</option><option value="high">Tinggi</option><option value="medium">Sedang</option><option value="low">Rendah</option></select></div>
      </div>
      <Gate result={result} subject="Antrean tinjauan" onRetry={reload}>
        {(d) => (
          <div className="space-y-4">
            {d.items.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">Tidak ada laporan pada filter ini.</p> : (
              <ul className="space-y-3">
                {d.items.map((r) => (
                  <li key={r.id} className="rounded-xl border border-mist bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/ipit/dashboard/tinjauan/${r.id}`} className="font-display text-lg font-bold text-forest hover:underline">{r.title}</Link>
                        <p className="text-sm text-muted">{r.reportNumber ?? "Tanpa nomor"} · {r.activityType} · {r.date}</p>
                        <p className="text-sm">Petani: {r.farmerName} · Pendamping: {r.companionName} · {r.provinceName}</p>
                        <p className="text-xs text-muted">Dikirim {when(r.submittedAt)}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5"><ReviewBadge s={r.reviewStatus} /><RiskBadge level={r.riskLevel} />
                        <p className="text-xs text-muted">Skor bukti {r.evidenceScore ?? "—"} · skor risiko {r.riskScore ?? "—"} · {r.flagCount} bendera</p></div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </div>
        )}
      </Gate>
    </div>
  );
}
