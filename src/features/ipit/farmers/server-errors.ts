import type { FieldErrors } from "@/features/ipit/types";

/** Kunci galat server (POST /ipit/farmers) → isian formulir pendaftaran petani. */
const SERVER_TO_FORM: Record<string, string> = {
  "consent.givenOn": "consentDate",
  "consent.method": "consentMethod",
  "consent.methodNote": "consentMethodNote",
};

/**
 * Memisahkan galat isian dari server: yang punya isian di formulir ditampilkan di isian itu; sisanya (mis. consent.noticeVersion —
 * versi teks persetujuan tidak cocok dengan server) WAJIB tampil di pesan utama, bukan hanya "Catatan persetujuan belum valid".
 */
export function splitFarmerServerErrors(fieldErrors: FieldErrors | undefined, formKeys: readonly string[]): { fields: FieldErrors; extra: string[] } {
  const fields: FieldErrors = {}; const extra: string[] = [];
  for (const [k, msg] of Object.entries(fieldErrors ?? {})) {
    const key = SERVER_TO_FORM[k] ?? k;
    if (formKeys.includes(key)) fields[key] = msg; else extra.push(msg);
  }
  return { fields, extra };
}
