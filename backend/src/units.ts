// Modul unit usaha (kontrak 03D: src/services/ipit/business/business.service.ts). Validasi & aturan siklus memakai modul MURNI frontend
// (src/features/ipit/business/{validation,rules}.ts) — server menegakkan. Riwayat unit dibaca dari jejak audit append-only (tanpa tabel riwayat terpisah).
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { HttpError, bad, conflict, notFound } from "./http";
import { farmerInScope, farmerScopeSql, getFarmerScoped, activeCompanionId, type FarmerRow } from "./scope";
import { require_, type User } from "./auth";
import { assertDataCollectionConsent } from "./consent";
import { userName } from "./farmers";
import { landView } from "./lands";
import { emptyBusinessForm, todayIso, validateCommodity, validateCycle, validateCycleDates, validateCycleStatusChange, validateUnitBasics, validateUnitInfra, validateUnitLocation, norm } from "@/features/ipit/business/validation";
import { canAddCycle, canDeleteCommodity, canTransition, cycleAddBlockReason, mainCommodityName, needsActualEnd } from "@/features/ipit/business/rules";
import { applyBusinessSearch } from "@/features/ipit/business/query";
import { CYCLE_LABEL } from "@/features/ipit/business/labels";
import type { BusinessCommodity, BusinessFormValues, BusinessHistoryEntry, BusinessListItem, BusinessSearchParams, BusinessUnit, BusinessUnitLand, CommodityInput, CycleInput, CycleStatus, HistoryKind, ProductionCycle } from "@/features/ipit/business/types";

