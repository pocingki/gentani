/**
 * Pemeriksaan otomatis pendaftaran pemuda (keputusan pemilik program 2026-12-04) — TANPA AI, semua di server sendiri:
 *  - aturan NIK: struktur, NIK ↔ tanggal lahir/jenis kelamin; isian asal-asalan; email bentrok (backend)
 *  - kualitas foto KTP & foto profil: buram, gelap/terang, silau, resolusi (image-quality.ts)
 *  - isi foto KTP dibaca OCR lokal (Tesseract di server): benar KTP? NIK sama dengan isian? (ktp-text.ts)
 * Hasil: "reject" hanya untuk aturan pasti (NIK mustahil); masalah yang dapat diperbaiki → "revise" (minta perbaikan otomatis);
 * keraguan → "manual" (antrean admin). Tidak ada persetujuan otomatis: "pass" tetap menunggu keputusan admin.
 */
import type { RevisableField } from "./registration-review";

export type CheckSeverity = "hard" | "fix" | "review" | "ok";
export type CheckSource = "nik" | "data" | "image" | "ocr";
export type CheckFinding = {
  code: string;
  severity: CheckSeverity;
  source: CheckSource;
  /** Kalimat untuk pendaftar/admin. Tidak memuat NIK lengkap. */
  message: string;
  fields: RevisableField[];
};
export type CheckOutcome = "pass" | "revise" | "reject" | "manual";

/** Kode wilayah provinsi pada NIK (Kemendagri), termasuk kode provinsi pemekaran Papua. */
const PROVINCE_CODES = new Set(["11", "12", "13", "14", "15", "16", "17", "18", "19", "21", "31", "32", "33", "34", "35", "36", "51", "52", "53", "61", "62", "63", "64", "65", "71", "72", "73", "74", "75", "76", "81", "82", "91", "92", "93", "94", "95", "96", "97"]);

export type ParsedNik =
  | { ok: true; provinceCode: string; regencyCode: string; districtCode: string; day: number; month: number; yy: number; gender: "L" | "P" }
  | { ok: false; reason: string };

/** NIK 16 digit: PPKKCC DDMMYY SSSS. Tanggal lahir perempuan ditambah 40. */
export function parseNik(raw: string): ParsedNik {
  const nik = raw.trim();
  if (!/^\d{16}$/.test(nik)) return { ok: false, reason: "NIK harus 16 digit angka." };
  const p = nik.slice(0, 2), k = nik.slice(2, 4), c = nik.slice(4, 6);
  if (!PROVINCE_CODES.has(p)) return { ok: false, reason: "Kode provinsi pada NIK tidak dikenal." };
  if (k === "00" || c === "00") return { ok: false, reason: "Kode kabupaten/kecamatan pada NIK tidak valid." };
  let day = Number(nik.slice(6, 8)); const month = Number(nik.slice(8, 10)); const yy = Number(nik.slice(10, 12));
  const gender: "L" | "P" = day > 40 ? "P" : "L"; if (day > 40) day -= 40;
  if (month < 1 || month > 12) return { ok: false, reason: "Bulan lahir pada NIK tidak valid." };
  const maxDay = [31, yy % 4 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  if (day < 1 || day > maxDay) return { ok: false, reason: "Tanggal lahir pada NIK tidak valid." };
  if (nik.slice(12) === "0000") return { ok: false, reason: "Nomor urut pada NIK tidak valid." };
  return { ok: true, provinceCode: p, regencyCode: p + k, districtCode: p + k + c, day, month, yy, gender };
}

const PLACEHOLDERS = new Set(["test", "tes", "testing", "coba", "asdf", "asd", "qwerty", "abc", "abcd", "xxx", "aaa", "dummy", "contoh", "lorem ipsum", "-", ".", "n/a", "na", "nama", "alamat"]);
/** Isian tampak asal-asalan (data uji / tombol acak). Konservatif: hanya pola yang jelas. */
export function looksPlaceholder(value: string, needsLetters: boolean): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return false;
  if (PLACEHOLDERS.has(v)) return true;
  if (/^(.)\1{2,}$/.test(v.replace(/\s/g, ""))) return true;
  if (needsLetters && !/[a-z]{2,}/.test(v)) return true;
  if (v.length < 25 && /(asdf|qwer|zxcv|hjkl|jkl;)/.test(v)) return true;
  return false;
}

type ProfileLike = { fullName: string; birthPlace: string; birthDate: string; gender: string; address: string; institution: string; motivation: string };

