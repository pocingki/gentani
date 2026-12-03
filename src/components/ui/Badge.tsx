import { CircleCheck, CircleX, Clock3, FilePen, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

export type Tone = "neutral" | "pending" | "action" | "success" | "danger";
const style: Record<Tone, string> = {
  neutral: "bg-mist text-ink",
  pending: "bg-[#f1ecd6] text-[#5c4d0e]",
  action: "bg-[#fbe5d3] text-[#7a3a0b]",
  success: "bg-moss text-forest",
  danger: "bg-[#f6dcd7] text-[#8a2a1c]",
};
const icon = { neutral: FilePen, pending: Clock3, action: TriangleAlert, success: CircleCheck, danger: CircleX };

/** Status selalu berikon + teks (tidak hanya warna). */
export function Badge({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  const Icon = icon[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", style[tone], className)}>
      <Icon aria-hidden className="size-3.5" />
      {children}
    </span>
  );
}