type UnitRow = {
  id: string; farmer_id: string; name: string; sector: string; created_at: string; description: string; business_type: string; start_year: number | null; operational_status: string;
  province: string; regency: string; district: string; village: string; address: string; lat: number | null; lng: number | null; infra_json: string; production_capacity: number | null;
  production_capacity_unit: string; notes: string; created_by: string | null; updated_by: string | null; updated_at: string | null; version: number;
};
type ComRow = { id: string; business_unit_id: string; name: string; category: string; variety: string; production_unit: string; notes: string; created_at: string; updated_at: string | null };
type CycRow = { id: string; commodity_id: string; label: string; status: string; created_at: string; start_date: string | null; estimated_end_date: string | null; actual_end_date: string | null; quantity: number | null; unit: string; target_production: number | null; target_unit: string; notes: string; updated_at: string | null; business_unit_id: string };
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const pj = <T,>(s: string | null | undefined, fb: T): T => { if (!s) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

const commodities = (d: Pick<Deps, "db">, unitId: string): BusinessCommodity[] =>
  q.all<ComRow>(d.db, "SELECT * FROM commodities WHERE business_unit_id = ? AND removed_at IS NULL ORDER BY created_at, rowid", unitId)
    .map((c) => ({ id: c.id, businessUnitId: c.business_unit_id, name: c.name, category: c.category, variety: c.variety, productionUnit: c.production_unit, notes: c.notes, createdAt: c.created_at, updatedAt: c.updated_at ?? c.created_at }));
const cycles = (d: Pick<Deps, "db">, unitId: string): ProductionCycle[] =>
  q.all<CycRow>(d.db, "SELECT p.*, c.business_unit_id FROM production_cycles p JOIN commodities c ON c.id = p.commodity_id WHERE c.business_unit_id = ? AND c.removed_at IS NULL ORDER BY p.created_at, p.rowid", unitId)
    .map((p) => ({ id: p.id, businessUnitId: p.business_unit_id, commodityId: p.commodity_id, label: p.label, startDate: p.start_date ?? p.created_at.slice(0, 10), estimatedEndDate: p.estimated_end_date, actualEndDate: p.actual_end_date,
      quantity: p.quantity, unit: p.unit, status: p.status as CycleStatus, targetProduction: p.target_production, targetUnit: p.target_unit, notes: p.notes, createdAt: p.created_at, updatedAt: p.updated_at ?? p.created_at }));
function unitLands(d: Pick<Deps, "db">, unitId: string): BusinessUnitLand[] {
  return q.all<{ id: string; business_unit_id: string; land_id: string; relationship_notes: string; created_at: string }>(d.db, "SELECT * FROM business_unit_lands WHERE business_unit_id = ? AND removed_at IS NULL ORDER BY created_at", unitId).map((l) => {
    const lr = q.one(d.db, "SELECT * FROM lands WHERE id = ?", l.land_id); const p = lr ? landView(d, lr as never) : null;
    return { id: l.id, businessUnitId: l.business_unit_id, landParcelId: l.land_id, relationshipNotes: l.relationship_notes, createdAt: l.created_at,
      land: p ? { landId: p.landId, name: p.name, areaM2: p.areaM2, status: p.status, verification: p.verification.status, locationLabel: [p.location.villageName, p.location.regencyName, p.location.provinceName].filter(Boolean).join(", ") } : null };
  });
}
export function unitView(d: Pick<Deps, "db">, r: UnitRow): BusinessUnit {
  const f = q.one<{ full_name: string; farmer_code: string | null }>(d.db, "SELECT full_name, farmer_code FROM farmers WHERE id = ?", r.farmer_id);
  const infra = pj<Partial<BusinessUnit["infrastructure"]>>(r.infra_json, {});
  return {
    id: r.id, farmerId: r.farmer_id, farmerName: f?.full_name ?? "—", farmerNationalId: f?.farmer_code ?? null, name: r.name, description: r.description, sector: r.sector as BusinessUnit["sector"], businessType: r.business_type,
    startYear: r.start_year ?? Number(r.created_at.slice(0, 4)), operationalStatus: r.operational_status as BusinessUnit["operationalStatus"],
    location: { provinceName: r.province, regencyName: r.regency, districtName: r.district, villageName: r.village, address: r.address }, coordinates: r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng } : null,
    infrastructure: { inputs: infra.inputs ?? "", infrastructure: infra.infrastructure ?? "", equipment: infra.equipment ?? "", conditionNotes: infra.conditionNotes ?? "" },
    productionCapacity: r.production_capacity, productionCapacityUnit: r.production_capacity_unit, notes: r.notes,
    lands: unitLands(d, r.id), commodities: commodities(d, r.id), cycles: cycles(d, r.id),
    createdBy: userName(d, r.created_by), createdAt: r.created_at, updatedBy: userName(d, r.updated_by ?? r.created_by), updatedAt: r.updated_at ?? r.created_at, version: r.version,
  };
}
const listItem = (u: BusinessUnit): BusinessListItem & { commodityNames: string[] } => ({
  id: u.id, farmerId: u.farmerId, farmerName: u.farmerName, farmerNationalId: u.farmerNationalId, name: u.name, sector: u.sector, mainCommodity: mainCommodityName(u), commodityCount: u.commodities.length,
  provinceName: u.location.provinceName, regencyName: u.location.regencyName, villageName: u.location.villageName, operationalStatus: u.operationalStatus, updatedAt: u.updatedAt, commodityNames: u.commodities.map((c) => c.name),
});

const row = (d: Pick<Deps, "db">, id: string) => q.one<UnitRow>(d.db, "SELECT * FROM business_units WHERE id = ?", id);
function getUnitScoped(d: Deps, u: User, id: string): UnitRow {
  const r = row(d, id); if (!r) throw notFound("Unit usaha");
  const f = q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", r.farmer_id);
  if (!f || !farmerInScope(d.db, u, f)) throw notFound("Unit usaha");
  return r;
}
function assertWrite(d: Deps, u: User, farmerId: string) {
  if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
}
/** Setiap mutasi: versi naik, jejak audit dengan {kind, summary, reason} → sumber riwayat unit. */
function record(d: Deps, u: User, unitId: string, kind: HistoryKind, summary: string, reason: string | null, extra: Record<string, unknown> = {}) {
  q.run(d.db, "UPDATE business_units SET updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ?", u.id, d.now().toISOString(), unitId);
  audit(d.db, u, `unit.${kind}`, "business_unit", unitId, { kind, summary, reason, ...extra }, d.now());
}

