import { CONSENT_TEXT_VERSION } from "@/config/farmers";
import type { FarmerCreateInput, FarmerFormValues, FarmerUpdateInput, Farmer } from "./types";

const orNull = (s: string) => (s.trim() === "" ? null : s.trim());

/** Mengubah state form menjadi permintaan pendaftaran. Hanya dipanggil setelah validasi lolos. */
export function buildCreateInput(v: FarmerFormValues, duplicateReason?: string): FarmerCreateInput {
  if (!v.gender || !v.mainSector || !v.consentMethod) throw new Error("Form belum valid");
  const { provinceId, provinceName, regencyId, regencyName, districtId, districtName, villageId, villageName, address, postalCode } = v;
  return {
    fullName: v.fullName.trim(), nik: v.nik.trim(), birthDate: v.birthDate, gender: v.gender,
    phone: v.phone.trim(), email: orNull(v.email), occupation: orNull(v.occupation),
    address: { provinceId, provinceName: provinceName.trim(), regencyId, regencyName: regencyName.trim(), districtId, districtName: districtName.trim(), villageId, villageName: villageName.trim(), address: address.trim(), postalCode: postalCode.trim() },
    sectors: v.sectors, mainSector: v.mainSector,
    consent: { informed: v.consentInformed, given: v.consentGiven, consentDate: v.consentDate, method: v.consentMethod, methodNote: v.consentMethod === "lainnya" ? orNull(v.consentMethodNote) : null, textVersion: CONSENT_TEXT_VERSION },
    ...(duplicateReason ? { duplicateReview: { acknowledged: true as const, reason: duplicateReason.trim() } } : {}),
  };
}

/** Nilai awal form ubah dari record yang ada. NIK sengaja dikosongkan (tidak tersedia di klien). */
export function formFromFarmer(f: Farmer): FarmerFormValues {
  return {
    fullName: f.fullName, nik: "", birthDate: f.birthDate, gender: f.gender, phone: f.phone, email: f.email ?? "", occupation: f.occupation ?? "",
    ...f.address, postalCode: f.address.postalCode ?? "",
    consentInformed: !!f.consent?.informed, consentGiven: !!f.consent?.given, consentDate: f.consent?.consentDate ?? "",
    consentMethod: f.consent?.method ?? "", consentMethodNote: f.consent?.methodNote ?? "",
    sectors: f.sectors, mainSector: f.mainSector ?? "",
  };
}

const FIELD_LABEL: Record<string, string> = {
  fullName: "Nama lengkap", birthDate: "Tanggal lahir", gender: "Jenis kelamin", phone: "Telepon", email: "Email",
  occupation: "Pekerjaan", address: "Alamat", sectors: "Sektor usaha", mainSector: "Sektor utama",
};

/** Hanya field yang berubah; kosong = tidak ada perubahan. */
export function diffFarmer(original: Farmer, v: FarmerFormValues): { input: FarmerUpdateInput["changes"]; summary: { field: string; previous: string; next: string }[] } {
  const changes: FarmerUpdateInput["changes"] = {};
  const summary: { field: string; previous: string; next: string }[] = [];
  const add = (key: keyof FarmerUpdateInput["changes"], prev: string, next: string) => summary.push({ field: FIELD_LABEL[key], previous: prev || "—", next: next || "—" });
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  if (v.fullName.trim() !== original.fullName) { changes.fullName = v.fullName.trim(); add("fullName", original.fullName, v.fullName.trim()); }
  if (v.birthDate !== original.birthDate) { changes.birthDate = v.birthDate; add("birthDate", original.birthDate, v.birthDate); }
  if (v.gender && v.gender !== original.gender) { changes.gender = v.gender; add("gender", original.gender, v.gender); }
  if (v.phone.trim() !== original.phone) { changes.phone = v.phone.trim(); add("phone", original.phone, v.phone.trim()); }
  if (orNull(v.email) !== original.email) { changes.email = orNull(v.email); add("email", original.email ?? "", v.email.trim()); }
  if (orNull(v.occupation) !== original.occupation) { changes.occupation = orNull(v.occupation); add("occupation", original.occupation ?? "", v.occupation.trim()); }
  const addr = { provinceId: v.provinceId, provinceName: v.provinceName.trim(), regencyId: v.regencyId, regencyName: v.regencyName.trim(), districtId: v.districtId, districtName: v.districtName.trim(), villageId: v.villageId, villageName: v.villageName.trim(), address: v.address.trim(), postalCode: v.postalCode.trim() };
  if (!same(addr, { ...original.address, postalCode: original.address.postalCode ?? "" })) {
    changes.address = addr;
    add("address", `${original.address.villageName}, ${original.address.districtName}, ${original.address.regencyName}, ${original.address.provinceName}`, `${addr.villageName}, ${addr.districtName}, ${addr.regencyName}, ${addr.provinceName}`);
  }
  if (!same([...v.sectors].sort(), [...original.sectors].sort())) { changes.sectors = v.sectors; add("sectors", original.sectors.join(", "), v.sectors.join(", ")); }
  if (v.mainSector && v.mainSector !== original.mainSector) { changes.mainSector = v.mainSector; add("mainSector", original.mainSector ?? "", v.mainSector); }
  return { input: changes, summary };
}
