"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Printer, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { Gate, useReview } from "../review/shared";
import { ActionResult, btn } from "../shared/actions";
import { blobToDataUri, membershipService } from "@/services/ipit/account/membership.service";
import type { MemberCard } from "@/features/ipit/account/membership";
import { cardFileName } from "@/features/ipit/account/membership";
import type { ReviewResult } from "@/features/ipit/review/types";
import { KTA_H, KTA_W, KtaBack, KtaFront } from "./KtaSvg";

/** Kartu Tanda Anggota GENTANI di halaman Profil. Setiap akun adalah anggota; nomor & QR dari server. */
export function MemberCardPanel() {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const { result, reload } = useReview(() => membershipService.myCard(origin), [origin]);
  return (
    <section aria-labelledby="kta-h" className="rounded-xl border border-mist bg-white p-6">
      <h2 id="kta-h" className="font-display text-lg font-bold text-forest">Kartu Tanda Anggota (KTA)</h2>
      <p className="mt-1 text-sm text-muted">Setiap akun IPIT adalah anggota GENTANI. Nomor anggota bersifat tetap; kode QR di belakang kartu dapat dipindai untuk memeriksa keanggotaan.</p>
      <div className="mt-4"><Gate result={result} subject="KTA" onRetry={reload}>{(c) => <Body card={c} reload={reload} />}</Gate></div>
    </section>
  );
}

