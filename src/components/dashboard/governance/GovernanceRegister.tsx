"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "../shell/PageHeader";
import { Gate, Notice, Stat, useReview } from "../review/shared";
import { Badge } from "@/components/ui/Badge";
import { governanceService } from "@/services/ipit/governance/governance.service";
import { displayStatus, quorum, summarize } from "@/features/ipit/governance/types";
import type { GovernanceMe, MfaStatus, Register } from "@/features/ipit/governance/types";
import { StatusBadge } from "./shared";

type Data = { me: GovernanceMe; reg: Register; mfa: MfaStatus | null };
async function load() {
  const me = await governanceService.me(); if (me.kind !== "ok") return me;
  if (!me.data.canRead) return { kind: "forbidden" as const, message: "Register keputusan pemilik hanya untuk Super Admin dan approver yang ditunjuk." };
  const [reg, mfa] = await Promise.all([governanceService.register(), governanceService.mfaStatus()]);
  if (reg.kind !== "ok") return reg;
  return { kind: "ok" as const, data: { me: me.data, reg: reg.data, mfa: mfa.kind === "ok" ? mfa.data : null } satisfies Data };
}

export function GovernanceRegister() {
  const { result, reload } = useReview(load, []);
  return (
    <div className="space-y-6">
      <PageHeader title="Keputusan Pemilik Program" description="DEC-01 sampai DEC-18. Status di halaman ini adalah status EFEKTIF dari server, yang diverifikasi ulang setiap kali dibaca. Keputusan yang belum disetujui approver yang ditunjuk sampai kuorum TIDAK berlaku." />
      <Gate result={result} subject="Register keputusan" onRetry={reload}>
        {({ me, reg, mfa }) => {
          const s = summarize(reg.items);
          return (
            <div className="space-y-6">
              {me.isApprover && mfa && !mfa.enrolled && me.mfaRequired && (
                <Notice>Anda ditunjuk sebagai approver, tetapi MFA belum aktif. Persetujuan, penolakan, dan pencabutan memerlukan kode MFA. <Link className="font-semibold underline" href="/ipit/dashboard/keamanan">Aktifkan MFA</Link>.</Notice>
              )}
              {mfa?.holdUntil && <Notice>MFA akun Anda baru dipulihkan/direset. Tindakan persetujuan ditahan sampai {new Date(mfa.holdUntil).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB.</Notice>}
              {!me.isApprover && <Notice>Anda {me.canPropose ? "dapat mengajukan proposal, tetapi " : ""}tidak ditunjuk sebagai approver. Peran Super Admin tidak otomatis berwenang menyetujui keputusan pemilik program.</Notice>}
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Keputusan berlaku" value={`${s.approved} / ${s.total}`} hint="Disetujui kuorum & terverifikasi server" />
                <Stat label="Wajib Gate B belum berlaku" value={s.gateBOpen.length} hint={s.gateBOpen.length ? "Gate B tidak dapat direkomendasikan" : "Semua keputusan wajib berlaku"} />
                <Stat label="Kuorum persetujuan" value={reg.requiredApprovals} hint={`approver berbeda per proposal${me.mfaRequired ? " · MFA wajib" : ""}`} />
              </div>
              <ul className="space-y-2" aria-label="Daftar keputusan">
                {reg.items.map((i) => {
                  const st = displayStatus(i); const q = i.openProposal ? quorum(i.openProposal) : null;
                  return (
                    <li key={i.id}>
                      <Link href={`/ipit/dashboard/keputusan/${encodeURIComponent(i.id)}`} className="flex items-center gap-3 rounded-xl border border-mist bg-white p-4 hover:border-leaf focus-visible:outline-2 focus-visible:outline-leaf">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-bold text-forest">{i.id}</span>{i.gateB && <Badge tone="neutral">Wajib Gate B</Badge>}<StatusBadge s={st} /></p>
                          <p className="mt-1 font-semibold">{i.title}</p>
                          {q && <p className={q.met ? "text-sm text-forest" : "text-sm font-semibold text-[#7a3a0b]"}>Proposal v{i.openProposal!.version}: {q.label}{q.met ? "" : ` — belum memenuhi kuorum, belum berlaku`}</p>}
                          {i.effectiveStatus === "invalid" && <p className="text-sm font-semibold text-[#8a2a1c]">Catatan approved gagal verifikasi integritas; nilainya tidak dipakai sistem.</p>}
                        </div>
                        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        }}
      </Gate>
    </div>
  );
}
