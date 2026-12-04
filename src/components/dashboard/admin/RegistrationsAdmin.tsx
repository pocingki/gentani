"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { Gate, Pager, useReview } from "../review/shared";
import { when } from "../governance/shared";
import { useSession } from "../shell/SessionContext";
import { adminService } from "@/services/ipit/admin/admin.service";
import { OUTCOME_LABEL, type CheckOutcome } from "@/features/ipit/registration-checks";

const CHECK_TONE: Record<CheckOutcome, Tone> = { pass: "success", revise: "action", reject: "danger", manual: "pending" };
export const CheckBadge = ({ o }: { o?: CheckOutcome | "running" | null }) =>
  !o ? null : o === "running" ? <Badge tone="neutral">Pemeriksaan otomatis berjalan</Badge> : <Badge tone={CHECK_TONE[o]}>{OUTCOME_LABEL[o]}</Badge>;

export const REG_STATUS: Record<string, [string, Tone]> = {
  "menunggu-verifikasi": ["Menunggu verifikasi", "pending"],
  "perlu-perbaikan": ["Perlu perbaikan", "action"],
  disetujui: ["Disetujui", "success"],
  ditolak: ["Ditolak", "danger"],
};
export const RegStatusBadge = ({ s }: { s: string }) => <Badge tone={REG_STATUS[s]?.[1] ?? "neutral"}>{REG_STATUS[s]?.[0] ?? s}</Badge>;

/** Pendaftaran pemuda (GET /ipit/registrations). Super Admin: semua provinsi; Admin Provinsi: provinsinya. NIK hanya tersamar. */
export function RegistrationsAdmin() {
  const { user } = useSession();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("menunggu-verifikasi");
  const [term, setTerm] = useState(""); const [query, setQuery] = useState("");
  const { result, reload } = useReview(() => adminService.registrations(page, { status, q: query }), [page, status, query]);
  const scope = user.ipitRole === "super_admin" ? "semua provinsi" : `Provinsi ${user.province ?? "—"}`;
  return (
    <div className="space-y-6">
      <PageHeader title="Pendaftaran Pemuda" description={`Verifikasi pendaftaran yang dikirim lewat portal IPIT (${scope}). Pemeriksaan otomatis (NIK & foto KTP) menyaring data bermasalah lebih dulu; pendaftaran yang disetujui otomatis menjadi akun pendamping.`} />
      <form
        role="search"
        onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(term); }}
        className="flex flex-col gap-3 rounded-xl border border-mist bg-white p-4 sm:flex-row sm:items-end"
      >
        <div className="sm:w-60">
          <label htmlFor="reg-status" className="mb-1 block text-sm font-semibold">Status</label>
          <select id="reg-status" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }} className={inputClass}>
            <option value="">Semua status</option>
            {Object.entries(REG_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="flex-1">
          <label htmlFor="reg-q" className="mb-1 block text-sm font-semibold">Cari nama atau nomor pendaftaran</label>
          <input id="reg-q" value={term} onChange={(e) => setTerm(e.target.value)} className={inputClass} placeholder="Nama / REG-…" />
        </div>
        <button type="submit" className="min-h-11 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest">Cari</button>
      </form>
      <Gate result={result} subject="Pendaftaran" onRetry={reload}>
        {(d) => d.items.length === 0 ? (
          <p className="rounded-xl border border-mist bg-white p-6 text-muted">{status || query ? "Tidak ada pendaftaran yang cocok dengan filter ini." : "Belum ada pendaftaran masuk."}</p>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-3">{d.items.map((r) => (
              <li key={r.id}>
                <Link href={`/ipit/dashboard/pendaftaran/${encodeURIComponent(r.id)}`} className="block rounded-xl border border-mist bg-white p-4 text-sm hover:border-leaf focus-visible:border-leaf">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{r.fullName}</span>
                    <span className="text-muted">· {r.registrationNumber}</span>
                    <RegStatusBadge s={r.status} />
                    {(r.revisionCount ?? 0) > 0 && <Badge tone="neutral">Perbaikan ke-{r.revisionCount}</Badge>}
                    {r.status === "menunggu-verifikasi" && <CheckBadge o={r.checkOutcome} />}
                  </span>
                  <span className="mt-1 block text-muted">NIK {r.nikMasked} · {r.regencyName}, {r.provinceName} · dikirim {when(r.submittedAt)}{r.updatedAt ? ` · diperbarui ${when(r.updatedAt)}` : ""}</span>
                </Link>
              </li>
            ))}</ul>
            {d.total > d.pageSize && <Pager page={page} pageSize={d.pageSize} total={d.total} onPage={setPage} />}
          </div>
        )}
      </Gate>
    </div>
  );
}
