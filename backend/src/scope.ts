import type { Db } from "./db";
import { q } from "./db";
import type { User } from "./auth";
import { notFound } from "./http";

export type FarmerRow = { id: string; farmer_code: string | null; full_name: string; nik_enc: string; nik_hash: string; nik_masked: string; birth_date: string | null; phone: string | null; province: string; regency: string; address: string | null; verification_status: string; created_by: string; version: number; created_at: string; updated_at: string;
  gender?: string | null; email?: string | null; occupation?: string | null; address_extra?: string | null; sectors_json?: string; main_sector?: string | null; registration_source?: string };

export const activeCompanionId = (db: Db, farmerId: string) => q.one<{ companion_id: string }>(db, "SELECT companion_id FROM farmer_assignments WHERE farmer_id = ? AND status = 'active'", farmerId)?.companion_id ?? null;

/** Cakupan: super_admin semua; admin/reviewer provinsi sendiri (province NULL = tidak ada akses); pendamping petani yang ditugaskan aktif. */
export function farmerInScope(db: Db, u: User, f: Pick<FarmerRow, "id" | "province">): boolean {
  if (u.role === "super_admin") return true;
  if (u.role === "youth_companion") return activeCompanionId(db, f.id) === u.id;
  return !!u.province && u.province === f.province;
}
export function getFarmerScoped(db: Db, u: User, id: string): FarmerRow {
  const f = q.one<FarmerRow>(db, "SELECT * FROM farmers WHERE id = ?", id);
  if (!f || !farmerInScope(db, u, f)) throw notFound("Petani");
  return f;
}
/** Klausa SQL untuk membatasi daftar petani (alias f) menurut peran. */
export function farmerScopeSql(u: User): { sql: string; params: unknown[] } {
  if (u.role === "super_admin") return { sql: "1=1", params: [] };
  if (u.role === "youth_companion") return { sql: "EXISTS (SELECT 1 FROM farmer_assignments a WHERE a.farmer_id = f.id AND a.status = 'active' AND a.companion_id = ?)", params: [u.id] };
  return u.province ? { sql: "f.province = ?", params: [u.province] } : { sql: "1=0", params: [] };
}
