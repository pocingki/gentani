"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import type { NotificationList, ServiceResult } from "@/features/ipit/dashboard/types";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { dashboardService } from "@/services/ipit/dashboard";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";

const PAGE_SIZE = 20;

/** Daftar notifikasi milik pengguna dari server (GET /ipit/notifications). Kosong = keadaan kosong; galat = galat. */
export function NotificationsView() {
  const { setUnreadCount } = useSession();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [result, setResult] = useState<ServiceResult<NotificationList> | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    dashboardService.listNotifications({ page, pageSize: PAGE_SIZE, unreadOnly }).then((r) => {
      if (cancelled) return;
      setResult(r);
      if (r.kind === "ok") setUnreadCount(r.data.unread);
    });
    return () => { cancelled = true; };
  }, [page, unreadOnly, tick, setUnreadCount]);
  const load = () => setTick((t) => t + 1);

  async function markRead(id: string) {
    setActionError(null);
    const r = await dashboardService.markRead(id);
    if (r.kind === "ok") { setUnreadCount(r.data.unread); load(); } else setActionError(r.kind === "error" ? r.message : "Sesi Anda tidak berhak melakukan tindakan ini.");
  }
  async function markAll() {
    setBusy(true); setActionError(null);
    const r = await dashboardService.markAllRead();
    setBusy(false);
    if (r.kind === "ok") { setUnreadCount(0); load(); } else setActionError(r.kind === "error" ? r.message : "Sesi Anda tidak berhak melakukan tindakan ini.");
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Notifikasi" description="Pemberitahuan dari server tentang keputusan tinjauan laporan, permintaan koreksi, verifikasi lahan, dan proposal keputusan yang menunggu persetujuan Anda." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-leaf" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} />
          Hanya yang belum dibaca
        </label>
        {result?.kind === "ok" && result.data.unread > 0 && (
          <button type="button" onClick={markAll} disabled={busy} className="inline-flex items-center gap-2 rounded-full border border-leaf px-4 py-2 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-60">
            <CheckCheck aria-hidden className="size-4" /> Tandai semua dibaca
          </button>
        )}
      </div>
      {actionError && <p role="alert" className="text-sm font-medium text-[#a1301f]">{actionError}</p>}
      {!result && <p role="status" className="flex items-center gap-2 text-sm text-muted"><LoaderCircle aria-hidden className="size-4 animate-spin" /> Memuat notifikasi…</p>}
      {result && result.kind !== "ok" && (
        <section role="alert" className="rounded-xl border border-[#e3b3ab] bg-[#fbeeeb] p-5 text-sm text-[#5c1d14]">
          <p className="flex items-center gap-2 font-semibold"><TriangleAlert aria-hidden className="size-4" /> Notifikasi tidak dapat dimuat</p>
          <p className="mt-1">{result.kind === "error" ? result.message : result.kind === "unauthenticated" ? "Sesi Anda telah berakhir. Silakan login kembali." : "Akun Anda tidak berhak melihat notifikasi."}</p>
          <button type="button" onClick={() => { setResult(null); load(); }} className="mt-3 rounded-full border border-leaf px-4 py-2 font-semibold text-leaf">Coba lagi</button>
        </section>
      )}
      {result?.kind === "ok" && (result.data.items.length === 0 ? (
        <div className="rounded-xl border border-mist bg-white p-8 text-center">
          <Bell aria-hidden className="mx-auto size-8 text-leaf" />
          <p className="mt-3 font-semibold">{unreadOnly ? "Tidak ada notifikasi yang belum dibaca" : "Belum ada notifikasi"}</p>
          <p className="mt-1 text-sm text-muted">Notifikasi dibuat otomatis saat ada keputusan atau tindakan yang menyangkut Anda.</p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-mist rounded-xl border border-mist bg-white" data-testid="notification-list">
            {result.data.items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 p-4" data-testid="notification-item">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold">
                    {!n.read && <span aria-hidden className="size-2 shrink-0 rounded-full bg-leaf" />}
                    {n.link ? <Link href={n.link} className="hover:underline" onClick={() => { if (!n.read) void dashboardService.markRead(n.id); }}>{n.title}</Link> : n.title}
                    <span className="sr-only">{n.read ? " (sudah dibaca)" : " (belum dibaca)"}</span>
                  </p>
                  <p className="text-sm text-muted">{n.description}</p>
                  <p className="mt-0.5 text-xs text-muted">{formatShortDate(n.date)}</p>
                </div>
                {!n.read && <button type="button" onClick={() => markRead(n.id)} className="rounded-full border border-[#7d8d82] px-3 py-1.5 text-xs font-semibold hover:border-leaf">Tandai dibaca</button>}
              </li>
            ))}
          </ul>
          {result.data.total > PAGE_SIZE && (
            <nav aria-label="Halaman notifikasi" className="flex items-center justify-between text-sm">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-full border border-[#7d8d82] px-4 py-2 font-semibold disabled:opacity-50">Sebelumnya</button>
              <span>Halaman {page} dari {Math.ceil(result.data.total / PAGE_SIZE)}</span>
              <button type="button" disabled={page * PAGE_SIZE >= result.data.total} onClick={() => setPage((p) => p + 1)} className="rounded-full border border-[#7d8d82] px-4 py-2 font-semibold disabled:opacity-50">Berikutnya</button>
            </nav>
          )}
        </>
      ))}
    </div>
  );
}