function formFrom(farmerId: string, b: Record<string, unknown>): BusinessFormValues {
  const loc = (b.location && typeof b.location === "object" ? b.location : {}) as Record<string, unknown>;
  const inf = (b.infrastructure && typeof b.infrastructure === "object" ? b.infrastructure : {}) as Record<string, unknown>;
  const co = (b.coordinates && typeof b.coordinates === "object" ? b.coordinates : null) as Record<string, unknown> | null;
  return { ...emptyBusinessForm, farmerId, name: str(b.name), description: str(b.description), sector: str(b.sector) as BusinessFormValues["sector"], businessType: str(b.businessType), startYear: b.startYear === undefined || b.startYear === null ? "" : String(b.startYear),
    operationalStatus: str(b.operationalStatus) as BusinessFormValues["operationalStatus"], provinceName: str(loc.provinceName), regencyName: str(loc.regencyName), districtName: str(loc.districtName), villageName: str(loc.villageName), address: str(loc.address),
    lat: co ? String(co.lat ?? "") : "", lng: co ? String(co.lng ?? "") : "", inputs: str(inf.inputs), infrastructure: str(inf.infrastructure), equipment: str(inf.equipment), conditionNotes: str(inf.conditionNotes),
    productionCapacity: b.productionCapacity === null || b.productionCapacity === undefined ? "" : String(b.productionCapacity), productionCapacityUnit: str(b.productionCapacityUnit), notes: str(b.notes), landParcelIds: [] };
}
function validateForm(d: Deps, v: BusinessFormValues) {
  const fe = { ...validateUnitBasics(v, d.now()), ...validateUnitLocation(v), ...validateUnitInfra(v) };
  if (Object.keys(fe).length) throw bad("Data unit usaha belum valid.", fe);
}
const dupName = (d: Deps, farmerId: string, name: string, selfId?: string) =>
  q.all<{ id: string; name: string }>(d.db, "SELECT id, name FROM business_units WHERE farmer_id = ?", farmerId).some((x) => x.id !== selfId && norm(x.name) === norm(name));
/** Lahan harus ada, milik petani yang SAMA, dan tidak tidak-aktif. */
function assertLand(d: Deps, farmerId: string, landId: string) {
  const l = q.one<{ farmer_id: string }>(d.db, "SELECT farmer_id FROM lands WHERE id = ?", landId);
  if (!l) throw conflict("LAND_INVALID", "Lahan tidak ditemukan. Pilih lahan yang sudah terdaftar.");
  if (l.farmer_id !== farmerId) throw conflict("LAND_INVALID", "Lahan ini milik petani lain. Hanya lahan petani yang sama yang dapat dihubungkan.");
}

export function searchUnits(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "farmer:read");
  const p: BusinessSearchParams = {
    query: str(b.query).slice(0, 100), sector: str(b.sector) as BusinessSearchParams["sector"], status: str(b.status) as BusinessSearchParams["status"], province: str(b.province), regency: str(b.regency), farmerId: str(b.farmerId) || undefined,
    sortKey: (["name", "sector", "updatedAt"].includes(str(b.sortKey)) ? str(b.sortKey) : "updatedAt") as BusinessSearchParams["sortKey"], sortDir: b.sortDir === "asc" ? "asc" : "desc",
    page: Math.max(1, Math.trunc(Number(b.page)) || 1), pageSize: Math.min(50, Math.max(1, Math.trunc(Number(b.pageSize)) || 10)),
  };
  const sc = farmerScopeSql(u);
  const rows = q.all<UnitRow>(d.db, `SELECT bu.* FROM business_units bu JOIN farmers f ON f.id = bu.farmer_id WHERE ${sc.sql}${p.farmerId ? " AND bu.farmer_id = ?" : ""}`, ...sc.params, ...(p.farmerId ? [p.farmerId] : []));
  return applyBusinessSearch(rows.map((r) => listItem(unitView(d, r))), p);
}
export function getUnit(d: Deps, user: User | null, id: string) { const u = require_(user, "farmer:read"); return unitView(d, getUnitScoped(d, u, id)); }
export function unitsByFarmer(d: Deps, user: User | null, farmerId: string): BusinessListItem[] {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  return q.all<UnitRow>(d.db, "SELECT * FROM business_units WHERE farmer_id = ? ORDER BY created_at", farmerId).map((r) => { const { commodityNames: _c, ...rest } = listItem(unitView(d, r)); void _c; return rest; });
}
export function unitHistory(d: Deps, user: User | null, id: string): BusinessHistoryEntry[] {
  const u = require_(user, "farmer:read"); getUnitScoped(d, u, id);
  return q.all<{ seq: number; at: string; actor_id: string | null; action: string; detail_json: string }>(d.db, "SELECT seq, at, actor_id, action, detail_json FROM audit_logs WHERE entity_type = 'business_unit' AND entity_id = ? ORDER BY seq DESC", id).map((r) => {
    const x = pj<{ kind?: HistoryKind; summary?: string; reason?: string | null }>(r.detail_json, {});
    return { id: `audit-${r.seq}`, at: r.at, by: userName(d, r.actor_id), kind: x.kind ?? (r.action === "unit.create" ? "dibuat" : "profil"), summary: x.summary ?? "Unit usaha dibuat.", reason: x.reason ?? null };
  });
}

