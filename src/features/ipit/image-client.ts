/**
 * Di browser: foto diperkecil & dikompres sebelum diunggah (hemat kuota pendaftar & penyimpanan), lalu kualitasnya diperiksa dengan rumus
 * yang sama dengan server (image-quality.ts). Hasil di sini hanya umpan balik cepat; server tetap memeriksa ulang.
 * Bila browser tidak dapat membaca gambar (mis. format khusus), berkas asli dipakai dan pemeriksaan diserahkan ke server.
 */
import { ANALYSIS_LONG_SIDE, STORE_JPEG_QUALITY, STORE_LONG_SIDE, fitInside, ktpQualityIssues, measureGray, profileQualityIssues, rgbaToGray, type QualityIssue } from "./image-quality";

export type PreparedImage = { file: File; issues: QualityIssue[] };

function draw(bmp: ImageBitmap, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d"); if (!ctx) throw new Error("canvas");
  ctx.imageSmoothingQuality = "high"; ctx.drawImage(bmp, 0, 0, w, h);
  return c;
}

export async function prepareImage(file: File, field: string): Promise<PreparedImage> {
  if (!(file.type === "image/jpeg" || file.type === "image/png") || typeof createImageBitmap !== "function") return { file, issues: [] };
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return { file, issues: [] }; }
  try {
    const st = fitInside(bmp.width, bmp.height, STORE_LONG_SIDE);
    const blob = await new Promise<Blob | null>((res) => draw(bmp, st.w, st.h).toBlob(res, "image/jpeg", STORE_JPEG_QUALITY / 100));
    const out = blob && blob.size < file.size ? new File([blob], file.name.replace(/\.(png|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified }) : file;
    let issues: QualityIssue[] = [];
    if (field === "idPhoto" || field === "profilePhoto") {
      const an = fitInside(bmp.width, bmp.height, ANALYSIS_LONG_SIDE);
      const px = draw(bmp, an.w, an.h).getContext("2d")!.getImageData(0, 0, an.w, an.h).data;
      const m = measureGray(rgbaToGray(px, an.w * an.h), an.w, an.h, st.w, st.h);
      issues = field === "idPhoto" ? ktpQualityIssues(m) : profileQualityIssues(m);
    }
    return { file: out, issues };
  } catch { return { file, issues: [] }; }
  finally { bmp.close(); }
}

/** Pesan untuk pendaftar bila foto perlu diganti (hanya masalah "fix"; masalah ringan diserahkan ke admin). */
export const blockingMessage = (issues: QualityIssue[]) => issues.filter((i) => i.severity === "fix").map((i) => i.message).join(" ") || null;
