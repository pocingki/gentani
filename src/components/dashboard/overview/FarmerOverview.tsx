import Link from "next/link";
import type { CompanionStatus, FarmerPreview } from "@/features/ipit/dashboard/types";
import { EmptyState, Section } from "./Section";

const STATUS: Record<CompanionStatus, string> = { aktif: "Aktif", menunggu: "Menunggu", nonaktif: "Nonaktif" };

export function FarmerOverview({ farmers }: { farmers: FarmerPreview[] }) {
  return (
    <Section
      id="farmers-title"
      title="Petani dampingan"
      action={<Link href="/ipit/dashboard/petani" className="text-sm font-semibold text-leaf hover:underline">Lihat semua</Link>}
    >
      {farmers.length === 0 ? (
        <EmptyState title="Belum ada petani dampingan">Petani yang Anda dampingi akan muncul di sini.</EmptyState>
      ) : (
        <ul className="divide-y divide-mist">
          {farmers.map((f) => (
            <li key={f.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate font-semibold">{f.name}</p>
                <p className="text-sm text-muted">{f.farmerCode} · {f.mainCommodity} · {f.location}</p>
                <p className="text-sm text-muted">Aktivitas terakhir: {f.latestActivity ?? "belum ada"}</p>
              </div>
              <span className="shrink-0 rounded-full bg-moss px-2.5 py-0.5 text-xs font-bold text-forest">{STATUS[f.companionStatus]}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
