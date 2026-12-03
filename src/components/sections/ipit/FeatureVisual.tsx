import { MapPinned } from "lucide-react";
import { cn } from "@/lib/cn";
import type { FeatureVisualKind } from "@/content/ipit";

/** Ilustrasi mini yang menggambarkan bentuk fungsi tiap fitur. Dekoratif. */
export function FeatureVisual({ kind }: { kind: FeatureVisualKind }) {
  return (
    <div
      aria-hidden
      className="relative h-24 overflow-hidden rounded-xl border border-mist bg-paper p-3"
    >
      {kind === "rows" && (
        <div className="space-y-2">
          {[70, 90, 55].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="size-4 rounded-full bg-sprout/70" />
              <span className="h-2 rounded-full bg-mist" style={{ width: `${w}%` }} />
              <span className="ml-auto h-2 w-8 rounded-full bg-moss" />
            </div>
          ))}
        </div>
      )}
      {kind === "map" && (
        <>
          <div className="pattern-rows-dark absolute inset-0 bg-moss" />
          {[
            ["18%", "30%"],
            ["52%", "55%"],
            ["74%", "22%"],
          ].map(([l, t]) => (
            <MapPinned key={l} style={{ left: l, top: t }} className="absolute size-5 text-leaf" />
          ))}
        </>
      )}
      {kind === "bars" && (
        <div className="flex h-full items-end gap-1.5">
          {[35, 50, 42, 66, 58, 80, 92].map((h, i) => (
            <span
              key={i}
              style={{ height: `${h}%` }}
              className={cn("flex-1 rounded-t", i === 6 ? "bg-leaf" : "bg-sprout/60")}
            />
          ))}
        </div>
      )}
      {kind === "list" && (
        <div className="space-y-2">
          {[80, 62, 72].map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="size-3.5 rounded border-2 border-leaf" />
              <span className="h-2 rounded-full bg-mist" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      )}
      {kind === "tiles" && (
        <div className="grid h-full grid-cols-4 gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <span key={i} className={cn("rounded-md", i % 3 === 0 ? "bg-sprout/70" : "bg-moss")} />
          ))}
        </div>
      )}
    </div>
  );
}
