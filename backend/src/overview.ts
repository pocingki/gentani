// Dashboard ringkas (kontrak src/features/ipit/dashboard/types.ts → DashboardOverview). Semua angka dihitung dari data dalam cakupan sesi.
// Notifikasi: 5 terbaru milik pengguna dari tabel notifications (src/notifications.ts).
import type { Deps } from "./types";
import { q } from "./db";
import { require_, type User } from "./auth";
import { farmerScopeSql } from "./scope";
import { getActivityType } from "@/config/activity";
import { latestNotifications } from "./notifications";

export function overview(d: Deps, user: User | null) {
  const u = require_(user, "dashboard:read");
  const fs = farmerScopeSql(u);
  const rs = u.role === "youth_companion" ? { sql: "r.companion_id = ?", params: [u.id] as unknown[] } : fs;
  const N = (sql: string, ...p: unknown[]) => q.one<{ n: number }>(d.db, sql, ...p)?.n ?? 0;
  const activeFarmers = N(`SELECT COUNT(*) AS n FROM farmers f WHERE ${fs.sql}`, ...fs.params);
  const businessUnits = N(`SELECT COUNT(*) AS n FROM business_units bu JOIN farmers f ON f.id = bu.farmer_id WHERE ${fs.sql}`, ...fs.params);
  const landPlots = N(`SELECT COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${fs.sql}`, ...fs.params);
  const area = q.one<{ a: number | null; n: number }>(d.db, `SELECT SUM(l.area_m2) AS a, COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE l.geometry_json IS NOT NULL AND ${fs.sql}`, ...fs.params)!;
  const activityReports = N(`SELECT COUNT(*) AS n FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id WHERE r.status <> 'draft' AND ${rs.sql}`, ...rs.params);
  const lw = u.role === "youth_companion" ? { sql: "l.companion_id = ?", params: [u.id] as unknown[] } : fs;
  const pend = q.one<{ n: number; a: number | null }>(d.db, `SELECT COUNT(*) AS n, SUM(l.amount_idr) AS a FROM reward_ledger l JOIN farmers f ON f.id = l.farmer_id WHERE l.approval_status IN ('pending','on-hold') AND ${lw.sql}`, ...lw.params)!;
  const recentFarmers = q.all<{ id: string; full_name: string; farmer_code: string | null; province: string; regency: string }>(d.db, `SELECT f.id, f.full_name, f.farmer_code, f.province, f.regency FROM farmers f WHERE ${fs.sql} ORDER BY f.created_at DESC LIMIT 5`, ...fs.params)
    .map((f) => ({
      id: f.id, name: f.full_name, farmerCode: f.farmer_code ?? "—",
      mainCommodity: q.one<{ name: string }>(d.db, "SELECT c.name FROM commodities c JOIN business_units bu ON bu.id = c.business_unit_id WHERE bu.farmer_id = ? AND c.removed_at IS NULL ORDER BY c.created_at LIMIT 1", f.id)?.name ?? "—",
      location: [f.regency, f.province].filter(Boolean).join(", "),
      companionStatus: q.one(d.db, "SELECT 1 FROM farmer_assignments WHERE farmer_id = ? AND status = 'active'", f.id) ? "aktif" : "menunggu",
      latestActivity: q.one<{ date: string }>(d.db, "SELECT date FROM activity_reports WHERE farmer_id = ? AND status <> 'draft' ORDER BY date DESC LIMIT 1", f.id)?.date ?? null,
    }));
  const recentActivities = q.all<{ id: string; title: string; full_name: string; date: string; type: string; review_status: string }>(d.db,
    `SELECT r.id, r.title, f.full_name, r.date, r.type, r.review_status FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id WHERE r.status <> 'draft' AND ${rs.sql} ORDER BY r.submitted_at DESC, r.updated_at DESC LIMIT 5`, ...rs.params)
    .map((r) => ({ id: r.id, title: r.title, farmerName: r.full_name, date: r.date, category: getActivityType(r.type)?.label ?? r.type,
      verification: r.review_status === "approved" ? "terverifikasi" : r.review_status === "correction-requested" || r.review_status === "rejected" ? "perlu-perbaikan" : "menunggu" }));
  return {
    summary: { activeFarmers, businessUnits, landPlots, landAreaHa: area.n ? Math.round(((area.a ?? 0) / 10_000) * 100) / 100 : null, activityReports, incentive: { pendingCount: pend.n, amountIdr: pend.n ? pend.a ?? 0 : null } },
    recentFarmers, recentActivities, notifications: latestNotifications(d, u.id),
    landMap: { configured: false, mappedPlots: area.n },
  };
}

