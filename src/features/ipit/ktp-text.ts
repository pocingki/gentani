/**
 * Membaca hasil OCR foto KTP (keputusan pemilik 2026-12-05): OCR berjalan LOKAL di server (Tesseract), tidak ada data yang dikirim ke pihak lain.
 * Fungsi di sini murni: dari teks hasil OCR → kata kunci khas KTP + kandidat NIK, lalu temuan pemeriksaan.
 * OCR bisa salah baca (foto miring, latar bermotif), jadi hasil yang ragu diteruskan ke admin, bukan ditolak.
 */
import type { CheckFinding } from "./registration-checks";

/** Kata khas KTP-el (tanpa spasi/tanda baca, huruf besar). Satu entri = satu kata kunci; variannya dipisah "|". */
export const KTP_KEYWORDS = [
  "PROVINSI", "KABUPATEN|KOTA", "NAMA", "TEMPAT|TGLLAHIR|LAHIR", "JENISKELAMIN|KELAMIN", "GOLDARAH|DARAH", "ALAMAT", "RTRW", "KELDESA|DESA",
  "KECAMATAN", "AGAMA", "STATUSPERKAWINAN|PERKAWINAN", "PEKERJAAN", "KEWARGANEGARAAN|WARGANEGARA", "BERLAKUHINGGA|BERLAKU", "SEUMURHIDUP",
] as const;

/** Huruf yang sering tertukar dengan angka oleh OCR (hanya dipakai di potongan yang sebagian besar angka). */
const DIGIT_FIX: Record<string, string> = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", "|": "1", "!": "1", i: "1", Z: "2", z: "2", S: "5", s: "5", B: "8", G: "6", b: "6", T: "7", g: "9", q: "9" };

export type KtpText = { keywords: string[]; nikCandidates: string[]; nikLine: boolean };

export function parseKtpText(text: string): KtpText {
  const flat = text.toUpperCase().replace(/[^A-Z]/g, "");
  const keywords = KTP_KEYWORDS.filter((k) => k.split("|").some((v) => flat.includes(v))).map((k) => k.split("|")[0]!);
  const cands = new Map<string, boolean>(); // nik → berasal dari baris berlabel NIK
  for (const line of text.split(/\r?\n/)) {
    const hasLabel = /N\s*[I1l|]\s*K/i.test(line);
    // potongan berisi angka (boleh diselingi spasi / huruf mirip angka), panjang ≥ 14 karakter
    for (const m of line.matchAll(/[0-9OoDQIl|!iZzSsBGbTgq][0-9OoDQIl|!iZzSsBGbTgq\s.\-]{13,30}/g)) {
      const raw = m[0].replace(/[\s.\-]/g, "");
      const digitsOnly = raw.replace(/[^0-9]/g, "").length;
      if (digitsOnly < raw.length * 0.7) continue; // kebanyakan huruf → bukan NIK (mis. "BANDUNG")
      const fixed = [...raw].map((c) => DIGIT_FIX[c] ?? c).join("");
      for (const nik of fixed.match(/\d{16}/g) ?? []) cands.set(nik, (cands.get(nik) ?? false) || hasLabel);
    }
  }
  const nikCandidates = [...cands.entries()].sort((a, b) => Number(b[1]) - Number(a[1])).map(([n]) => n);
  return { keywords, nikCandidates, nikLine: [...cands.values()].some(Boolean) };
}

/** Skor untuk memilih hasil terbaik di antara beberapa percobaan OCR (rotasi / hitam-putih). */
export const ktpTextScore = (t: KtpText) => t.keywords.length + (t.nikCandidates.length ? 5 : 0) + (t.nikLine ? 2 : 0);
/** Cukup yakin sudah terbaca: berhenti mencoba variasi lain. */
export const ktpTextGood = (t: KtpText) => t.nikCandidates.length > 0 && t.keywords.length >= 2;

export function digitDiff(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}

/** Beda digit sampai batas ini dianggap mungkin salah baca OCR → admin. Di atasnya → NIK memang berbeda. */
export const NIK_NEAR_MAX_DIFF = 3;
/** Minimal kata khas KTP agar foto dianggap KTP (bila NIK tidak terbaca). */
export const KTP_MIN_KEYWORDS = 3;

/** Temuan dari bacaan OCR. reading=null → OCR tidak dapat dijalankan (diteruskan ke admin). */
export function ocrFindings(formNik: string, reading: KtpText | null): CheckFinding[] {
  const f = (code: string, severity: CheckFinding["severity"], message: string, fix = false): CheckFinding => ({ code, severity, source: "ocr", message, fields: fix ? ["idPhoto"] : [] });
  if (!reading) return [f("KTP_OCR_UNAVAILABLE", "review", "Tulisan pada foto KTP tidak dapat dibaca otomatis; perlu dicek admin.")];
  const nik = formNik.trim();
  const exact = reading.nikCandidates.includes(nik);
  const near = reading.nikCandidates.find((c) => digitDiff(c, nik) <= NIK_NEAR_MAX_DIFF);
  const isKtp = reading.keywords.length >= KTP_MIN_KEYWORDS || (reading.nikCandidates.length > 0 && reading.keywords.length >= 1);
  if (!isKtp && !exact)
    return [f("KTP_NOT_DETECTED", "fix", "Foto yang diunggah tidak terlihat seperti KTP. Unggah foto KTP Anda: seluruh kartu terlihat, posisi tegak, dan tulisan terbaca.", true)];
  if (exact) return [f("KTP_NIK_MATCH", "ok", "NIK pada foto KTP sama dengan NIK yang diisi.")];
  if (near) return [f("KTP_NIK_NEAR", "review", `NIK pada foto KTP terbaca berbeda ${digitDiff(near, nik)} digit dari isian (mungkin salah baca); perlu dicek admin.`)];
  if (reading.nikCandidates.length)
    return [f("KTP_NIK_MISMATCH", "fix", "NIK pada foto KTP tidak sama dengan NIK yang Anda isi. Unggah foto KTP milik Anda sendiri.", true)];
  return [f("KTP_NIK_UNREADABLE", "review", "Foto terlihat seperti KTP, tetapi NIK tidak terbaca otomatis; perlu dicek admin.")];
}
