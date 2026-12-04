import Link from "next/link";
import type { NotificationPreview } from "@/features/ipit/dashboard/types";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { EmptyState, Section } from "./Section";

export function NotificationList({ items }: { items: NotificationPreview[] }) {
  return (
    <Section
      id="notif-title"
      title="Notifikasi"
      action={<Link href="/ipit/dashboard/notifikasi" className="text-sm font-semibold text-leaf hover:underline">Lihat semua</Link>}
    >
      {items.length === 0 ? (
        <EmptyState title="Tidak ada notifikasi">Pemberitahuan baru akan muncul di sini.</EmptyState>
      ) : (
        <ul className="divide-y divide-mist">
          {items.map((n) => (
            <li key={n.id} className="py-3 first:pt-0 last:pb-0">
              <p className="flex items-center gap-2 font-semibold">
                {!n.read && <span aria-hidden className="size-2 shrink-0 rounded-full bg-leaf" />}
                {n.link ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}
                <span className="sr-only">{n.read ? " (sudah dibaca)" : " (belum dibaca)"}</span>
              </p>
              <p className="text-sm text-muted">{n.description}</p>
              <p className="mt-0.5 text-xs text-muted">{formatShortDate(n.date)}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
