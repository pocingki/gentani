import Link from "next/link";
import { ClipboardPlus, MapPinned, UserPlus } from "lucide-react";
import { Section } from "./Section";

const ACTIONS = [
  { label: "Tambah Petani", href: "/ipit/dashboard/petani/tambah", icon: UserPlus },
  { label: "Buat Laporan", href: "/ipit/dashboard/laporan/tambah", icon: ClipboardPlus },
  { label: "Lihat Pemetaan", href: "/ipit/dashboard/lahan", icon: MapPinned },
];

export function QuickActions() {
  return (
    <Section id="quick-title" title="Aksi cepat">
      <ul className="grid grid-cols-2 gap-3">
        {ACTIONS.map(({ label, href, icon: Icon }) => (
          <li key={label}>
            <Link href={href} className="flex min-h-20 flex-col items-start justify-between gap-2 rounded-lg border border-mist p-3 text-sm font-semibold hover:border-leaf hover:bg-moss/40">
              <Icon aria-hidden className="size-5 text-leaf" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
