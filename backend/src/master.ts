import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, notFound } from "./http";
import { getFarmerScoped } from "./scope";
import { require_, type User } from "./auth";

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Data master minimal yang dibutuhkan laporan (lahan, unit, komoditas, siklus). Bukan implementasi penuh kontrak 03C/03D. */
export function createLand(d: Deps, user: User | null, farmerId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const f = getFarmerScoped(d.db, u, farmerId);
  if (!s(b.name)) throw bad("Nama lahan wajib diisi.", { name: "Nama lahan wajib diisi." });
  const lat = numOrNull(b.lat), lng = numOrNull(b.lng);
  if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng!) || lng! < -180 || lng! > 180))) throw bad("Koordinat lahan tidak valid.");
  const id = uuid();
  q.run(d.db, "INSERT INTO lands(id,farmer_id,name,lat,lng,area_m2,province,regency,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)", id, farmerId, s(b.name), lat, lng, numOrNull(b.areaM2), f.province, f.regency, d.now().toISOString(), u.id);
  audit(d.db, u, "land.create", "land", id, { farmerId }, d.now());
  return { id, farmerId, name: s(b.name), lat, lng };
}
export function createUnit(d: Deps, user: User | null, farmerId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); getFarmerScoped(d.db, u, farmerId);
  if (!s(b.name) || !s(b.sector)) throw bad("Nama dan sektor unit usaha wajib diisi.");
  const id = uuid();
  q.run(d.db, "INSERT INTO business_units(id,farmer_id,name,sector,created_at,created_by) VALUES (?,?,?,?,?,?)", id, farmerId, s(b.name), s(b.sector), d.now().toISOString(), u.id);
  audit(d.db, u, "unit.create", "business_unit", id, { farmerId }, d.now());
  return { id, farmerId, name: s(b.name), sector: s(b.sector) };
}
export function createCommodity(d: Deps, user: User | null, unitId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write");
  const unit = q.one<{ farmer_id: string }>(d.db, "SELECT farmer_id FROM business_units WHERE id = ?", unitId); if (!unit) throw notFound("Unit usaha");
  getFarmerScoped(d.db, u, unit.farmer_id);
  if (!s(b.name)) throw bad("Nama komoditas wajib diisi.");
  const id = uuid();
  q.run(d.db, "INSERT INTO commodities(id,business_unit_id,name,created_at) VALUES (?,?,?,?)", id, unitId, s(b.name), d.now().toISOString());
  return { id, businessUnitId: unitId, name: s(b.name) };
}
export function createCycle(d: Deps, user: User | null, commodityId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write");
  const c = q.one<{ farmer_id: string }>(d.db, "SELECT u.farmer_id FROM commodities c JOIN business_units u ON u.id = c.business_unit_id WHERE c.id = ?", commodityId); if (!c) throw notFound("Komoditas");
  getFarmerScoped(d.db, u, c.farmer_id);
  if (!s(b.label)) throw bad("Label siklus wajib diisi.");
  const id = uuid();
  q.run(d.db, "INSERT INTO production_cycles(id,commodity_id,label,created_at) VALUES (?,?,?,?)", id, commodityId, s(b.label), d.now().toISOString());
  return { id, commodityId, label: s(b.label) };
}
export function listMaster(d: Deps, user: User | null, farmerId: string) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  const units = q.all<{ id: string; name: string; sector: string }>(d.db, "SELECT id, name, sector FROM business_units WHERE farmer_id = ?", farmerId).map((x) => ({
    ...x, commodities: q.all<{ id: string; name: string }>(d.db, "SELECT id, name FROM commodities WHERE business_unit_id = ? AND removed_at IS NULL", x.id).map((c) => ({ ...c, cycles: q.all(d.db, "SELECT id, label, status FROM production_cycles WHERE commodity_id = ?", c.id) })),
  }));
  return { lands: q.all(d.db, "SELECT id, name, lat, lng, area_m2 AS areaM2 FROM lands WHERE farmer_id = ?", farmerId), units };
}
void tx;