export function createUnitV2(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "master:write");
  const farmerId = str(b.farmerId); if (!farmerId) throw conflict("FARMER_INVALID", "Pilih petani yang terdaftar.");
  try { getFarmerScoped(d.db, u, farmerId); } catch { throw conflict("FARMER_INVALID", "Petani tidak ditemukan atau Anda tidak berhak. Pilih petani yang terdaftar."); }
  assertWrite(d, u, farmerId); assertDataCollectionConsent(d, farmerId);
  const v = formFrom(farmerId, b); validateForm(d, v);
  if (dupName(d, farmerId, v.name)) throw conflict("DUPLICATE_NAME", "Petani ini sudah memiliki unit usaha dengan nama yang sama.");
  const lands = Array.isArray(b.landParcelIds) ? [...new Set(b.landParcelIds.map(String))] : [];
  for (const l of lands) assertLand(d, farmerId, l);
  const id = uuid(); const now = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, `INSERT INTO business_units(id,farmer_id,name,sector,created_at,description,business_type,start_year,operational_status,province,regency,district,village,address,lat,lng,infra_json,production_capacity,production_capacity_unit,notes,created_by,updated_by,updated_at,version)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`, id, farmerId, v.name, v.sector, now, v.description, v.businessType, Number(v.startYear), v.operationalStatus, v.provinceName, v.regencyName, v.districtName, v.villageName, v.address,
      v.lat ? Number(v.lat) : null, v.lng ? Number(v.lng) : null, JSON.stringify({ inputs: v.inputs, infrastructure: v.infrastructure, equipment: v.equipment, conditionNotes: v.conditionNotes }), numOrNull(v.productionCapacity), v.productionCapacityUnit, v.notes, u.id, u.id, now);
    for (const l of lands) q.run(d.db, "INSERT INTO business_unit_lands(id,business_unit_id,land_id,relationship_notes,created_by,created_at) VALUES (?,?,?,?,?,?)", uuid(), id, l, "", u.id, now);
    audit(d.db, u, "unit.create", "business_unit", id, { kind: "dibuat", summary: `Unit usaha dibuat${lands.length ? ` dengan ${lands.length} lahan terhubung` : " tanpa relasi lahan"}.`, reason: null, farmerId }, d.now());
  });
  return unitView(d, row(d, id)!);
}

