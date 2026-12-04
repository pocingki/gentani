"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Gate, Pager, useReview, when } from "./shared";

export function AuditView() {
  const sp = useSearchParams(); const entityType = sp.get("entityType") ?? undefined; const entityId = sp.get("entityId") ?? undefined;
  const [page, setPage] = useState(1); const [verify, setVerify] = useState<string | null>(null);
  const { result, reload } = useReview(() => reviewService.audit({ entityType, entityId, page }), [entityType, entityId, page]);
  const check = async () => { const r = await reviewService.verifyAudit(); setVerify(r.kind === "ok" ? (r.data.intact ? `Rantai hash utuh (diperiksa ${when(r.data.checkedAt)}).` : `RANTAI RUSAK pada nomor urut ${r.data.firstBrokenSeq}.`) : "Pemeriksaan gagal."); };
  return (
    <div className="space-y-6">
      <PageHeader title="Jejak Audit" description="Setiap tindakan penting dicatat dengan pelaku, waktu, dan rincian. Catatan tidak dapat diubah atau dihapus; rantai hash mendeteksi perubahan di luar aplikasi." actions={<button type="button" onClick={check} className="min-h-11 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Verifikasi rantai hash</button>} />
      {verify && <p role="status" className="rounded-lg bg-moss px-4 py-3 text-sm font-semibold text-forest">{verify}</p>}
      {entityId && <p className="text-sm text-muted">Menyaring: {entityType} {entityId}</p>}
      <Gate result={result} subject="Jejak audit" onRetry={reload}>
        {(d) => (
          <div className="space-y-4">
            <ul className="space-y-2">{d.items.map((a) => (
              <li key={a.seq} className="rounded-xl border border-mist bg-white p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2"><Badge tone="neutral">#{a.seq}</Badge><span className="font-semibold">{a.action}</span><span className="text-muted">{a.entityType}{a.entityId ? ` ${a.entityId.slice(0, 8)}` : ""}</span></p>
                <p className="text-muted">{when(a.at)} · {a.actorName ?? "sistem"}{a.actorRole ? ` (${a.actorRole})` : ""}</p>
                <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-leaf">Rincian</summary><pre className="mt-1 overflow-x-auto rounded bg-paper p-2 text-xs">{JSON.stringify(a.detail, null, 2)}</pre></details>
              </li>))}</ul>
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </div>)}
      </Gate>
    </div>
  );
}