/** Aturan pasti dari isian (tanpa melihat foto). */
export function deterministicFindings(nik: string, p: ProfileLike): CheckFinding[] {
  const out: CheckFinding[] = [];
  const parsed = parseNik(nik);
  if (!parsed.ok) {
    out.push({ code: "NIK_INVALID", severity: "hard", source: "nik", message: `NIK tidak valid: ${parsed.reason}`, fields: [] });
  } else {
    const [y, m, dd] = p.birthDate.split("-").map(Number);
    if (y === undefined || m !== parsed.month || dd !== parsed.day || y % 100 !== parsed.yy)
      out.push({ code: "NIK_BIRTHDATE_MISMATCH", severity: "fix", source: "nik", message: "Tanggal lahir tidak sesuai dengan NIK. Periksa kembali tanggal lahir Anda sesuai KTP.", fields: ["birthDate"] });
    else out.push({ code: "NIK_BIRTHDATE_MATCH", severity: "ok", source: "nik", message: "Tanggal lahir sesuai dengan NIK.", fields: [] });
    if (p.gender !== parsed.gender)
      out.push({ code: "NIK_GENDER_MISMATCH", severity: "fix", source: "nik", message: "Jenis kelamin tidak sesuai dengan NIK. Periksa kembali jenis kelamin Anda sesuai KTP.", fields: ["gender"] });
  }
  const text: [keyof ProfileLike & RevisableField, string, boolean][] = [
    ["fullName", "Nama lengkap", true], ["birthPlace", "Tempat lahir", true], ["address", "Alamat", true], ["institution", "Nama institusi", true], ["motivation", "Motivasi", true],
  ];
  for (const [f, label, letters] of text) if (looksPlaceholder(p[f], letters))
    out.push({ code: "TEXT_PLACEHOLDER", severity: "fix", source: "data", message: `${label} tampak belum diisi dengan benar. Isi dengan data sebenarnya.`, fields: [f] });
  return out;
}

/** Temuan kualitas foto (dari image-quality.ts) → temuan pemeriksaan. */
export function imageFindings(field: "idPhoto" | "profilePhoto", issues: { code: string; severity: "fix" | "review"; message: string }[]): CheckFinding[] {
  if (!issues.length) return [{ code: field === "idPhoto" ? "KTP_QUALITY_OK" : "PROFILE_QUALITY_OK", severity: "ok", source: "image", message: field === "idPhoto" ? "Kualitas foto KTP baik." : "Kualitas foto profil baik.", fields: [] }];
  return issues.map((x) => ({ code: x.code, severity: x.severity, source: "image", message: x.message, fields: x.severity === "fix" ? [field] : [] }));
}

/** Batas putaran perbaikan otomatis. Setelahnya: masalah data pasti (NIK/isian) → tolak; masalah foto/bacaan OCR → admin. */
export const MAX_AUTO_REVISIONS = 3;

/**
 * Menentukan hasil dari temuan. `imageChecked`=false (foto tidak dapat dianalisis) → tidak ada "pass" ("manual": admin memeriksa foto).
 * `autoRevisions` = jumlah permintaan perbaikan otomatis sebelumnya.
 */
export function decideOutcome(findings: CheckFinding[], o: { imageChecked: boolean; autoRevisions: number }): { outcome: CheckOutcome; fields: RevisableField[]; reason: string } {
  const hard = findings.filter((f) => f.severity === "hard");
  if (hard.length) return { outcome: "reject", fields: [], reason: hard.map((f) => f.message).join(" ") };
  const fix = findings.filter((f) => f.severity === "fix");
  if (fix.length) {
    const fields = [...new Set(fix.flatMap((f) => f.fields))];
    if (o.autoRevisions >= MAX_AUTO_REVISIONS) {
      const det = fix.filter((f) => f.source !== "image" && f.source !== "ocr"); // bacaan foto bisa keliru → admin, bukan tolak
      if (det.length) return { outcome: "reject", fields: [], reason: `Data masih tidak sesuai setelah ${MAX_AUTO_REVISIONS} kali perbaikan: ${det.map((f) => f.message).join(" ")}` };
      return { outcome: "manual", fields, reason: `Masih ada ketidaksesuaian setelah ${MAX_AUTO_REVISIONS} kali perbaikan; diteruskan ke admin.` };
    }
    return { outcome: "revise", fields, reason: fix.map((f) => f.message).join("\n") };
  }
  if (findings.some((f) => f.severity === "review")) return { outcome: "manual", fields: [], reason: "Ada temuan yang perlu dicek admin." };
  if (!o.imageChecked) return { outcome: "manual", fields: [], reason: "Kualitas foto tidak dapat diperiksa otomatis; admin memeriksa manual." };
  return { outcome: "pass", fields: [], reason: "Lolos pemeriksaan otomatis; menunggu keputusan admin." };
}

export const OUTCOME_LABEL: Record<CheckOutcome, string> = {
  pass: "Lolos pemeriksaan otomatis",
  revise: "Diminta perbaikan otomatis",
  reject: "Ditolak otomatis",
  manual: "Perlu tinjauan admin",
};
