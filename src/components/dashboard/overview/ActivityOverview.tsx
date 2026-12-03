import Link from "next/link";
import type { ActivityPreview, VerificationStatus } from "@/features/ipit/dashboard/types";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { EmptyState, Section } from "./Section";

const V: Record<VerificationStatus, string> = {
  terverifikasi: "Terverifikasi",
  menunggu: "Menunggu verifikasi",
  "perlu-perbaikan": "Perlu perbaikan",
};

export function ActivityOverview({ items }: { items: ActivityPreview[] }) {
  return (
    <Section
      id="activity-title"
      title="Aktivitas terbaru"
      action={<Link href="/ipit/dashboard/laporan" className="text-sm font-semibold text-leaf hover:underline">Lihat semua</Link>}
    >
      {items.length === 0 ? (
        <EmptyState title="Belum ada laporan aktivitas">Laporan kegiatan pendampingan akan muncul di sini.</EmptyState>
      ) : (
        <ul className="divide-y divide-mist">
          {items.map((a) => (
            <li key={a.id} className="py-3 first:pt-0 last:pb-0">
              <p className="font-semibold">{a.title}</p>
              <p className="text-sm text-muted">{a.farmerName} · {a.category} · {formatShortDate(a.date)}</p>
              <p className="mt-1 text-xs font-bold text-forest">{V[a.verification]}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
