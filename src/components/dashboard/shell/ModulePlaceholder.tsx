import { Hammer } from "lucide-react";
import { PageHeader } from "./PageHeader";
import { allNavItems } from "@/content/dashboard-nav";

/** Placeholder jujur untuk modul yang belum dibangun. Tidak ada tombol/formulir palsu. */
export function ModulePlaceholder({ href }: { href: string }) {
  const item = allNavItems.find((i) => i.href === href);
  const Icon = item?.icon ?? Hammer;
  return (
    <div className="space-y-6">
      <PageHeader title={item?.label ?? "Modul"} description={item?.purpose} />
      <section aria-labelledby="mdl-dev" className="rounded-xl border border-dashed border-leaf/40 bg-white p-6 sm:p-10">
        <Icon aria-hidden className="size-8 text-leaf" />
        <h2 id="mdl-dev" className="mt-4 font-display text-xl font-bold text-forest">Modul dalam pengembangan</h2>
        <p className="mt-2 max-w-prose text-[0.95rem] text-muted">
          Halaman ini belum berfungsi. Belum ada data atau aksi yang bisa dipakai di sini, dan belum ada jadwal rilis yang ditetapkan.
        </p>
      </section>
    </div>
  );
}
