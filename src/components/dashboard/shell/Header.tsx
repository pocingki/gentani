"use client";

import Link from "next/link";
import { Bell, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Breadcrumb } from "./Breadcrumb";
import { UserMenu } from "./UserMenu";
import { useSession } from "./SessionContext";

export function Header({
  sidebarId,
  mobileOpen,
  onOpenMobile,
  railExpanded,
  onToggleRail,
}: {
  sidebarId: string;
  mobileOpen: boolean;
  onOpenMobile: () => void;
  railExpanded: boolean;
  onToggleRail: () => void;
}) {
  const { unreadCount, isDemo } = useSession();
  const unreadLabel =
    unreadCount && unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : "Notifikasi";

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-mist bg-paper/95 px-3 backdrop-blur sm:px-5">
      <button
        type="button"
        onClick={onOpenMobile}
        aria-label="Buka menu"
        aria-expanded={mobileOpen}
        aria-controls={sidebarId}
        className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-mist md:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </button>
      <button
        type="button"
        onClick={onToggleRail}
        aria-label={railExpanded ? "Ciutkan sidebar" : "Lebarkan sidebar"}
        aria-expanded={railExpanded}
        aria-controls={sidebarId}
        className="hidden size-11 items-center justify-center rounded-lg hover:bg-mist md:inline-flex"
      >
        {railExpanded ? <PanelLeftClose aria-hidden className="size-5" /> : <PanelLeftOpen aria-hidden className="size-5" />}
      </button>

      <div className="min-w-0 flex-1"><Breadcrumb /></div>

      {isDemo && (
        <span className="hidden shrink-0 rounded-full border border-[#d9c978] bg-[#f6f0d3] px-3 py-1 text-xs font-bold text-[#5c4d0e] sm:inline-block">
          Mode demo
        </span>
      )}

      <Link
        href="/ipit/dashboard/notifikasi"
        aria-label={unreadLabel}
        className="relative inline-flex size-11 items-center justify-center rounded-full hover:bg-mist"
      >
        <Bell aria-hidden className="size-5" />
        {unreadCount !== null && unreadCount > 0 && (
          <span aria-hidden className="absolute right-1 top-1 flex min-w-[1.1rem] items-center justify-center rounded-full bg-forest px-1 text-[0.65rem] font-bold leading-[1.1rem] text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Link>
      <UserMenu />
    </header>
  );
}
