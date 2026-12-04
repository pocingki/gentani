"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, LogOut, UserCog } from "lucide-react";
import { initials } from "@/features/ipit/dashboard/format";
import { links } from "@/lib/site";
import { useSession } from "./SessionContext";

/** Menu pengguna dengan pola disclosure: tombol + panel berisi tautan/tombol, Escape menutup. */
const ROLE_LABEL: Record<string, string> = { super_admin: "Super Admin", provincial_admin: "Admin Provinsi", reviewer: "Peninjau", youth_companion: "Pemuda Pendamping" };

export function UserMenu() {
  const { user, logout } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function onLogout() {
    setBusy(true);
    setFailed(false);
    const ok = await logout();
    setBusy(false);
    if (ok) router.push(links.ipitLogin);
    else setFailed(true);
  }

  return (
    <div ref={wrap} className="relative">
      <button
        ref={btn}
        type="button"
        aria-expanded={open}
        aria-controls="user-menu-panel"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 items-center gap-2 rounded-full border border-mist bg-white py-1 pl-1 pr-2.5 hover:border-leaf sm:pr-3"
      >
        <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-forest text-xs font-bold text-white">
          {initials(user.name)}
        </span>
        <span className="hidden max-w-40 truncate text-sm font-semibold sm:block">{user.name}</span>
        <span className="sr-only sm:hidden">Menu pengguna: {user.name}</span>
        <ChevronDown aria-hidden className="size-4 text-muted" />
      </button>

      {open && (
        <div
          id="user-menu-panel"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-mist bg-white p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-bold">{user.name}</p>
            <p className="text-xs text-muted">{ROLE_LABEL[user.ipitRole ?? "youth_companion"]}</p>
          </div>
          <hr className="my-1 border-mist" />
          <Link
            href="/ipit/dashboard/profil"
            onClick={() => setOpen(false)}
            className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold hover:bg-mist"
          >
            <UserCog aria-hidden className="size-4" /> Profil dan Pengaturan
          </Link>
          <button
            type="button"
            onClick={onLogout}
            disabled={busy}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-semibold hover:bg-mist disabled:opacity-60"
          >
            <LogOut aria-hidden className="size-4" /> {busy ? "Keluar…" : "Keluar"}
          </button>
          {failed && (
            <p role="alert" className="px-3 pb-2 pt-1 text-xs text-[#9a2b1d]">
              Tidak dapat keluar karena server tidak terjangkau. Coba lagi.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
