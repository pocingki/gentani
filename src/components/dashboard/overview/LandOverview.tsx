import { MapPinned } from "lucide-react";
import type { LandMapPreview } from "@/features/ipit/dashboard/types";
import { Section } from "./Section";

/** Placeholder peta. Tidak ada koordinat atau peta tiruan; pemetaan nyata belum dibangun. */
export function LandOverview({ land }: { land: LandMapPreview }) {
  return (
    <Section id="land-title" title="Pemetaan lahan">
      <div className="flex min-h-48 flex-col items-center justify-center rounded-lg border border-dashed border-leaf/40 bg-paper px-4 py-8 text-center">
        <MapPinned aria-hidden className="size-8 text-leaf" />
        <p className="mt-3 font-semibold">{land.configured ? "Peta lahan" : "Peta belum tersedia"}</p>
        <p className="mt-1 max-w-sm text-sm text-muted">
          {land.mappedPlots} bidang lahan terpetakan. Pemetaan lahan belum dibangun di tahap ini.
        </p>
      </div>
    </Section>
  );
}
