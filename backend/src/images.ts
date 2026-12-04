import { createRequire } from "node:module";
import { sha256 } from "./crypto";

export type Sniffed = { mime: "image/jpeg" | "image/png" | "application/pdf"; width: number | null; height: number | null };
/** Menentukan tipe dari magic bytes (bukan dari klaim klien) dan membaca dimensi gambar. null = tipe tidak didukung. */
/** Batas piksel (cegah bom dekompresi): 100 megapiksel. */
export const MAX_PIXELS = 100_000_000;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/**
 * Menentukan tipe dari magic bytes (bukan klaim klien), memvalidasi STRUKTUR dasar, dan membaca dimensi.
 * null = tipe tidak didukung ATAU berkas rusak/terpotong/tidak wajar. Ini pemeriksaan struktur, bukan dekode penuh.
 */
export function sniff(b: Buffer): Sniffed | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG)) {
    if (b.length < 33 || b.toString("latin1", 12, 16) !== "IHDR") return null;
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    if (w < 1 || h < 1 || w * h > MAX_PIXELS) return null;
    // chunk IEND wajib ada di ujung (12 byte terakhir: panjang 0 + "IEND" + CRC)
    if (b.length < 45 || b.toString("latin1", b.length - 8, b.length - 4) !== "IEND") return null;
    return { mime: "image/png", width: w, height: h };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    // JPEG harus berakhir dengan EOI (FFD9); abaikan padding nol di ujung
    let end = b.length; while (end > 2 && b[end - 1] === 0) end--;
    if (end < 4 || b[end - 2] !== 0xff || b[end - 1] !== 0xd9) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
        const height = b.readUInt16BE(i + 5), width = b.readUInt16BE(i + 7);
        if (width < 1 || height < 1 || width * height > MAX_PIXELS) return null;
        return { mime: "image/jpeg", height, width };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null; // tanpa segmen SOF → bukan JPEG yang dapat dibaca
  }
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") {
    return b.subarray(Math.max(0, b.length - 1024)).toString("latin1").includes("%%EOF") ? { mime: "application/pdf", width: null, height: null } : null;
  }
  return null;
}
/**
 * Waktu pemotretan (EXIF DateTimeOriginal) dari JPEG, "YYYY-MM-DDTHH:MM:SS" (waktu lokal perangkat, TANPA zona waktu), atau null bila tidak ada/rusak.
 * Metadata mudah hilang atau diubah; hasilnya hanya sinyal pendukung.
 */
export function exifCapturedAt(b: Buffer): string | null {
  try {
    if (!(b[0] === 0xff && b[1] === 0xd8)) return null;
    let i = 2;
    while (i + 4 < b.length) {
      if (b[i] !== 0xff) return null; const m = b[i + 1]!; if (m === 0xda || m === 0xd9) return null; const len = b.readUInt16BE(i + 2);
      if (m === 0xe1 && b.toString("latin1", i + 4, i + 10) === "Exif\0\0") {
        const t = i + 10, le = b.toString("latin1", t, t + 2) === "II"; const u16 = (o: number) => (le ? b.readUInt16LE(t + o) : b.readUInt16BE(t + o)); const u32 = (o: number) => (le ? b.readUInt32LE(t + o) : b.readUInt32BE(t + o));
        const find = (ifd: number, tag: number): number | null => { const n = u16(ifd); for (let k = 0; k < Math.min(n, 200); k++) { const e = ifd + 2 + k * 12; if (u16(e) === tag) return e; } return null; };
        const ptr = find(u32(4), 0x8769); const exifIfd = ptr === null ? null : u32(ptr + 8); if (exifIfd === null) return null;
        const e = find(exifIfd, 0x9003) ?? find(exifIfd, 0x9004); if (e === null) return null;
        const off = u32(e + 8); const str = b.toString("latin1", t + off, t + off + 19);
        const mm = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(str); if (!mm) return null;
        const iso = `${mm[1]}-${mm[2]}-${mm[3]}T${mm[4]}:${mm[5]}:${mm[6]}`; return Number.isNaN(Date.parse(iso)) ? null : iso;
      }
      i += 2 + len;
    }
  } catch { /* metadata rusak → dianggap tidak ada */ }
  return null;
}
export const fileHash = (b: Buffer) => sha256(b);

