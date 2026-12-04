// OCR foto KTP secara LOKAL (Tesseract via tesseract.js + data bahasa Indonesia yang dibundel di node_modules) — tanpa internet, tanpa pihak ketiga.
// Beberapa percobaan: tegak → diputar 90/270/180 (foto miring tanpa EXIF) → hitam-putih; berhenti begitu NIK & kata khas KTP terbaca.
// Worker dibuat per pemeriksaan lalu dihentikan (tidak menahan proses), dibatasi OCR_MAX_CONCURRENT agar CPU/RAM VPS aman.
import { createRequire } from "node:module";
import { ktpTextGood, ktpTextScore, parseKtpText, type KtpText } from "@/features/ipit/ktp-text";
import { MAX_PIXELS } from "./images";

const OCR_MAX_CONCURRENT = 2;
const OCR_WIDTH = 1600;
let running = 0; const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= OCR_MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

type Worker = { setParameters(p: Record<string, string>): Promise<unknown>; recognize(b: Buffer): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> };
type Tess = { createWorker(lang: string, oem: number, o: Record<string, unknown>): Promise<Worker> };
let lib: { tess: Tess; lang: { code: string; langPath: string } } | null | undefined;
function load() {
  if (lib !== undefined) return lib;
  try {
    const req = createRequire(import.meta.url);
    lib = { tess: req("tesseract.js") as Tess, lang: req("@tesseract.js-data/ind") as { code: string; langPath: string } };
  } catch { lib = null; }
  return lib;
}

/** Varian gambar untuk dicoba berurutan. */
type Sharp = typeof import("sharp").default;
async function variant(sharp: Sharp, b: Buffer, angle: number, binarize: boolean): Promise<Buffer> {
  let s = sharp(b, { limitInputPixels: MAX_PIXELS }).rotate();
  if (angle) s = sharp(await s.toBuffer(), { limitInputPixels: MAX_PIXELS }).rotate(angle);
  s = s.resize({ width: OCR_WIDTH, height: OCR_WIDTH, fit: "inside" }).greyscale().normalize();
  if (binarize) s = s.sharpen().threshold(150);
  return s.png().toBuffer();
}

/** Teks KTP yang terbaca, atau null bila OCR tidak dapat dijalankan (pustaka tidak ada / gambar rusak / galat). */
export async function readKtp(b: Buffer): Promise<KtpText | null> {
  const l = load(); if (!l) return null;
  return slot(async () => {
    let w: Worker | null = null;
    try {
      const sharp = (await import("sharp")).default; // dependensi opsional: tanpa sharp → catch → null (admin memeriksa)
      w = await l.tess.createWorker(l.lang.code, 1, { langPath: l.lang.langPath, gzip: true, cacheMethod: "none" });
      await w.setParameters({ tessedit_pageseg_mode: "11" }); // SPARSE_TEXT: tulisan tersebar di kartu
      let best: KtpText | null = null;
      for (const [angle, bin] of [[0, false], [0, true], [90, false], [270, false], [180, false]] as const) {
        if (best && ktpTextScore(best) >= 3 && angle !== 0) break; // kartu sudah terbaca tegak; rotasi tidak perlu
        const t = parseKtpText((await w.recognize(await variant(sharp, b, angle, bin))).data.text);
        if (!best || ktpTextScore(t) > ktpTextScore(best)) best = t;
        if (ktpTextGood(best)) break;
      }
      return best;
    } catch (e) {
      console.error("[ocr]", (e as Error).message);
      return null;
    } finally { await w?.terminate().catch(() => undefined); }
  });
}
