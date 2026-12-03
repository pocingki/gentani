import { Badge, type Tone } from "@/components/ui/Badge";
import { USAGE_LABEL, STATUS_LABEL, VERIFICATION_LABEL } from "@/features/ipit/land/labels";
import type { LandStatus, LandUsage, LandVerification } from "@/features/ipit/land/types";

const STATUS_TONE: Record<LandStatus, Tone> = {
  "belum-diukur": "neutral", berlangsung: "pending", draft: "pending", "menunggu-verifikasi": "pending",
  "perlu-perbaikan": "action", terverifikasi: "success", ditolak: "danger", "tidak-aktif": "neutral",
};
const VERIFY_TONE: Record<LandVerification, Tone> = { "belum-diajukan": "neutral", menunggu: "pending", terverifikasi: "success", "perlu-perbaikan": "action", ditolak: "danger" };

export const LandStatusBadge = ({ status }: { status: LandStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
export const VerificationBadge = ({ status }: { status: LandVerification }) => <Badge tone={VERIFY_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>;

export function UsageChips({ usages, main }: { usages: LandUsage[]; main: LandUsage | null }) {
  if (usages.length === 0) return <span className="text-muted">Belum diisi</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {usages.map((u) => (
        <span key={u} className="rounded-full bg-moss px-2 py-0.5 text-xs font-semibold text-forest">{USAGE_LABEL[u]}{main === u && usages.length > 1 ? " (utama)" : ""}</span>
      ))}
    </span>
  );
}
export const LandIdText = ({ id }: { id: string | null }) =>
  id ? <span className="font-mono text-[0.8rem]">{id}</span> : <span className="text-muted">Belum diterbitkan</span>;
