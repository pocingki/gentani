import { CircleCheck, CircleX, Clock3, FilePen, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { STATUS_META, type StatusTone } from "@/features/ipit/status";
import type { ApplicationStatus } from "@/features/ipit/types";

const toneStyle: Record<StatusTone, string> = {
  neutral: "bg-mist text-ink",
  pending: "bg-[#f1ecd6] text-[#5c4d0e]",
  action: "bg-[#fbe5d3] text-[#7a3a0b]",
  success: "bg-moss text-forest",
  danger: "bg-[#f6dcd7] text-[#8a2a1c]",
};

const toneIcon = {
  neutral: FilePen,
  pending: Clock3,
  action: TriangleAlert,
  success: CircleCheck,
  danger: CircleX,
};

/** Status selalu diberi ikon dan teks, tidak hanya warna. */
export function StatusBadge({ status, className }: { status: ApplicationStatus; className?: string }) {
  const meta = STATUS_META[status];
  const Icon = toneIcon[meta.tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold",
        toneStyle[meta.tone],
        className,
      )}
    >
      <Icon aria-hidden className="size-4" />
      {meta.label}
    </span>
  );
}
