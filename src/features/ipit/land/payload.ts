import { USAGE_LABEL, TENURE_LABEL } from "./labels";
import type { LandFormValues, LandParcel, LandUpdateInput } from "./types";

export function formFromParcel(p: LandParcel): LandFormValues {
  return {
    farmerId: p.farmerId, farmerName: p.farmerName, name: p.name,
    provinceName: p.location.provinceName, regencyName: p.location.regencyName, districtName: p.location.districtName, villageName: p.location.villageName, detail: p.location.detail,
    usages: p.usages, mainUsage: p.mainUsage ?? "", commodity: p.commodity, tenure: p.tenure, tenureNote: p.tenureNote,
    hasFormalTitle: p.hasFormalTitle === true ? "ya" : p.hasFormalTitle === false ? "tidak" : "", accessConditions: p.accessConditions, notes: p.notes,
  };
}

const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Hanya kolom yang berubah dikirim; ringkasan untuk ditampilkan sebelum menyimpan. */
export function diffLand(o: LandParcel, v: LandFormValues): { input: LandUpdateInput["changes"]; summary: { field: string; previous: string; next: string }[] } {
  const input: LandUpdateInput["changes"] = {};
  const summary: { field: string; previous: string; next: string }[] = [];
  const add = (field: string, previous: string, next: string) => summary.push({ field, previous: previous || "—", next: next || "—" });
  if (v.name.trim() !== o.name) { input.name = v.name.trim(); add("Nama lahan", o.name, v.name.trim()); }
  const loc = { provinceName: v.provinceName.trim(), regencyName: v.regencyName.trim(), districtName: v.districtName.trim(), villageName: v.villageName.trim(), detail: v.detail.trim() };
  const lo = o.location;
  if (loc.provinceName !== lo.provinceName || loc.regencyName !== lo.regencyName || loc.districtName !== lo.districtName || loc.villageName !== lo.villageName || loc.detail !== lo.detail) {
    input.location = loc;
    add("Lokasi", [lo.villageName, lo.districtName, lo.regencyName, lo.provinceName].filter(Boolean).join(", "), [loc.villageName, loc.districtName, loc.regencyName, loc.provinceName].filter(Boolean).join(", "));
  }
  const main = v.usages.length ? (v.mainUsage && v.usages.includes(v.mainUsage) ? v.mainUsage : v.usages[0]) : null;
  if (!same(v.usages, o.usages) || main !== o.mainUsage) {
    input.usages = v.usages; input.mainUsage = main;
    add("Penggunaan lahan", o.usages.map((u) => USAGE_LABEL[u]).join(", "), v.usages.map((u) => USAGE_LABEL[u]).join(", "));
  }
  if (v.commodity.trim() !== o.commodity) { input.commodity = v.commodity.trim(); add("Komoditas", o.commodity, v.commodity.trim()); }
  if (v.tenure && (v.tenure !== o.tenure || v.tenureNote.trim() !== o.tenureNote)) {
    input.tenure = v.tenure; input.tenureNote = v.tenureNote.trim();
    add("Status penguasaan", TENURE_LABEL[o.tenure] + (o.tenureNote ? ` (${o.tenureNote})` : ""), TENURE_LABEL[v.tenure] + (v.tenureNote.trim() ? ` (${v.tenureNote.trim()})` : ""));
  }
  const title = v.hasFormalTitle === "ya" ? true : v.hasFormalTitle === "tidak" ? false : null;
  if (title !== o.hasFormalTitle) { input.hasFormalTitle = title; add("Hak formal (sertifikat)", o.hasFormalTitle === null ? "" : o.hasFormalTitle ? "Ada" : "Tidak ada", title === null ? "" : title ? "Ada" : "Tidak ada"); }
  if (v.accessConditions.trim() !== o.accessConditions) { input.accessConditions = v.accessConditions.trim(); add("Kondisi akses", o.accessConditions, v.accessConditions.trim()); }
  if (v.notes.trim() !== o.notes) { input.notes = v.notes.trim(); add("Catatan", o.notes, v.notes.trim()); }
  return { input, summary };
}
