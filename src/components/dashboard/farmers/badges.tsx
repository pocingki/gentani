import { Badge } from "@/components/ui/Badge";
import { REGISTRATION_STATUS_LABEL, REGISTRATION_STATUS_TONE, SECTOR_LABEL } from "@/features/ipit/farmers/labels";
import type { BusinessSector, RegistrationStatus } from "@/features/ipit/farmers/types";

export const RegistrationBadge = ({ status }: { status: RegistrationStatus }) => (
  <Badge tone={REGISTRATION_STATUS_TONE[status]}>{REGISTRATION_STATUS_LABEL[status]}</Badge>
);

export function SectorChips({ sectors, main }: { sectors: BusinessSector[]; main: BusinessSector | null }) {
  if (sectors.length === 0) return <span className="text-muted">Belum diisi</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {sectors.map((s) => (
        <span key={s} className="rounded-full bg-moss px-2 py-0.5 text-xs font-semibold text-forest">
          {SECTOR_LABEL[s]}{main === s && sectors.length > 1 ? " (utama)" : ""}
        </span>
      ))}
    </span>
  );
}

export function CompletenessMeter({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2" role="img" aria-label={`Kelengkapan data ${value} persen`}>
      <div aria-hidden className="h-2 w-16 overflow-hidden rounded-full bg-mist">
        <div className="h-full bg-leaf" style={{ width: `${value}%` }} />
      </div>
      <span aria-hidden className="text-xs font-semibold tabular-nums">{value}%</span>
    </div>
  );
}

export const FarmerIdText = ({ id }: { id: string | null }) =>
  id ? <span className="font-mono text-[0.8rem]">{id}</span> : <span className="text-muted">Belum diterbitkan</span>;
