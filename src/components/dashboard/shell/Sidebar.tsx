"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { cn } from "@/lib/cn";
import { adminNav, dashboardNav, fieldTestNav, governanceNav, isActive, navVisible, operationsNav } from "@/content/dashboard-nav";
import { useSession } from "./SessionContext";

export type RailState = "auto" | "collapsed" | "expanded";

/** Kelas responsif untuk lebar sidebar (md+) dan label. Di mobile sidebar berupa drawer lebar penuh-label. */
export const railWidth: Record<RailState, string> = {
  auto: "md:w-[4.5rem] lg:w-64",
  collapsed: "md:w-[4.5rem]",
  expanded: "md:w-64",
};
export const railLabel: Record<RailState, string> = {
  auto: "md:hidden lg:inline",
  collapsed: "md:hidden",
  expanded: "md:inline",
};
export const contentOffset: Record<RailState, string> = {
  auto: "md:pl-[4.5rem] lg:pl-64",
  collapsed: "md:pl-[4.5rem]",
  expanded: "md:pl-64",
};

export function Sidebar({
  rail,
  mobileOpen,
  onCloseMobile,
  id,
}: {
  rail: RailState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  id: string;
}) {
  const pathname = usePathname() ?? "";
  const label = railLabel[rail];
  const user = useSession().user;
  // Menu tinjauan/operasi/tata kelola hanya muncul bila backend memberi peran IPIT (atau penunjukan approver) yang berhak.
  const groups = [...dashboardNav.slice(0, -1), ...operationsNav, ...governanceNav, ...fieldTestNav, ...adminNav, ...dashboardNav.slice(-1)]
    .map((g) => ({ ...g, items: g.items.filter((i) => navVisible(i, user)) }))
    .filter((g) => g.items.length > 0);

  return (
    <aside
      id={id}
      aria-label="Menu dashboard"
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-mist bg-paper transition-transform duration-200 motion-reduce:transition-none",
        "md:z-30 md:max-w-none md:translate-x-0 md:transition-[width]",
        railWidth[rail],
        mobileOpen ? "translate-x-0" : "-translate-x-full",
      )}
    >
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-mist px-4">
        <Link href="/ipit/dashboard" aria-label="GENTANI — dashboard IPIT" className="text-forest">
          <Logo wordmarkClassName={label} />
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu"
          className="inline-flex size-10 items-center justify-center rounded-lg text-ink hover:bg-mist md:hidden"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>

      <nav aria-label="Navigasi dashboard" className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4">
        {groups.map((group, gi) => (
          <div key={group.id} role="group" aria-labelledby={`nav-${group.id}`} className={cn(gi > 0 && "mt-5")}>
            <p
              id={`nav-${group.id}`}
              className={cn("px-3 pb-1.5 text-xs font-bold tracking-wide text-muted", label)}
            >
              {group.label}
            </p>
            {gi > 0 && <hr aria-hidden className={cn("mx-2 mb-2 hidden border-mist", rail !== "expanded" && "md:block", rail === "auto" && "lg:hidden")} />}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      title={item.label}
                      onClick={onCloseMobile}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[0.92rem] font-semibold transition-colors",
                        active
                          ? "bg-leaf text-white"
                          : "text-ink/80 hover:bg-mist hover:text-forest",
                      )}
                    >
                      <Icon aria-hidden className="size-5 shrink-0" />
                      <span className={label}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