export function updateUnitV2(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, id); assertWrite(d, u, r.farmer_id);
  if (typeof b.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (b.expectedVersion !== r.version) throw conflict("VERSION_CONFLICT", "Data unit usaha telah diubah oleh pihak lain. Muat ulang data terbaru sebelum menyimpan.", { serverVersion: r.version });
  const reason = str(b.reason); if (reason.length < 5) throw bad("Alasan perubahan wajib diisi (minimal 5 karakter).", { reason: "Alasan perubahan wajib diisi (minimal 5 karakter)." });
  const c = (b.changes && typeof b.changes === "object" ? b.changes : {}) as Record<string, unknown>;
  if ("farmerId" in c || "landParcelIds" in c) throw bad("Petani pemilik dan relasi lahan tidak diubah di sini.", { changes: "Field tidak dapat diubah." });
  const cur = unitView(d, r);
  const v = formFrom(r.farmer_id, { ...cur, ...c, location: c.location ?? cur.location, infrastructure: c.infrastructure ?? cur.infrastructure, coordinates: c.coordinates === undefined ? cur.coordinates : c.coordinates });
  validateForm(d, v);
  if (c.name !== undefined && dupName(d, r.farmer_id, v.name, id)) throw conflict("DUPLICATE_NAME", "Petani ini sudah memiliki unit usaha dengan nama yang sama.");
  const labels: [boolean, HistoryKind, string][] = [
    [c.operationalStatus !== undefined && c.operationalStatus !== cur.operationalStatus, "status", "Status operasional diubah."],
    [c.location !== undefined || c.coordinates !== undefined, "lokasi", "Lokasi diubah."],
    [c.infrastructure !== undefined || c.productionCapacity !== undefined || c.productionCapacityUnit !== undefined, "sarana", "Sarana, infrastruktur, atau kapasitas diubah."],
    [["name", "description", "sector", "businessType", "startYear", "notes"].some((k) => k in c), "profil", "Profil unit usaha diubah."],
  ];
  tx(d.db, () => {
    q.run(d.db, "UPDATE business_units SET name=?, description=?, sector=?, business_type=?, start_year=?, operational_status=?, province=?, regency=?, district=?, village=?, address=?, lat=?, lng=?, infra_json=?, production_capacity=?, production_capacity_unit=?, notes=? WHERE id = ?",
      v.name, v.description, v.sector, v.businessType, Number(v.startYear), v.operationalStatus, v.provinceName, v.regencyName, v.districtName, v.villageName, v.address, v.lat ? Number(v.lat) : null, v.lng ? Number(v.lng) : null,
      JSON.stringify({ inputs: v.inputs, infrastructure: v.infrastructure, equipment: v.equipment, conditionNotes: v.conditionNotes }), numOrNull(v.productionCapacity), v.productionCapacityUnit, v.notes, id);
    const hits = labels.filter(([hit]) => hit);
    if (!hits.length) record(d, u, id, "profil", "Unit usaha diperbarui.", reason);
    else hits.forEach(([, kind, text], i) => (i === 0 ? record(d, u, id, kind, text, reason) : audit(d.db, u, `unit.${kind}`, "business_unit", id, { kind, summary: text, reason }, d.now())));
  });
  return unitView(d, row(d, id)!);
}

