// Minimisasi data sebelum dikirim ke penyedia AI. NIK, nama, telepon, alamat petani TIDAK PERNAH dikirim.
const PATTERNS: [RegExp, string][] = [
  [/\b\d{16}\b/g, "[ID-DISEMBUNYIKAN]"],                         // NIK
  [/(?:\+62|62|0)8\d{7,11}\b/g, "[TELEPON-DISEMBUNYIKAN]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[EMAIL-DISEMBUNYIKAN]"],
  [/\b\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}\b/g, "[NOMOR-DISEMBUNYIKAN]"],
];
export function redactText(s: string): string { return PATTERNS.reduce((t, [re, to]) => t.replace(re, to), s); }

/** Menghapus metadata (EXIF/GPS/teks) dari JPEG dan PNG. Format lain dikembalikan apa adanya (PDF tidak dikirim ke AI). */
export function stripImageMetadata(b: Buffer, mime: string): Buffer {
  if (mime === "image/jpeg") {
    if (b[0] !== 0xff || b[1] !== 0xd8) return b;
    const out: Buffer[] = [b.subarray(0, 2)]; let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) { out.push(b.subarray(i)); break; }
      const m = b[i + 1]!;
      if (m === 0xda) { out.push(b.subarray(i)); break; }          // mulai data gambar
      const len = b.readUInt16BE(i + 2);
      const drop = m === 0xe1 || m === 0xed || m === 0xfe || (m >= 0xe2 && m <= 0xef && m !== 0xe2); // APP1(EXIF/XMP), APP13, komentar, APPn lain; pertahankan APP0/APP2(ICC)
      if (!drop) out.push(b.subarray(i, i + 2 + len));
      i += 2 + len;
    }
    return Buffer.concat(out);
  }
  if (mime === "image/png") {
    const sig = b.subarray(0, 8); const out: Buffer[] = [sig]; let i = 8;
    while (i + 12 <= b.length) {
      const len = b.readUInt32BE(i); const type = b.toString("ascii", i + 4, i + 8); const end = i + 12 + len;
      if (!["eXIf", "tEXt", "iTXt", "zTXt"].includes(type)) out.push(b.subarray(i, end));
      i = end;
    }
    return Buffer.concat(out);
  }
  return b;
}
