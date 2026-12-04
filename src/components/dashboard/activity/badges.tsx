import { Badge, type Tone } from "@/components/ui/Badge";
import { STATUS_LABEL } from "@/features/ipit/activity/labels";
import type { DraftSyncState } from "@/features/ipit/activity/offline/types";
import type { ReportStatus } from "@/features/ipit/activity/types";

const TONE: Record<ReportStatus, Tone> = { draft: "neutral", submitted: "success", "needs-correction": "action", corrected: "pending", archived: "neutral" };
export const ReportStatusBadge = ({ status }: { status: ReportStatus }) => <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;

const SYNC: Record<DraftSyncState, [string, Tone]> = {
  local: ["Hanya di perangkat ini", "neutral"], pending: ["Menunggu dikirim", "pending"], syncing: ["Mengirim…", "pending"],
  error: ["Gagal dikirim", "danger"], conflict: ["Konflik versi", "action"], synced: ["Terkirim", "success"],
};
export const SyncBadge = ({ state }: { state: DraftSyncState }) => <Badge tone={SYNC[state][1]}>{SYNC[state][0]}</Badge>;
