import { getActivityType } from "@/config/activity";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { typeLabel } from "./labels";
import type { ActivityChange, ActivityFormValues, ActivityInput, ActivityReport } from "./types";
import { buildActivityInput } from "./validation";

export const formFromReport = (r: ActivityReport): ActivityFormValues => ({
  farmerId: r.farmerId, farmerName: r.farmerName, type: r.type, date: r.date, startTime: r.startTime, endTime: r.endTime, title: r.title, description: r.description,
  provinceName: r.provinceName, regencyName: r.regencyName, landParcelId: r.landParcelId ?? "", businessUnitId: r.businessUnitId ?? "", commodityId: r.commodityId ?? "", cycleId: r.cycleId ?? "",
  lat: r.coordinates ? String(r.coordinates.lat) : "", lng: r.coordinates ? String(r.coordinates.lng) : "", accuracyM: r.coordinates?.accuracyM != null ? String(r.coordinates.accuracyM) : "",
  outcome: r.outcome, followUp: r.followUp,
});

/** Input dari laporan tersimpan (untuk perbandingan). */
export const inputFromReport = (r: ActivityReport): ActivityInput => buildActivityInput(formFromReport(r));

const FIELD_LABEL: Record<keyof ActivityInput, string> = {
  farmerId: "Petani", type: "Tipe aktivitas", date: "Tanggal", startTime: "Jam mulai", endTime: "Jam selesai", title: "Judul", description: "Deskripsi",
  provinceName: "Provinsi", regencyName: "Kabupaten/kota", landParcelId: "Lahan", businessUnitId: "Unit usaha", commodityId: "Komoditas", cycleId: "Siklus produksi",
  coordinates: "Koordinat GPS", outcome: "Hasil kegiatan", followUp: "Tindak lanjut",
};
const show = (k: keyof ActivityInput, v: unknown, r: ActivityReport | null, side: "prev" | "next"): string => {
  if (v === null || v === undefined || v === "") return "(kosong)";
  if (k === "type") return getActivityType(String(v)) ? typeLabel(String(v)) : String(v);
  if (k === "date") return formatShortDate(String(v));
  if (k === "coordinates") { const c = v as { lat: number; lng: number }; return `${c.lat}, ${c.lng}`; }
  if (r && side === "prev") {
    if (k === "landParcelId") return r.landName ?? String(v);
    if (k === "businessUnitId") return r.businessUnitName ?? String(v);
    if (k === "commodityId") return r.commodityName ?? String(v);
    if (k === "cycleId") return r.cycleLabel ?? String(v);
  }
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Selisih nilai formulir terhadap laporan tersimpan: hanya field yang berubah. */
export function diffReport(prev: ActivityReport, values: ActivityFormValues): { changes: Partial<ActivityInput>; summary: ActivityChange[] } {
  const next = buildActivityInput(values);
  const before = inputFromReport(prev);
  const changes: Partial<ActivityInput> = {};
  const summary: ActivityChange[] = [];
  for (const k of Object.keys(FIELD_LABEL) as (keyof ActivityInput)[]) {
    if (same(before[k], next[k])) continue;
    (changes as Record<string, unknown>)[k] = next[k];
    summary.push({ field: FIELD_LABEL[k], previous: show(k, before[k], prev, "prev"), next: show(k, next[k], null, "next") });
  }
  return { changes, summary };
}
export const fieldLabel = (k: keyof ActivityInput) => FIELD_LABEL[k];

/** Nilai formulir dari input (dipakai validasi di store/service). */
export const formFromInput = (i: ActivityInput, farmerName = ""): ActivityFormValues => ({
  farmerId: i.farmerId, farmerName, type: i.type, date: i.date, startTime: i.startTime, endTime: i.endTime, title: i.title, description: i.description,
  provinceName: i.provinceName, regencyName: i.regencyName, landParcelId: i.landParcelId ?? "", businessUnitId: i.businessUnitId ?? "", commodityId: i.commodityId ?? "", cycleId: i.cycleId ?? "",
  lat: i.coordinates ? String(i.coordinates.lat) : "", lng: i.coordinates ? String(i.coordinates.lng) : "", accuracyM: i.coordinates?.accuracyM != null ? String(i.coordinates.accuracyM) : "",
  outcome: i.outcome, followUp: i.followUp,
});
