import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

export const STEP_LABELS = [
  "Identitas",
  "Domisili",
  "Pendidikan dan aktivitas",
  "Dokumen",
  "Persetujuan",
];

export function Stepper({ current, labels = STEP_LABELS }: { current: number; labels?: string[] }) {
  const total = labels.length;
  const pct = Math.round(((current + 1) / total) * 100);
  return (
    <div>
      <p className="mb-3 text-sm font-semibold text-muted sm:hidden">
        Langkah {current + 1} dari {total}: <span className="text-ink">{labels[current]}</span>
      </p>

      <div
        role="progressbar"
        aria-label="Kemajuan pengisian"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`Langkah ${current + 1} dari ${total}`}
        className="h-1.5 overflow-hidden rounded-full bg-mist"
      >
        <div
          className="h-full rounded-full bg-leaf transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className="mt-5 hidden grid-cols-5 gap-2 sm:grid">
        {labels.map((label, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={label} aria-current={active ? "step" : undefined} className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  done && "bg-leaf text-white",
                  active && "border-2 border-leaf bg-white text-leaf",
                  !done && !active && "border border-[#7d8d82] bg-white text-muted",
                )}
              >
                {done ? <Check aria-hidden className="size-4" strokeWidth={3} /> : i + 1}
                <span className="sr-only">{done ? " (selesai)" : active ? " (langkah saat ini)" : ""}</span>
              </span>
              <span
                className={cn(
                  "text-sm leading-snug",
                  active ? "font-bold text-ink" : done ? "font-medium text-ink/80" : "text-muted",
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
