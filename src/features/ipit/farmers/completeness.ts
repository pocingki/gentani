import type { Farmer } from "./types";

export type CompletenessItem = { key: string; label: string; required: boolean; filled: boolean };

/** Kelengkapan data dihitung dari isi record. Hanya menghitung apa yang benar-benar ada. */
export function completenessItems(f: Farmer): CompletenessItem[] {
  const has = (s: string | null | undefined) => !!s && s.trim().length > 0;
  return [
    { key: "identity", label: "Identitas dasar", required: true, filled: has(f.fullName) && has(f.birthDate) && has(f.phone) },
    { key: "address", label: "Alamat", required: true, filled: has(f.address.provinceName) && has(f.address.regencyName) && has(f.address.districtName) && has(f.address.villageName) && has(f.address.address) },
    { key: "sectors", label: "Sektor usaha", required: true, filled: f.sectors.length > 0 },
    { key: "consent", label: "Persetujuan tercatat", required: true, filled: !!f.consent?.given },
    { key: "companion", label: "Pendamping aktif", required: true, filled: f.activeCompanion !== null },
    { key: "email", label: "Email", required: false, filled: has(f.email) },
    { key: "occupation", label: "Pekerjaan", required: false, filled: has(f.occupation) },
    { key: "postal", label: "Kode pos", required: false, filled: has(f.address.postalCode) },
    { key: "evidence", label: "Bukti persetujuan", required: false, filled: !!f.consent?.evidence },
    { key: "verified", label: "Verifikasi data", required: false, filled: f.verificationStatus === "terverifikasi" },
  ];
}

export function completenessPercent(f: Farmer): number {
  const items = completenessItems(f);
  return Math.round((items.filter((i) => i.filled).length / items.length) * 100);
}
