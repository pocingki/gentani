"use client";

import { Badge } from "@/components/ui/Badge";
import { STATUS_HINT, STATUS_TONE, type PilotStatus } from "@/features/ipit/pilot/types";

export const PilotBadge = ({ s }: { s: PilotStatus }) => <Badge tone={STATUS_TONE[s] ?? "neutral"}><span title={STATUS_HINT[s]} data-testid="pilot-status">{s}</span></Badge>;

/** Simpan Blob sebagai unduhan (laporan/lampiran). */
export function saveBlob(blob: Blob, fileName: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const utc = (iso: string | null | undefined) => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "—");
