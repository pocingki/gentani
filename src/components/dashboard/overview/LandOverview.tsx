import Link from "next/link";
import { MapPinned } from "lucide-react";
import type { LandMapPreview } from "@/features/ipit/dashboard/types";
import { Section } from "./Section";

/** Ringkasan pemetaan dari server (jumlah lahan berpoligon dalam cakupan sesi). Peta per lahan ada di modul Pemetaan Lahan. */
export function LandOverview({ land }: { land: LandMapPreview }) {
  return (
    <Section id="land-title" title="Pemetaan lahan" action={<Link href="/ipit/dashboard/lahan" className="text-sm font-semibold text-leaf hover:underline">Buka Pemetaan Lahan</Link>}>
      <div className="flex flex-col items-center justify-center rounded-lg border border-mist bg-paper px-4 py-8 text-center">
        <MapPinned aria-hidden className="size-8 text-leaf" />
        <p className="mt-3 font-display text-2xl font-extrabold text-forest" data-testid="mapped-plots">{land.mappedPlots}</p>
        <p className="mt-1 max-w-sm text-sm text-muted">
          {land.mappedPlots === 0 ? "Belum ada lahan dengan poligon hasil pengukuran GPS." : "bidang lahan memiliki poligon hasil pengukuran GPS. Peta tiap lahan dapat dibuka dari detail lahan."}
        </p>
      </div>
    </Section>
  );
}