function parseCommodity(b: Record<string, unknown>): CommodityInput {
  return { name: str(b.name), category: str(b.category), variety: str(b.variety), productionUnit: str(b.productionUnit), notes: str(b.notes).slice(0, 1000) };
}
export function addCommodityV2(d: Deps, user: User | null, unitId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const i = parseCommodity(b); const fe = validateCommodity(i, commodities(d, unitId)); if (Object.keys(fe).length) throw bad("Data komoditas belum valid.", fe);
  const now = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO commodities(id,business_unit_id,name,category,variety,production_unit,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)", uuid(), unitId, i.name, i.category, i.variety, i.productionUnit, i.notes, now, now);
    record(d, u, unitId, "komoditas", `Komoditas "${i.name}" ditambahkan.`, null);
  });
  return unitView(d, row(d, unitId)!);
}
const comOf = (d: Deps, unitId: string, cid: string) => q.one<ComRow>(d.db, "SELECT * FROM commodities WHERE id = ? AND business_unit_id = ? AND removed_at IS NULL", cid, unitId);
export function updateCommodityV2(d: Deps, user: User | null, unitId: string, cid: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  if (!comOf(d, unitId, cid)) throw conflict("COMMODITY_INVALID", "Komoditas tidak ditemukan pada unit usaha ini.");
  const i = parseCommodity(b); const fe = validateCommodity(i, commodities(d, unitId), cid); if (Object.keys(fe).length) throw bad("Data komoditas belum valid.", fe);
  tx(d.db, () => {
    q.run(d.db, "UPDATE commodities SET name=?, category=?, variety=?, production_unit=?, notes=?, updated_at=? WHERE id = ?", i.name, i.category, i.variety, i.productionUnit, i.notes, d.now().toISOString(), cid);
    record(d, u, unitId, "komoditas", `Komoditas "${i.name}" diubah.`, null);
  });
  return unitView(d, row(d, unitId)!);
}
/** Hapus LUNAK (laporan lama tetap merujuk). Komoditas yang memiliki siklus tidak dapat dihapus (siklus adalah riwayat). */
export function deleteCommodityV2(d: Deps, user: User | null, unitId: string, cid: string) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const c = comOf(d, unitId, cid); if (!c) throw conflict("COMMODITY_INVALID", "Komoditas tidak ditemukan pada unit usaha ini.");
  if (!canDeleteCommodity({ cycles: cycles(d, unitId) }, { id: cid })) throw conflict("COMMODITY_HAS_CYCLES", "Komoditas yang memiliki siklus produksi tidak dapat dihapus karena siklus adalah riwayat.");
  tx(d.db, () => { q.run(d.db, "UPDATE commodities SET removed_at = ? WHERE id = ?", d.now().toISOString(), cid); record(d, u, unitId, "komoditas", `Komoditas "${c.name}" dihapus.`, null); });
  return unitView(d, row(d, unitId)!);
}

