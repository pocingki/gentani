"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { canAccessRoute, homeFor } from "@/content/dashboard-nav";
import { LoaderCircle, ShieldAlert } from "lucide-react";
import { resolveAccess, type AccessDecision } from "@/features/ipit/dashboard/access";
import type { SessionResult } from "@/features/ipit/dashboard/types";
import { dashboardService, sessionService } from "@/services/ipit/dashboard";
import { Header } from "./Header";
import { Sidebar, contentOffset, type RailState } from "./Sidebar";
import { SessionContext } from "./SessionContext";
import { cn } from "@/lib/cn";
import { ToastProvider } from "@/components/ui/Toast";
import { PasswordForm } from "../account/ProfileView";

const SIDEBAR_ID = "dashboard-sidebar";

/**
 * Akar dashboard: memeriksa sesi, menerapkan gerbang akses (default-deny), lalu merender shell.
 * CATATAN: ini hanya UX di sisi klien. Penegakan akses sesungguhnya wajib di server.
 */
export function DashboardRoot({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<SessionResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    sessionService.getSession().then((s) => {
      if (!cancelled) setSession(s);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = () => {
    setSession(null);
    setAttempt((n) => n + 1);
  };

  if (session === null) return <GateLoading />;
  const decision = resolveAccess(session);
  if (!decision.allowed) return <GateDenied decision={decision} onRetry={retry} />;
  if (decision.user.mustChangePassword) return <ForcedPasswordChange name={decision.user.name} onDone={retry} />;
  return <Shell user={decision.user}>{children}</Shell>;
}

/** Akun dengan kata sandi sementara: server menolak fitur lain (403 PASSWORD_CHANGE_REQUIRED) sampai kata sandi diganti. */
function ForcedPasswordChange({ name, onDone }: { name: string; onDone: () => void }) {
  return (
    <ToastProvider>
      <main id="konten" className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-lg space-y-4">
          <section className="rounded-xl border border-mist bg-white p-6">
            <ShieldAlert aria-hidden className="size-8 text-leaf" />
            <h1 className="mt-3 font-display text-2xl font-extrabold text-forest">Selamat datang, {name}</h1>
            <p className="mt-2 text-[0.95rem] text-muted">Akun Anda memakai kata sandi sementara dari admin GENTANI. Ganti dengan kata sandi milik Anda sendiri sebelum memakai IPIT.</p>
          </section>
          <PasswordForm onDone={onDone} title="Ganti kata sandi sementara" />
          <button type="button" onClick={() => sessionService.logout().then(() => { window.location.href = "/ipit/login"; })} className="text-sm font-semibold text-ink/75 hover:text-leaf">Keluar</button>
        </div>
      </main>
    </ToastProvider>
  );
}

function GateLoading() {
  return (
    <main id="konten" className="flex min-h-screen items-center justify-center p-6">
      <p role="status" className="flex items-center gap-3 text-muted">
        <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
        Memeriksa sesi Anda…
      </p>
    </main>
  );
}

function GateDenied({
  decision,
  onRetry,
}: {
  decision: Extract<AccessDecision, { allowed: false }>;
  onRetry: () => void;
}) {
  return (
    <main id="konten" className="flex min-h-screen items-center justify-center p-6">
      <section aria-labelledby="gate-title" className="w-full max-w-md rounded-xl border border-mist bg-white p-8">
        <ShieldAlert aria-hidden className="size-8 text-leaf" />
        <h1 id="gate-title" className="mt-4 font-display text-2xl font-extrabold text-forest">
          {decision.title}
        </h1>
        <p role={decision.reason === "error" ? "alert" : undefined} className="mt-2 text-[0.95rem] text-muted">
          {decision.message}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {decision.action && (
            <Link href={decision.action.href} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">
              {decision.action.label}
            </Link>
          )}
          {decision.reason === "error" && (
            <button type="button" onClick={onRetry} className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">
              Coba lagi
            </button>
          )}
          <Link href="/" className="rounded-full px-5 py-3 text-sm font-semibold text-ink/75 hover:text-leaf">
            Ke beranda GENTANI
          </Link>
        </div>
      </section>
    </main>
  );
}

function Shell({ user, children }: { user: import("@/features/ipit/dashboard/types").SessionUser; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const [rail, setRail] = useState<RailState>("auto");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unread, setUnread] = useState<number | null>(null);
  const openBtnReturn = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    dashboardService.getUnreadCount().then((r) => {
      if (!cancelled && r.kind === "ok") setUnread(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Drawer mobile: Escape menutup, kunci scroll, fokus kembali ke pemicu
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        openBtnReturn.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const openMobile = () => {
    openBtnReturn.current = document.activeElement as HTMLElement | null;
    setMobileOpen(true);
  };
  const closeMobile = useCallback(() => {
    setMobileOpen(false);
    openBtnReturn.current?.focus();
  }, []);

  // Status lebar efektif untuk label tombol: "auto" mengikuti breakpoint (lg+ lebar)
  const railExpanded = rail === "expanded" || (rail === "auto" && typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  const toggleRail = () => {
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    setRail((r) => {
      const expanded = r === "expanded" || (r === "auto" && wide);
      return expanded ? "collapsed" : "expanded";
    });
  };

  return (
    <SessionContext.Provider
      value={{ user, unreadCount: unread, setUnreadCount: setUnread, logout: () => sessionService.logout() }}
    >
      <ToastProvider>
      <Sidebar id={SIDEBAR_ID} rail={rail} mobileOpen={mobileOpen} onCloseMobile={closeMobile} />
      {mobileOpen && (
        <div aria-hidden onClick={closeMobile} className="fixed inset-0 z-40 bg-ink/40 md:hidden" />
      )}
      <div className={cn("min-h-screen min-w-0 transition-[padding] duration-200 motion-reduce:transition-none", contentOffset[rail])}>
        <Header
          sidebarId={SIDEBAR_ID}
          mobileOpen={mobileOpen}
          onOpenMobile={openMobile}
          railExpanded={railExpanded}
          onToggleRail={toggleRail}
        />
        <main id="konten" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {canAccessRoute(pathname, user.ipitRole) ? children : <RouteDenied home={homeFor(user.ipitRole)} />}
        </main>
      </div>
      </ToastProvider>
    </SessionContext.Provider>
  );
}

/**
 * Halaman di luar kewenangan peran (mis. URL dibuka langsung). Halaman tidak dirender sama sekali sehingga
 * tidak ada permintaan data ke server; server tetap menolak endpoint terkait (403) bila dipanggil langsung.
 */
function RouteDenied({ home }: { home: string }) {
  return (
    <section role="alert" aria-labelledby="route-denied" className="mx-auto max-w-lg rounded-xl border border-mist bg-white p-8">
      <ShieldAlert aria-hidden className="size-8 text-leaf" />
      <h1 id="route-denied" className="mt-4 font-display text-2xl font-extrabold text-forest">Halaman di luar kewenangan Anda</h1>
      <p className="mt-2 text-[0.95rem] text-muted">Peran akun Anda tidak berhak membuka halaman ini. Akses ditentukan oleh server berdasarkan peran dan wilayah akun.</p>
      <Link href={home} className="mt-6 inline-block rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Kembali ke dashboard saya</Link>
    </section>
  );
}