type Sharp = (input: Buffer) => { resize(w: number, h: number, o: { fit: string }): { greyscale(): { raw(): { toBuffer(): Promise<Buffer> } } } };
let sharpMod: Sharp | null | undefined;
async function loadSharp(): Promise<Sharp | null> {
  if (sharpMod !== undefined) return sharpMod;
  try { const m = await (new Function("n", "return import(n)") as (n: string) => Promise<{ default: Sharp }>)("sharp"); sharpMod = m.default; }
  catch { try { sharpMod = createRequire(import.meta.url)("sharp") as Sharp; } catch { sharpMod = null; } } // fallback CJS (menghormati NODE_PATH)
  return sharpMod;
}
/** Perceptual hash (dHash 64-bit, hex). null bila `sharp` tidak terpasang atau berkas bukan gambar yang dapat didekode. */
export async function perceptualHash(b: Buffer, mime: string): Promise<string | null> {
  if (!mime.startsWith("image/")) return null;
  const sharp = await loadSharp(); if (!sharp) return null;
  try {
    const px = await sharp(b).resize(9, 8, { fit: "fill" }).greyscale().raw().toBuffer();
    let bits = "";
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
    let hex = ""; for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return hex;
  } catch { return null; }
}
export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0; for (let i = 0; i < a.length; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}

// ---- Kompresi & analisis kualitas foto pendaftaran (tanpa AI; lihat src/features/ipit/image-quality.ts) ----
type SharpChain = {
  rotate(): SharpChain; resize(o: { width: number; height: number; fit: "inside"; withoutEnlargement: boolean }): SharpChain; greyscale(): SharpChain;
  jpeg(o: { quality: number; mozjpeg?: boolean }): SharpChain; raw(): SharpChain;
  toBuffer(): Promise<Buffer>; toBuffer(o: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }>;
};
const chain = async (b: Buffer) => { const s = await loadSharp(); return s ? (s as unknown as (i: Buffer, o: { limitInputPixels: number }) => SharpChain)(b, { limitInputPixels: MAX_PIXELS }) : null; };

/**
 * Foto (JPEG/PNG) diputar sesuai EXIF, diperkecil ke sisi terpanjang `longSide`, dan dikompres JPEG — metadata (EXIF/GPS) ikut terbuang.
 * PDF & kegagalan dekode → berkas asli. Tanpa `sharp` → berkas asli (tetap aman; hanya tidak dihemat).
 */
export async function compressPhoto(b: Buffer, mime: string, longSide: number, quality: number): Promise<{ data: Buffer; mime: string; compressed: boolean }> {
  if (mime !== "image/jpeg" && mime !== "image/png") return { data: b, mime, compressed: false };
  try {
    const c = await chain(b); if (!c) return { data: b, mime, compressed: false };
    const out = await c.rotate().resize({ width: longSide, height: longSide, fit: "inside", withoutEnlargement: true }).jpeg({ quality, mozjpeg: true }).toBuffer();
    return { data: out, mime: "image/jpeg", compressed: true };
  } catch { return { data: b, mime, compressed: false }; }
}

/** Piksel abu-abu hasil perkecilan + ukuran asli, untuk measureGray(). null = tidak dapat didekode / sharp tidak ada / bukan gambar. */
export async function grayForAnalysis(b: Buffer, mime: string, longSide: number): Promise<{ gray: Buffer; w: number; h: number; width: number; height: number } | null> {
  if (!mime.startsWith("image/")) return null;
  try {
    const c = await chain(b); if (!c) return null;
    const dims = sniff(b);
    const { data, info } = await c.rotate().resize({ width: longSide, height: longSide, fit: "inside", withoutEnlargement: true }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const rotated = dims?.width && dims.height && (info.width > info.height) !== (dims.width > dims.height);
    return { gray: data, w: info.width, h: info.height, width: (rotated ? dims!.height : dims?.width) ?? info.width, height: (rotated ? dims!.width : dims?.height) ?? info.height };
  } catch { return null; }
}

/** Sidik gambar halus (dHash 17×16 → 256 bit, hex) untuk mendeteksi foto KTP yang dipakai ulang (walau dikompres/diperkecil ulang). */
export async function fineHash(b: Buffer, mime: string): Promise<string | null> {
  if (!mime.startsWith("image/")) return null;
  try {
    const s = (await loadSharp()) as unknown as ((i: Buffer, o: { limitInputPixels: number }) => { rotate(): { resize(w: number, h: number, o: { fit: "fill" }): { greyscale(): { raw(): { toBuffer(): Promise<Buffer> } } } } }) | null;
    if (!s) return null;
    const px = await s(b, { limitInputPixels: MAX_PIXELS }).rotate().resize(17, 16, { fit: "fill" }).greyscale().raw().toBuffer();
    let hex = ""; let nib = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { nib = (nib << 1) | (px[y * 17 + x]! > px[y * 17 + x + 1]! ? 1 : 0); if (x % 4 === 3) { hex += nib.toString(16); nib = 0; } }
    return hex;
  } catch { return null; }
}
/** Batas beda bit (dari 256) agar dua foto KTP dianggap sama. Hanya ditandai ke admin (tidak menolak). */
export const FINE_HASH_DUP_MAX = 20;
