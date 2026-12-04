/**
 * Pemeriksaan kualitas foto TANPA AI (keputusan pemilik 2026-12-04): dihitung dari piksel abu-abu, di browser (canvas) dan di server (sharp).
 * Tidak ada data yang dikirim ke pihak ketiga. Fungsi di sini murni (tanpa DOM / sharp) supaya hasil browser dan server memakai rumus yang sama.
 *
 *  - ketajaman  = varians Laplacian (tepi huruf KTP tegas → tinggi; foto buram → rendah)
 *  - kecerahan  = rata-rata piksel (0–255); kontras = simpangan baku
 *  - silau      = porsi piksel nyaris putih (≥ 250)
 * Ambang awal di bawah KONSERVATIF; sesuaikan setelah melihat contoh foto nyata (nilai tampil di halaman admin).
 */

/** Sisi terpanjang gambar saat dianalisis (gambar diperkecil dulu agar ambang tidak bergantung resolusi kamera). */
export const ANALYSIS_LONG_SIDE = 1024;
/** Foto disimpan diperkecil ke sisi terpanjang ini & dikompres JPEG (hemat penyimpanan; cukup untuk membaca KTP). */
export const STORE_LONG_SIDE = 1600;
export const STORE_JPEG_QUALITY = 82;

export type ImageMetrics = { width: number; height: number; sharpness: number; brightness: number; contrast: number; glare: number };

/** gray = piksel abu-abu hasil perkecilan (lebar×tinggi); width/height = ukuran gambar yang disimpan/diunggah. */
export function measureGray(gray: ArrayLike<number>, w: number, h: number, width: number, height: number): ImageMetrics {
  const n = w * h;
  let sum = 0, sq = 0, glare = 0;
  for (let i = 0; i < n; i++) { const v = gray[i]!; sum += v; sq += v * v; if (v >= 250) glare++; }
  const mean = n ? sum / n : 0;
  const std = n ? Math.sqrt(Math.max(0, sq / n - mean * mean)) : 0;
  let ls = 0, lsq = 0, m = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const lap = gray[i - w]! + gray[i + w]! + gray[i - 1]! + gray[i + 1]! - 4 * gray[i]!;
    ls += lap; lsq += lap * lap; m++;
  }
  const lmean = m ? ls / m : 0;
  const sharpness = m ? lsq / m - lmean * lmean : 0;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { width, height, sharpness: r1(sharpness), brightness: r1(mean), contrast: r1(std), glare: Math.round((n ? glare / n : 0) * 1000) / 1000 };
}

/** Konversi RGBA (canvas) → abu-abu (BT.601), sama dengan greyscale sharp. */
export function rgbaToGray(rgba: ArrayLike<number>, n: number): Uint8Array {
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) g[i] = Math.round(0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!);
  return g;
}

export type QualityIssue = { code: string; severity: "fix" | "review"; message: string };

export const KTP_THRESHOLDS = { minShortSide: 480, blurFix: 30, blurReview: 70, darkMean: 50, brightMean: 230, glareFix: 0.2, glareReview: 0.08, minContrast: 18 };
export const PROFILE_THRESHOLDS = { minShortSide: 240, darkMean: 40 };

/** Masalah kualitas foto KTP. "fix" = pendaftar diminta mengunggah ulang; "review" = diteruskan ke admin. */
export function ktpQualityIssues(m: ImageMetrics): QualityIssue[] {
  const t = KTP_THRESHOLDS; const out: QualityIssue[] = [];
  if (Math.min(m.width, m.height) < t.minShortSide) out.push({ code: "KTP_TOO_SMALL", severity: "fix", message: "Foto KTP terlalu kecil/resolusinya rendah. Foto ulang KTP lebih dekat sehingga tulisan terbaca jelas." });
  const exposure = m.brightness < t.darkMean ? "dark" : m.brightness > t.brightMean ? "bright" : null;
  if (exposure === "dark") out.push({ code: "KTP_TOO_DARK", severity: "fix", message: "Foto KTP terlalu gelap. Foto ulang di tempat yang terang." });
  else if (exposure === "bright") out.push({ code: "KTP_TOO_BRIGHT", severity: "fix", message: "Foto KTP terlalu terang/pucat. Foto ulang tanpa cahaya berlebih." });
  if (m.glare >= t.glareFix) out.push({ code: "KTP_GLARE", severity: "fix", message: "Ada pantulan cahaya (silau) yang menutupi KTP. Foto ulang tanpa lampu kilat dan hindari pantulan." });
  else if (m.glare >= t.glareReview) out.push({ code: "KTP_GLARE_SOME", severity: "review", message: "Ada sedikit pantulan cahaya pada foto KTP; perlu dicek admin." });
  if (exposure) return out; // ketajaman/kontras tidak bermakna pada foto yang terlalu gelap/terang
  if (m.contrast < t.minContrast) out.push({ code: "KTP_LOW_CONTRAST", severity: "fix", message: "Foto KTP tampak kosong/pudar. Pastikan seluruh KTP terlihat jelas di foto." });
  else if (m.sharpness < t.blurFix) out.push({ code: "KTP_BLURRY", severity: "fix", message: "Foto KTP buram. Foto ulang dengan kamera diam dan fokus pada tulisan KTP." });
  else if (m.sharpness < t.blurReview) out.push({ code: "KTP_SOMEWHAT_BLURRY", severity: "review", message: "Foto KTP agak buram; perlu dicek admin." });
  return out;
}

/** Foto profil: hanya resolusi & kegelapan (foto wajah dengan latar kabur tetap wajar, jadi ketajaman tidak dinilai). */
export function profileQualityIssues(m: ImageMetrics): QualityIssue[] {
  const t = PROFILE_THRESHOLDS; const out: QualityIssue[] = [];
  if (Math.min(m.width, m.height) < t.minShortSide) out.push({ code: "PROFILE_TOO_SMALL", severity: "fix", message: "Foto profil terlalu kecil. Unggah foto wajah yang lebih besar dan jelas." });
  if (m.brightness < t.darkMean) out.push({ code: "PROFILE_TOO_DARK", severity: "fix", message: "Foto profil terlalu gelap. Unggah foto wajah yang terang dan jelas." });
  return out;
}

/** Ukuran perkecilan untuk analisis/penyimpanan (tidak memperbesar). */
export function fitInside(w: number, h: number, longSide: number): { w: number; h: number } {
  const s = Math.min(1, longSide / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}
