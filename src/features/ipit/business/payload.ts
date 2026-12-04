import { SECTOR_LABEL, OPERATIONAL_LABEL } from "./labels";
import { buildBusinessCreateInput, emptyBusinessForm } from "./validation";
import type { BusinessFormValues, BusinessUnit, BusinessUpdateInput } from "./types";

export function formFromUnit(u: BusinessUnit): BusinessFormValues {
  return {
    ...emptyBusinessForm, farmerId: u.farmerId, farmerName: u.farmerName, name: u.name, description: u.description, sector: u.sector, businessType: u.businessType,
    startYear: String(u.startYear), operationalStatus: u.operationalStatus, provinceName: u.location.provinceName, regencyName: u.location.regencyName,
    districtName: u.location.districtName, villageName: u.location.villageName, address: u.location.address, lat: u.coordinates ? String(u.coordinates.lat) : "", lng: u.coordinates ? String(u.coordinates.lng) : "",
    inputs: u.infrastructure.inputs, infrastructure: u.infrastructure.infrastructure, equipment: u.infrastructure.equipment, conditionNotes: u.infrastructure.conditionNotes,
    productionCapacity: u.productionCapacity === null ? "" : String(u.productionCapacity), productionCapacityUnit: u.productionCapacityUnit, notes: u.notes,
    landParcelIds: u.lands.map((l) => l.landParcelId),
  };
}

/** Hanya field yang berubah (lahan, komoditas, dan siklus dikelola lewat operasi tersendiri dan TIDAK ikut diubah di sini). */
export function diffUnit(prev: BusinessUnit, v: BusinessFormValues): { input: BusinessUpdateInput["changes"]; summary: { field: string; previous: string; next: string }[] } {
  const n = buildBusinessCreateInput(v);
  const input: BusinessUpdateInput["changes"] = {};
  const summary: { field: string; previous: string; next: string }[] = [];
  const add = (field: string, previous: string, next: string) => summary.push({ field, previous: previous || "—", next: next || "—" });
  if (n.name !== prev.name) { input.name = n.name; add("Nama unit usaha", prev.name, n.name); }
  if (n.description !== prev.description) { input.description = n.description; add("Deskripsi", prev.description, n.description); }
  if (n.sector !== prev.sector) { input.sector = n.sector; add("Sektor", SECTOR_LABEL[prev.sector], SECTOR_LABEL[n.sector]); }
  if (n.businessType !== prev.businessType) { input.businessType = n.businessType; add("Jenis kegiatan", prev.businessType, n.businessType); }
  if (n.startYear !== prev.startYear) { input.startYear = n.startYear; add("Tahun mulai", String(prev.startYear), String(n.startYear)); }
  if (n.operationalStatus !== prev.operationalStatus) { input.operationalStatus = n.operationalStatus; add("Status operasional", OPERATIONAL_LABEL[prev.operationalStatus], OPERATIONAL_LABEL[n.operationalStatus]); }
  if (JSON.stringify(n.location) !== JSON.stringify(prev.location)) {
    input.location = n.location;
    add("Lokasi", [prev.location.villageName, prev.location.regencyName, prev.location.provinceName].filter(Boolean).join(", "), [n.location.villageName, n.location.regencyName, n.location.provinceName].filter(Boolean).join(", "));
  }
  if (JSON.stringify(n.coordinates) !== JSON.stringify(prev.coordinates)) {
    input.coordinates = n.coordinates;
    const f = (c: typeof n.coordinates) => (c ? `${c.lat}, ${c.lng}` : "");
    add("Koordinat", f(prev.coordinates), f(n.coordinates));
  }
  if (JSON.stringify(n.infrastructure) !== JSON.stringify(prev.infrastructure)) { input.infrastructure = n.infrastructure; add("Sarana dan infrastruktur", "(sebelumnya)", "(diperbarui)"); }
  if (n.productionCapacity !== prev.productionCapacity || n.productionCapacityUnit !== prev.productionCapacityUnit) {
    input.productionCapacity = n.productionCapacity; input.productionCapacityUnit = n.productionCapacityUnit;
    add("Kapasitas produksi", prev.productionCapacity === null ? "" : `${prev.productionCapacity} ${prev.productionCapacityUnit}`, n.productionCapacity === null ? "" : `${n.productionCapacity} ${n.productionCapacityUnit}`);
  }
  if (n.notes !== prev.notes) { input.notes = n.notes; add("Catatan", prev.notes, n.notes); }
  return { input, summary };
}
