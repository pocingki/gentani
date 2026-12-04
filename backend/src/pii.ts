// Enkripsi field identitas petani di basis data (lapisan aplikasi, di atas enkripsi volume).
// Field terenkripsi: NIK (nik_enc), telepon (phone), alamat (address), email, detail alamat (address_extra: kecamatan/desa/kode pos/ID wilayah). AAD mengikat ciphertext ke kolom + id baris.
// TIDAK dienkripsi (alasan fungsional, didokumentasikan sebagai risiko sisa): full_name (pencarian LIKE), birth_date (cek duplikat),
// province/regency (cakupan RBAC). Lindungi dengan enkripsi volume (VOLUME_ENCRYPTION_ATTESTED).
import type { Config } from "./config";
import { KeyRing } from "./keys";

export const ENCRYPTED_FARMER_FIELDS = ["nik_enc", "phone", "address", "email", "address_extra"] as const;
export type EncField = (typeof ENCRYPTED_FARMER_FIELDS)[number];
const aad = (field: EncField, farmerId: string) => `farmers.${field}:${farmerId}`;

export function encFarmerField(cfg: Pick<Config, "keyring">, field: EncField, farmerId: string, plain: string | null): string | null {
  return plain === null || plain === "" ? null : cfg.keyring.encryptField(plain, aad(field, farmerId));
}
export function decFarmerField(cfg: Pick<Config, "keyring">, field: EncField, farmerId: string, stored: string | null): string | null {
  return stored === null ? null : cfg.keyring.decryptField(stored, aad(field, farmerId));
}
/** Status enkripsi nilai tersimpan ("v2:<kid>" | "v1" | "plain"). */
export const storedKid = (v: string | null) => (v === null ? null : KeyRing.fieldKid(v));
