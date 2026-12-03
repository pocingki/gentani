import type { DashboardOverview, ServiceResult } from "@/features/ipit/dashboard/types";
import { ApiError, apiFetch, delay, IPIT_API_URL } from "../api-client";
import { buildDemoOverview } from "./demo-data";

/**
 * Layanan data dashboard.
 *
 * KONTRAK BACKEND YANG DIHARAPKAN (belum ada; ini rancangan untuk integrasi, bukan klaim):
 *   GET {API}/ipit/dashboard/overview     → DashboardOverview  (lihat features/ipit/dashboard/types.ts)
 *   GET {API}/ipit/notifications/unread-count → { count: number }
 *   401 → belum login / sesi berakhir, 403 → akun tidak berhak (pending/ditangguhkan/ditolak)
 * Backend wajib memfilter data per pemuda pendamping yang login (bukan berdasarkan parameter dari klien).
 *
 * PERILAKU:
 * - apiUrl kosong  → MODE DEMO: data contoh berlabel, tidak ada permintaan jaringan.
 * - apiUrl terisi  → seluruh data dari API. Kegagalan TIDAK pernah jatuh diam-diam ke data demo.
 *
 * `createDashboardService` menerima apiUrl agar mudah diuji; `dashboardService` memakai env.
 */
function isOverview(x: unknown): x is DashboardOverview {
  const o = x as DashboardOverview | null;
  return (
    !!o &&
    typeof o === "object" &&
    !!o.summary &&
    typeof o.summary.activeFarmers === "number" &&
    Array.isArray(o.recentFarmers) &&
    Array.isArray(o.recentActivities) &&
    Array.isArray(o.notifications) &&
    !!o.landMap
  );
}

function failure<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    return { kind: "error", message: "Data dashboard tidak dapat dimuat saat ini. Coba lagi nanti." };
  }
  return {
    kind: "error",
    message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.",
  };
}

export function createDashboardService(apiUrl: string) {
  const isMock = apiUrl === "";

  return {
    isMock,

    async getOverview(): Promise<ServiceResult<DashboardOverview>> {
      if (isMock) {
        await delay(350);
        return { kind: "ok", data: buildDemoOverview(), demo: true };
      }
      try {
        const data = await apiFetch<unknown>(apiUrl, "/ipit/dashboard/overview");
        if (!isOverview(data))
          return { kind: "error", message: "Format data dari server tidak dikenali." };
        return { kind: "ok", data, demo: false };
      } catch (err) {
        return failure(err);
      }
    },

    async getUnreadCount(): Promise<ServiceResult<number>> {
      if (isMock) {
        const o = buildDemoOverview();
        return { kind: "ok", data: o.notifications.filter((n) => !n.read).length, demo: true };
      }
      try {
        const res = await apiFetch<{ count?: unknown }>(apiUrl, "/ipit/notifications/unread-count");
        if (typeof res?.count !== "number")
          return { kind: "error", message: "Format data dari server tidak dikenali." };
        return { kind: "ok", data: res.count, demo: false };
      } catch (err) {
        return failure(err);
      }
    },
  };
}

export const dashboardService = createDashboardService(IPIT_API_URL);