function useDataUri(load: () => Promise<string | null>, key: string) {
  const [got, setGot] = useState<{ key: string; v: string | null } | null>(null);
  useEffect(() => { let live = true; load().then((v) => { if (live) setGot({ key, v }); }).catch(() => undefined); return () => { live = false; }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got?.key === key ? got.v : null;
}
const loadLogo = async () => { const r = await fetch("/images/logo.jpeg"); return r.ok ? blobToDataUri(await r.blob()) : null; };

function Body({ card, reload }: { card: MemberCard; reload: () => void }) {
  const toast = useToast();
  const logo = useDataUri(loadLogo, "logo");
  const photo = useDataUri(() => (card.photo ? membershipService.photoDataUri() : Promise.resolve(null)), card.photo?.id ?? "none");
  const front = useRef<SVGSVGElement>(null); const back = useRef<SVGSVGElement>(null); const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const ready = !!logo && (!card.photo || !!photo);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (!/^image\/(jpeg|png)$/.test(f.type)) { setR({ kind: "rejected", code: "VALIDATION", message: "Foto harus berformat JPG atau PNG." }); return; }
    setBusy("photo"); setR(null);
    const res = await membershipService.uploadPhoto(await shrink(f), "foto-kta.jpg");
    setBusy(null); setR(res);
    if (res.kind === "ok") { toast.push("Foto KTA diperbarui."); reload(); }
  }
  async function removePhoto() {
    setBusy("delete"); setR(null); const res = await membershipService.deletePhoto(); setBusy(null); setR(res);
    if (res.kind === "ok") { toast.push("Foto KTA dihapus. Kartu menampilkan inisial nama."); reload(); }
  }
  async function download(side: "depan" | "belakang") {
    const el = side === "depan" ? front.current : back.current; if (!el) return;
    setBusy(side);
    try { const blob = await svgToPng(el, 2); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = cardFileName(card.memberNumber, side); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
    catch { setR({ kind: "error", message: "Gambar KTA gagal dibuat di perangkat ini. Coba peramban lain." }); }
    finally { setBusy(null); }
  }
  function print() {
    if (!front.current || !back.current) return;
    if (!printCards([front.current, back.current], card.memberNumber)) setR({ kind: "error", message: "Jendela cetak diblokir peramban. Izinkan pop-up untuk situs ini lalu coba lagi." });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <figure className="m-0"><div className="overflow-hidden rounded-2xl shadow-[0_12px_30px_rgba(23,37,29,0.14)]"><KtaFront ref={front} card={card} logo={logo} photo={photo} /></div><figcaption className="mt-2 text-center text-xs text-muted">Depan</figcaption></figure>
        <figure className="m-0"><div className="overflow-hidden rounded-2xl shadow-[0_12px_30px_rgba(23,37,29,0.14)]"><KtaBack ref={back} card={card} logo={logo} /></div><figcaption className="mt-2 text-center text-xs text-muted">Belakang</figcaption></figure>
      </div>
      {card.status !== "aktif" && <p role="status" className="rounded-lg bg-[#fbefd5] px-4 py-3 text-sm text-[#6b4700]">Status keanggotaan: {card.status === "nonaktif" ? "nonaktif" : "menunggu aktivasi"}. Pemindaian QR akan menampilkan status ini.</p>}
      <div className="flex flex-wrap gap-3">
        <input ref={file} type="file" accept="image/jpeg,image/png" className="sr-only" id="kta-photo" onChange={pick} aria-describedby="kta-photo-hint" />
        <button type="button" className={btn.primary} disabled={!!busy} onClick={() => file.current?.click()}><ImagePlus aria-hidden className="size-4" />{busy === "photo" ? "Mengunggah…" : card.photo ? "Ganti foto" : "Unggah foto"}</button>
        {card.photo && <button type="button" className={btn.danger} disabled={!!busy} onClick={removePhoto}><Trash2 aria-hidden className="size-4" />{busy === "delete" ? "Menghapus…" : "Hapus foto"}</button>}
        <button type="button" className={btn.outline} disabled={!!busy || !ready} onClick={() => download("depan")}><Download aria-hidden className="size-4" />{busy === "depan" ? "Menyiapkan…" : "Unduh depan (PNG)"}</button>
        <button type="button" className={btn.outline} disabled={!!busy || !ready} onClick={() => download("belakang")}><Download aria-hidden className="size-4" />{busy === "belakang" ? "Menyiapkan…" : "Unduh belakang (PNG)"}</button>
        <button type="button" className={btn.outline} disabled={!!busy || !ready} onClick={print}><Printer aria-hidden className="size-4" />Cetak</button>
      </div>
      <p id="kta-photo-hint" className="text-xs text-muted">Foto dari galeri atau kamera (JPG/PNG), wajah terlihat jelas, latar polos. Foto hanya dapat dilihat oleh Anda dan disimpan terenkripsi. Cetak memakai ukuran kartu 85,6 × 54 mm.</p>
      <ActionResult r={r} />
    </div>
  );
}

/** Foto besar diperkecil di perangkat (sisi terpanjang 1600 px) agar unggahan ringan; orientasi EXIF dihormati. */
async function shrink(f: File): Promise<Blob> {
  if (f.size <= 1.5 * 1024 * 1024 || typeof createImageBitmap !== "function") return f;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
    return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", 0.88));
  } catch { return f; }
}

const serialize = (el: SVGSVGElement) => {
  const c = el.cloneNode(true) as SVGSVGElement; c.removeAttribute("class"); c.setAttribute("width", String(KTA_W)); c.setAttribute("height", String(KTA_H));
  return new XMLSerializer().serializeToString(c);
};
/** SVG kartu → PNG (skala 2 = 1712 × 1080 px, ±500 dpi pada ukuran kartu). */
async function svgToPng(el: SVGSVGElement, scale: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([serialize(el)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image(); img.decoding = "sync";
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("svg")); img.src = url; });
    const cv = document.createElement("canvas"); cv.width = KTA_W * scale; cv.height = KTA_H * scale;
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
/** Jendela cetak berisi dua halaman seukuran kartu (85,6 × 54 mm). false bila pop-up diblokir. */
function printCards(els: SVGSVGElement[], memberNumber: string): boolean {
  const w = window.open("", "_blank", "width=900,height=700"); if (!w) return false;
  const doc = w.document;
  doc.title = `KTA ${memberNumber.replace(/[^A-Za-z0-9-]/g, "")}`; doc.documentElement.lang = "id";
  const style = doc.createElement("style");
  style.textContent = "@page{size:85.6mm 54mm;margin:0}html,body{margin:0;padding:0}.p{width:85.6mm;height:54mm;page-break-after:always;break-after:page}.p:last-child{page-break-after:auto;break-after:auto}svg{width:85.6mm;height:54mm;display:block}@media screen{body{background:#e6ebe2;padding:16px}.p{margin:0 auto 16px;box-shadow:0 4px 12px rgba(0,0,0,.15)}}";
  doc.head.appendChild(style);
  for (const el of els) {
    const c = doc.importNode(el, true) as SVGSVGElement; c.removeAttribute("class");
    const p = doc.createElement("div"); p.className = "p"; p.appendChild(c); doc.body.appendChild(p);
  }
  w.focus(); setTimeout(() => w.print(), 300);
  return true;
}
