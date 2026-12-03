import { ClipboardList, Map, Sprout, Users, Wallet } from "lucide-react";
import type { DashboardSummary } from "@/features/ipit/dashboard/types";
import { formatHectare, formatIdr, formatNumber } from "@/features/ipit/dashboard/format";

export function SummaryCards({ s, demo }: { s: DashboardSummary; demo: boolean }) {
  const items = [
    { label: "Petani Aktif", value: formatNumber(s.activeFarmers), note: undefined, icon: Users },
    { label: "Unit Usaha", value: formatNumber(s.businessUnits), note: undefined, icon: Sprout },
    { label: "Total Lahan", value: formatNumber(s.landPlots), note: `Luas: ${formatHectare(s.landAreaHa)}`, icon: Map },
    { label: "Laporan Aktivitas", value: formatNumber(s.activityReports), note: undefined, icon: ClipboardList },
    {
      label: "Insentif",
      value: formatIdr(s.incentive.amountIdr),
      note: `${formatNumber(s.incentive.pendingCount)} menunggu proses`,
      icon: Wallet,
    },
  ];
  return (
    <section aria-label="Ringkasan angka utama">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {items.map(({ label, value, note, icon: Icon }) => (
          <li key={label} className="rounded-xl border border-mist bg-white p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-muted">
              <Icon aria-hidden className="size-4 text-leaf" />
              {label}
            </div>
            <p className="mt-2 font-display text-2xl font-extrabold text-forest">{value}</p>
            {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
          </li>
        ))}
      </ul>
      {demo && <p className="mt-2 text-xs text-muted">Angka di atas adalah contoh demo, bukan data nyata.</p>}
    </section>
  );
}