function cycleForm(b: Record<string, unknown>) {
  const s = (k: string) => (b[k] === null || b[k] === undefined ? "" : String(b[k]));
  return { commodityId: str(b.commodityId), label: str(b.label), startDate: s("startDate"), estimatedEndDate: s("estimatedEndDate"), quantity: s("quantity"), unit: str(b.unit), targetProduction: s("targetProduction"), targetUnit: str(b.targetUnit), notes: str(b.notes).slice(0, 1000) };
}
export function addCycleV2(d: Deps, user: User | null, unitId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const view = unitView(d, r); const f = cycleForm(b);
  if (!view.commodities.some((c) => c.id === f.commodityId)) throw conflict("COMMODITY_INVALID", "Komoditas bukan milik unit usaha ini.");
  if (!canAddCycle(view)) throw conflict("UNIT_INACTIVE", cycleAddBlockReason(view) ?? "Siklus tidak dapat ditambahkan.");
  const fe = validateCycle(f, view); if (Object.keys(fe).length) throw bad("Data siklus belum valid.", fe);
  const now = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO production_cycles(id,commodity_id,label,status,created_at,start_date,estimated_end_date,quantity,unit,target_production,target_unit,notes,updated_at) VALUES (?,?,?,'perencanaan',?,?,?,?,?,?,?,?,?)",
      uuid(), f.commodityId, f.label, now, f.startDate, f.estimatedEndDate || null, f.quantity === "" ? null : Number(f.quantity), f.unit, f.targetProduction === "" ? null : Number(f.targetProduction), f.targetUnit, f.notes, now);
    record(d, u, unitId, "siklus", `Siklus "${f.label}" ditambahkan (Perencanaan).`, null);
  });
  return unitView(d, row(d, unitId)!);
}
const cycOf = (view: BusinessUnit, id: string) => view.cycles.find((c) => c.id === id) ?? null;
export function updateCycleV2(d: Deps, user: User | null, unitId: string, cycleId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const view = unitView(d, r); const c = cycOf(view, cycleId); if (!c) throw conflict("NOT_FOUND", "Siklus produksi tidak ditemukan.");
  const f = cycleForm(b); if (f.commodityId !== c.commodityId) throw conflict("COMMODITY_INVALID", "Komoditas siklus tidak dapat dipindahkan. Buat siklus baru bila perlu.");
  const fe = validateCycle(f, view, cycleId); const dateErr = validateCycleDates(f.startDate, c.actualEndDate); if (dateErr) fe.startDate = dateErr;
  if (Object.keys(fe).length) throw bad("Data siklus belum valid.", fe);
  tx(d.db, () => {
    q.run(d.db, "UPDATE production_cycles SET label=?, start_date=?, estimated_end_date=?, quantity=?, unit=?, target_production=?, target_unit=?, notes=?, updated_at=? WHERE id = ?",
      f.label, f.startDate, f.estimatedEndDate || null, f.quantity === "" ? null : Number(f.quantity), f.unit, f.targetProduction === "" ? null : Number(f.targetProduction), f.targetUnit, f.notes, d.now().toISOString(), cycleId);
    record(d, u, unitId, "siklus", `Siklus "${f.label}" diubah.`, null);
  });
  return unitView(d, row(d, unitId)!);
}
export function cycleStatusV2(d: Deps, user: User | null, unitId: string, cycleId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const c = cycOf(unitView(d, r), cycleId); if (!c) throw conflict("NOT_FOUND", "Siklus produksi tidak ditemukan.");
  const i = { status: str(b.status) as CycleStatus, actualEndDate: str(b.actualEndDate) || null, note: str(b.note).slice(0, 1000) };
  if (!Object.keys(CYCLE_LABEL).includes(i.status) || !canTransition(c.status, i.status)) throw conflict("INVALID_TRANSITION", `Status ${CYCLE_LABEL[c.status]} tidak dapat diubah menjadi ${CYCLE_LABEL[i.status] ?? i.status}.`);
  const fe = validateCycleStatusChange(c, i, todayIso(d.now())); if (Object.keys(fe).length) throw bad("Perubahan status siklus belum valid.", fe);
  tx(d.db, () => {
    q.run(d.db, "UPDATE production_cycles SET status = ?, actual_end_date = ?, notes = ?, updated_at = ? WHERE id = ?", i.status, needsActualEnd(i.status) ? i.actualEndDate : null,
      i.note ? (c.notes ? `${c.notes}\n${i.note}` : i.note) : c.notes, d.now().toISOString(), cycleId);
    record(d, u, unitId, "siklus", `Siklus "${c.label}": ${CYCLE_LABEL[c.status]} → ${CYCLE_LABEL[i.status]}.`, i.note || null);
  });
  return unitView(d, row(d, unitId)!);
}
export function attachLandV2(d: Deps, user: User | null, unitId: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const landId = str(b.landParcelId); assertLand(d, r.farmer_id, landId);
  if (q.one(d.db, "SELECT 1 FROM business_unit_lands WHERE business_unit_id = ? AND land_id = ? AND removed_at IS NULL", unitId, landId)) throw conflict("LAND_INVALID", "Lahan ini sudah terhubung dengan unit usaha.");
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO business_unit_lands(id,business_unit_id,land_id,relationship_notes,created_by,created_at) VALUES (?,?,?,?,?,?)", uuid(), unitId, landId, str(b.relationshipNotes).slice(0, 500), u.id, d.now().toISOString());
    record(d, u, unitId, "lahan", "Lahan dihubungkan dengan unit usaha.", null, { landId });
  });
  return unitView(d, row(d, unitId)!);
}
export function detachLandV2(d: Deps, user: User | null, unitId: string, landId: string) {
  const u = require_(user, "master:write"); const r = getUnitScoped(d, u, unitId); assertWrite(d, u, r.farmer_id);
  const l = q.one<{ id: string }>(d.db, "SELECT id FROM business_unit_lands WHERE business_unit_id = ? AND land_id = ? AND removed_at IS NULL", unitId, landId);
  if (!l) throw conflict("LAND_INVALID", "Lahan ini tidak terhubung dengan unit usaha.");
  tx(d.db, () => {
    q.run(d.db, "UPDATE business_unit_lands SET removed_at = ?, removed_by = ? WHERE id = ?", d.now().toISOString(), u.id, l.id);
    record(d, u, unitId, "lahan", "Hubungan dengan lahan dilepas. Data lahan tidak berubah.", null, { landId });
  });
  return unitView(d, row(d, unitId)!);
}
