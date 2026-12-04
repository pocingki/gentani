/**
 * Pemeriksaan otomatis pendaftaran pemuda (keputusan pemilik program 2026-12-04):
 *  - Lapis 1 (deterministik, tanpa AI): struktur NIK, NIK ↔ tanggal lahir/jenis kelamin, isian asal-asalan.
 *  - Lapis 2 (AI, hanya bila pendaftar menyetujui): AI MEMBACA foto KTP & menilai foto profil; PERBANDINGAN dilakukan di sini (kode),
 *    bukan oleh AI, supaya aturannya pasti dan dapat diuji.
 * Hasil: "reject" hanya untuk aturan pasti (NIK mustahil); masalah yang dapat diperbaiki → "revise" (minta perbaikan otomatis);
 * keraguan / AI gagal → "manual" (antrean admin). Tidak ada persetujuan otomatis: "pass" tetap menunggu keputusan admin.
 */
import type { RevisableField } from "./registration-review";

export type CheckSeverity = "hard" | "fix" | "review" | "ok";
export type CheckSource = "nik" | "data" | "ai";
export type CheckFinding = {
  code: string;
  severity: CheckSeverity;
  source: CheckSource;
  /** Kalimat untuk pendaftar/admin. Tidak memuat NIK lengkap. */
  message: string;
  fields: RevisableField[];
  /** Keyakinan AI (0–1) untuk temuan dari AI. */
  confidence?: number;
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

/** Normalisasi nama untuk dibandingkan: huruf besar, tanpa gelar di belakang koma, tanpa tanda baca. */
export function normalizeName(s: string): string {
  return s.toUpperCase().split(",")[0]!.replace(/[^A-Z\s]/g, " ").replace(/\s+/g, " ").trim();
}
function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!; dp[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = dp[j]!; dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return dp[b.length]!;
}
/** "match" | "partial" (mis. nama disingkat / urutan beda) | "mismatch". */
export function compareNames(form: string, ktp: string): "match" | "partial" | "mismatch" {
  const a = normalizeName(form), b = normalizeName(ktp);
  if (!a || !b) return "mismatch";
  if (a === b) return "match";
  const sim = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  if (sim >= 0.85) return "match";
  const ta = new Set(a.split(" ")), tb = new Set(b.split(" "));
  const shared = [...ta].filter((t) => tb.has(t)).length;
  if (shared >= 1 && (shared === ta.size || shared === tb.size)) return "partial";
  return sim >= 0.6 ? "partial" : "mismatch";
}
/** Jumlah posisi digit yang berbeda (NIK dari KTP vs isian). */
export function digitDiff(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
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

/** Lapis 1: aturan pasti tanpa AI. */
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

/** Keluaran AI (lihat skema `registration` di backend). Nilai kosong "" = tidak terbaca. */
export type KtpReading = {
  idPhoto: {
    documentType: "ktp-elektronik" | "ktp-digital" | "dokumen-identitas-lain" | "bukan-dokumen-identitas" | "tidak-dapat-dinilai";
    legibility: "jelas" | "sebagian-terbaca" | "tidak-terbaca";
    nik: string; fullName: string; birthPlace: string; birthDate: string; gender: "L" | "P" | "";
    editingSigns: "tidak-ada" | "ada-indikasi" | "tidak-dapat-dinilai";
    notes: string[];
    confidence: number;
  };
  profilePhoto: { kind: "foto-wajah-orang" | "bukan-foto-wajah" | "dokumen" | "tidak-dapat-dinilai"; notes: string; confidence: number };
};

/** Temuan AI dengan keyakinan di bawah ambang ini TIDAK memicu permintaan perbaikan otomatis; diteruskan ke admin. */
export const AI_MIN_CONFIDENCE = 0.75;

/** Lapis 2: bandingkan bacaan AI dengan isian formulir. */
export function aiFindings(nik: string, p: ProfileLike, r: KtpReading): CheckFinding[] {
  const out: CheckFinding[] = []; const k = r.idPhoto; const conf = k.confidence;
  const ai = (code: string, severity: CheckSeverity, message: string, fields: RevisableField[], c = conf): CheckFinding =>
    ({ code, severity: severity === "fix" && c < AI_MIN_CONFIDENCE ? "review" : severity, source: "ai", message, fields, confidence: c });

  if (k.documentType === "bukan-dokumen-identitas" || k.documentType === "dokumen-identitas-lain")
    out.push(ai("KTP_NOT_KTP", "fix", "Berkas foto identitas bukan foto KTP. Unggah foto KTP Anda.", ["idPhoto"]));
  else if (k.documentType === "tidak-dapat-dinilai" || k.legibility === "tidak-terbaca")
    out.push(ai("KTP_UNREADABLE", "fix", "Foto KTP tidak dapat dibaca (buram, gelap, terpotong, atau silau). Unggah ulang foto KTP yang jelas dan utuh.", ["idPhoto"]));
  else {
    out.push(ai("KTP_DETECTED", "ok", k.documentType === "ktp-digital" ? "Terdeteksi KTP digital." : "Terdeteksi foto KTP.", []));
    // NIK
    const readNik = k.nik.replace(/\D/g, "");
    if (readNik.length !== 16) out.push(ai("KTP_NIK_UNREADABLE", "review", "NIK pada foto KTP tidak terbaca utuh; perlu dicek admin.", []));
    else if (readNik === nik.trim()) out.push(ai("KTP_NIK_MATCH", "ok", "NIK pada KTP sama dengan isian.", []));
    else if (digitDiff(readNik, nik.trim()) === 1) out.push(ai("KTP_NIK_NEAR", "review", "NIK pada KTP berbeda 1 digit dari isian (mungkin salah baca); perlu dicek admin.", []));
    else out.push(ai("KTP_NIK_MISMATCH", "fix", "NIK pada foto KTP tidak sama dengan NIK yang Anda isi. Unggah foto KTP milik Anda sendiri.", ["idPhoto"]));
    // Nama
    if (!k.fullName.trim()) out.push(ai("KTP_NAME_UNREADABLE", "review", "Nama pada KTP tidak terbaca; perlu dicek admin.", []));
    else {
      const c = compareNames(p.fullName, k.fullName);
      if (c === "match") out.push(ai("KTP_NAME_MATCH", "ok", "Nama pada KTP sesuai isian.", []));
      else if (c === "partial") out.push(ai("KTP_NAME_PARTIAL", "review", "Nama pada KTP hanya sebagian sama dengan isian (mis. disingkat); perlu dicek admin.", []));
      else out.push(ai("KTP_NAME_MISMATCH", "fix", "Nama lengkap tidak sama dengan nama di KTP. Tulis nama sesuai KTP, atau unggah KTP milik Anda sendiri.", ["fullName", "idPhoto"]));
    }
    // Tanggal lahir & jenis kelamin (pembanding kedua selain NIK)
    if (/^\d{4}-\d{2}-\d{2}$/.test(k.birthDate)) {
      if (k.birthDate === p.birthDate) out.push(ai("KTP_BIRTHDATE_MATCH", "ok", "Tanggal lahir pada KTP sesuai isian.", []));
      else out.push(ai("KTP_BIRTHDATE_MISMATCH", "fix", "Tanggal lahir tidak sama dengan tanggal lahir di KTP. Periksa kembali sesuai KTP.", ["birthDate"]));
    }
    if (k.gender && k.gender !== p.gender) out.push(ai("KTP_GENDER_MISMATCH", "fix", "Jenis kelamin tidak sama dengan yang tertulis di KTP.", ["gender"]));
    if (k.legibility === "sebagian-terbaca") out.push(ai("KTP_PARTIAL", "review", "Sebagian isi KTP kurang jelas; perlu dicek admin.", []));
    if (k.editingSigns === "ada-indikasi") out.push(ai("KTP_EDITING_SIGNS", "review", "Ada indikasi foto KTP disunting; perlu dicek admin.", []));
  }
  // Foto profil: hanya jenis foto (BUKAN pencocokan wajah dengan KTP).
  const pp = r.profilePhoto;
  if (pp.kind === "foto-wajah-orang") out.push(ai("PROFILE_OK", "ok", "Foto profil berupa foto wajah.", [], pp.confidence));
  else if (pp.kind === "tidak-dapat-dinilai") out.push(ai("PROFILE_UNCLEAR", "review", "Foto profil tidak dapat dinilai; perlu dicek admin.", [], pp.confidence));
  else out.push(ai("PROFILE_NOT_FACE", "fix", "Foto profil harus berupa foto wajah Anda yang jelas (bukan KTP, logo, atau gambar lain).", ["profilePhoto"], pp.confidence));
  return out;
}

/** Batas putaran perbaikan otomatis. Setelahnya: masalah data pasti (NIK) → tolak; masalah dari bacaan AI → admin. */
export const MAX_AUTO_REVISIONS = 3;

/**
 * Menentukan hasil dari temuan. `aiRan`=false → tidak ada "pass" (tanpa AI, admin tetap memeriksa KTP: "manual").
 * `autoRevisions` = jumlah permintaan perbaikan otomatis sebelumnya.
 */
export function decideOutcome(findings: CheckFinding[], o: { aiRan: boolean; autoRevisions: number }): { outcome: CheckOutcome; fields: RevisableField[]; reason: string } {
  const hard = findings.filter((f) => f.severity === "hard");
  if (hard.length) return { outcome: "reject", fields: [], reason: hard.map((f) => f.message).join(" ") };
  const fix = findings.filter((f) => f.severity === "fix");
  if (fix.length) {
    const fields = [...new Set(fix.flatMap((f) => f.fields))];
    if (o.autoRevisions >= MAX_AUTO_REVISIONS) {
      const det = fix.filter((f) => f.source !== "ai");
      if (det.length) return { outcome: "reject", fields: [], reason: `Data masih tidak sesuai setelah ${MAX_AUTO_REVISIONS} kali perbaikan: ${det.map((f) => f.message).join(" ")}` };
      return { outcome: "manual", fields, reason: `Masih ada ketidaksesuaian setelah ${MAX_AUTO_REVISIONS} kali perbaikan; diteruskan ke admin.` };
    }
    return { outcome: "revise", fields, reason: fix.map((f) => f.message).join("\n") };
  }
  if (findings.some((f) => f.severity === "review")) return { outcome: "manual", fields: [], reason: "Ada temuan yang perlu dicek admin." };
  if (!o.aiRan) return { outcome: "manual", fields: [], reason: "Pemeriksaan foto KTP otomatis tidak dijalankan; admin memeriksa manual." };
  return { outcome: "pass", fields: [], reason: "Lolos pemeriksaan otomatis; menunggu keputusan admin." };
}

export const OUTCOME_LABEL: Record<CheckOutcome, string> = {
  pass: "Lolos pemeriksaan otomatis",
  revise: "Diminta perbaikan otomatis",
  reject: "Ditolak otomatis",
  manual: "Perlu tinjauan admin",
};
