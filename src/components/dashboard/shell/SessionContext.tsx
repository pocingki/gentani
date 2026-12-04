"use client";

import { createContext, useContext } from "react";
import type { SessionUser } from "@/features/ipit/dashboard/types";

export type SessionContextValue = {
  user: SessionUser;
  /** null = belum dimuat / gagal dimuat (tidak ditampilkan sebagai 0). */
  unreadCount: number | null;
  /** Memperbarui jumlah notifikasi belum dibaca (mis. setelah ditandai dibaca). */
  setUnreadCount: (n: number | null) => void;
  logout: () => Promise<boolean>;
};

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession harus dipakai di dalam DashboardRoot");
  return ctx;
}
