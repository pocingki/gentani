import type { CompanionRow, DashboardOverview, FieldDashboard, NationalDashboard, NationalLandMap, NotificationList, NotificationPreview, ProvinceDashboard, ServiceResult } from "@/features/ipit/dashboard/types";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";

/**
 * Layanan data dashboard — seluruhnya dari backend IPIT (sesi cookie). Tidak ada data pengganti.
 *   GET  /ipit/dashboard/overview            → DashboardOverview (dihitung server dalam cakupan sesi)
 *   GET  /ipit/dashboard/national            → NationalDashboard (Super Admin)
 *   GET  /ipit/dashboard/province?province=  → ProvinceDashboard (Admin Provinsi: provinsinya; Super Admin: wajib memilih)
 *   GET  /ipit/dashboard/field               → FieldDashboard (Pemuda Pendamping)
 *   GET  /ipit/companions?province=          → { items: CompanionRow[] } (Super Admin / Admin Provinsi)
 *   GET  /ipit/notifications/unread-count    → { count }
 *   GET  /ipit/notifications?page&pageSize&unread=1 → NotificationList
 *   POST /ipit/notifications/:id/read        → tandai dibaca
 *   POST /ipit/notifications/read-all        → tandai semua dibaca
 */
function isOverview(x: unknown): x is DashboardOverview {
  const o = x as DashboardOverview | null;
  return !!o && typeof o === "object" && !!o.summary && typeof o.summary.activeFarmers === "number" &&
    Array.isArray(o.recentFarmers) && Array.isArray(o.recentActivities) && Array.isArray(o.notifications) && !!o.landMap;
}
const isNotification = (n: unknown): n is NotificationPreview => {
  const x = n as NotificationPreview | null;
  return !!x && typeof x.id === "string" && typeof x.title === "string" && typeof x.date === "string" && typeof x.read === "boolean";
};
const isList = (x: unknown): x is NotificationList => {
  const l = x as NotificationList | null;
  return !!l && Array.isArray(l.items) && l.items.every(isNotification) && typeof l.total === "number" && typeof l.unread === "number";
};

function failure<T>(err: unknown, what = "Data dashboard"): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Data tidak ditemukan." };
    return { kind: "error", message: serverMessage(err, `${what} tidak dapat dimuat saat ini. Coba lagi nanti.`) };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}
const BAD = { kind: "error" as const, message: "Format data dari server tidak dikenali." };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
const isStats = (x: unknown) => isObj(x) && typeof x.farmers === "number" && isObj(x.companions) && typeof x.reports === "number" && isObj(x.reportsByReview);
const isCompanion = (x: unknown): x is CompanionRow => isObj(x) && typeof x.id === "string" && typeof x.name === "string" && typeof x.activeFarmers === "number";
const isNational = (x: unknown): x is NationalDashboard => isObj(x) && x.scope === "national" && isStats(x.totals) && Array.isArray(x.byProvince) && isObj(x.accounts);
const isProvince = (x: unknown): x is ProvinceDashboard => isObj(x) && x.scope === "province" && typeof x.province === "string" && isStats(x.stats) && Array.isArray(x.companions) && x.companions.every(isCompanion);
const isField = (x: unknown): x is FieldDashboard => isObj(x) && x.scope === "field" && typeof x.farmers === "number" && Array.isArray(x.landsToSurvey) && Array.isArray(x.corrections) && isObj(x.reportsByStatus);

export function createDashboardService(apiUrl: string) {
  return {
    async getNational(): Promise<ServiceResult<NationalDashboard>> {
      try { const d = await apiFetch<unknown>(apiUrl, "/ipit/dashboard/national"); return isNational(d) ? { kind: "ok", data: d } : BAD; }
      catch (err) { return failure(err, "Dasbor nasional"); }
    },
    async getNationalLandMap(): Promise<ServiceResult<NationalLandMap>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/dashboard/national/lands");
        return isObj(d) && Array.isArray(d.items) && typeof d.total === "number" ? { kind: "ok", data: d as unknown as NationalLandMap } : BAD;
      } catch (err) { return failure(err, "Peta lahan nasional"); }
    },
    async getProvince(province?: string): Promise<ServiceResult<ProvinceDashboard>> {
      const qs = province ? `?province=${encodeURIComponent(province)}` : "";
      try { const d = await apiFetch<unknown>(apiUrl, `/ipit/dashboard/province${qs}`); return isProvince(d) ? { kind: "ok", data: d } : BAD; }
      catch (err) { return failure(err, "Dasbor provinsi"); }
    },
    async getField(): Promise<ServiceResult<FieldDashboard>> {
      try { const d = await apiFetch<unknown>(apiUrl, "/ipit/dashboard/field"); return isField(d) ? { kind: "ok", data: d } : BAD; }
      catch (err) { return failure(err, "Dasbor lapangan"); }
    },
    async listCompanions(province?: string): Promise<ServiceResult<CompanionRow[]>> {
      const qs = province ? `?province=${encodeURIComponent(province)}` : "";
      try { const d = await apiFetch<{ items?: unknown }>(apiUrl, `/ipit/companions${qs}`); return Array.isArray(d?.items) && d.items.every(isCompanion) ? { kind: "ok", data: d.items } : BAD; }
      catch (err) { return failure(err, "Daftar pendamping"); }
    },
    async getOverview(): Promise<ServiceResult<DashboardOverview>> {
      try {
        const data = await apiFetch<unknown>(apiUrl, "/ipit/dashboard/overview");
        return isOverview(data) ? { kind: "ok", data } : BAD;
      } catch (err) { return failure(err); }
    },
    async getUnreadCount(): Promise<ServiceResult<number>> {
      try {
        const res = await apiFetch<{ count?: unknown }>(apiUrl, "/ipit/notifications/unread-count");
        return typeof res?.count === "number" ? { kind: "ok", data: res.count } : BAD;
      } catch (err) { return failure(err, "Notifikasi"); }
    },
    async listNotifications(p: { page: number; pageSize?: number; unreadOnly?: boolean }): Promise<ServiceResult<NotificationList>> {
      const qs = new URLSearchParams({ page: String(p.page), pageSize: String(p.pageSize ?? 20), ...(p.unreadOnly ? { unread: "1" } : {}) });
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/notifications?${qs}`);
        return isList(d) ? { kind: "ok", data: d } : BAD;
      } catch (err) { return failure(err, "Notifikasi"); }
    },
    async markRead(id: string): Promise<ServiceResult<{ unread: number }>> {
      try {
        const d = await apiFetch<{ unread?: unknown }>(apiUrl, `/ipit/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
        return typeof d?.unread === "number" ? { kind: "ok", data: { unread: d.unread } } : BAD;
      } catch (err) { return failure(err, "Notifikasi"); }
    },
    async markAllRead(): Promise<ServiceResult<{ unread: number }>> {
      try {
        await apiFetch<unknown>(apiUrl, "/ipit/notifications/read-all", { method: "POST" });
        return { kind: "ok", data: { unread: 0 } };
      } catch (err) { return failure(err, "Notifikasi"); }
    },
  };
}

export const dashboardService = createDashboardService(IPIT_API_URL);
