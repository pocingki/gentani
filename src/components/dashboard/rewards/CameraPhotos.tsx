"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { ContributionPhoto } from "@/features/ipit/review/types";
import { reviewService } from "@/services/ipit/review/review.service";
import { FieldError } from "@/components/ui/form";
import { CameraCapture, type CapturedPhoto } from "../activity/CameraCapture";

export type LocalCameraPhoto = CapturedPhoto & { id: string; url: string };
type Target = "farmers" | "business-units";
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
const MAX = 8;

/**
 * Foto kamera aplikasi yang masih di perangkat (wizard, sebelum data dibuat di server). Tidak ada pilihan galeri/berkas.
 * Foto ini syarat reward kontribusi pendamping (pendaftaran petani / unit usaha).
 */
export function LocalCameraPhotos({ photos, onChange, error, what }: { photos: LocalCameraPhoto[]; onChange: (p: LocalCameraPhoto[]) => void; error?: string; what: string }) {
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-labelledby="cam-photos-title" className="space-y-3 rounded-xl border border-mist p-4" data-testid="camera-photos">
      <h3 id="cam-photos-title" className="font-display text-lg font-bold text-forest">Foto {what} (wajib)</h3>
      <p className="text-sm text-muted">Ambil minimal 1 foto langsung dengan kamera aplikasi saat di lapangan — foto dari galeri tidak diterima. Foto ini menjadi bukti dan syarat reward pendamping.</p>
      <CameraCapture disabled={photos.length >= MAX} onCapture={(p) => { onChange([...photos, { ...p, id: crypto.randomUUID(), url: URL.createObjectURL(p.blob) }]); return null; }} />
      {error && <FieldError>{error}</FieldError>}
      <Thumbs items={photos.map((p) => ({ id: p.id, url: p.url, at: p.capture.capturedAt }))} onRemove={(id) => { const x = photos.find((p) => p.id === id); if (x) URL.revokeObjectURL(x.url); onChange(photos.filter((p) => p.id !== id)); }} />
    </section>
  );
}

/** Unggah foto lokal setelah data dibuat; mengembalikan jumlah yang gagal (dapat diulang dari halaman detail). */
export async function uploadLocalPhotos(target: Target, id: string, photos: LocalCameraPhoto[]): Promise<number> {
  let failed = 0;
  for (const p of photos) { const r = await reviewService.uploadContributionPhoto(target, id, { clientId: p.id, blob: p.blob, capture: p.capture }); if (r.kind !== "ok") failed++; }
  return failed;
}

/** Foto kamera di halaman detail petani / unit usaha: daftar dari server + tambah langsung dengan kamera aplikasi. */
export function ContributionPhotoManager({ target, id, canAdd, what }: { target: Target; id: string; canAdd: boolean; what: string }) {
  const [items, setItems] = useState<ContributionPhoto[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let off = false;
    reviewService.contributionPhotos(target, id).then(async (r) => {
      if (off) return;
      if (r.kind !== "ok") { setLoadErr("Foto tidak dapat dimuat."); setItems([]); return; }
      setItems(r.data.items);
      const next: Record<string, string> = {};
      for (const p of r.data.items) if (!p.purged) { const u = await reviewService.contributionPhotoBlob(p.url); if (u) next[p.id] = u; }
      if (!off) setUrls((old) => { Object.values(old).forEach((u) => URL.revokeObjectURL(u)); return next; });
    });
    return () => { off = true; };
  }, [target, id, tick]);
  useEffect(() => () => setUrls((old) => { Object.values(old).forEach((u) => URL.revokeObjectURL(u)); return {}; }), []);
  return (
    <section aria-labelledby={`photos-${id}`} className="space-y-3 rounded-xl border border-mist bg-white p-5" data-testid="contribution-photos">
      <h2 id={`photos-${id}`} className="font-display text-lg font-bold text-forest">Foto {what}</h2>
      <p className="text-sm text-muted">Foto diambil langsung dengan kamera aplikasi (bukan galeri), lengkap dengan titik GPS dan waktu jepret. Minimal 1 foto menjadi syarat reward pendamping.</p>
      {loadErr && <p role="alert" className="text-sm text-[#7d2217]">{loadErr}</p>}
      {items === null ? <p role="status" className="text-sm text-muted">Memuat foto…</p> : items.length === 0
        ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-[#8a5a00]" data-testid="no-photos">Belum ada foto kamera. Reward pendamping belum dapat diproses.</p>
        : <Thumbs items={items.map((p) => ({ id: p.id, url: urls[p.id] ?? null, at: p.capturedAt, gps: `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, purged: p.purged }))} />}
      {canAdd && (items?.length ?? 0) < MAX && (
        <CameraCapture onCapture={async (p) => {
          const r = await reviewService.uploadContributionPhoto(target, id, { clientId: crypto.randomUUID(), blob: p.blob, capture: p.capture });
          if (r.kind === "ok") { setTick((t) => t + 1); return null; }
          return r.kind === "rejected" || r.kind === "error" ? r.message : r.kind === "forbidden" ? "Anda bukan pendamping aktif petani ini." : "Foto gagal diunggah.";
        }} />
      )}
    </section>
  );
}

function Thumbs({ items, onRemove }: { items: { id: string; url: string | null; at: string; gps?: string; purged?: boolean }[]; onRemove?: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="camera-photo-list">
      {items.map((p) => (
        <li key={p.id} className="space-y-1 text-xs" data-testid="camera-photo-item">
          {p.url
            // URL objek lokal (blob:) — next/image tidak berlaku.
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={p.url} alt={`Foto ${when(p.at)}`} className="aspect-square w-full rounded-lg object-cover" />
            : <span className="flex aspect-square w-full items-center justify-center rounded-lg bg-paper text-muted">{p.purged ? "Dihapus (retensi)" : "…"}</span>}
          <span className="block text-muted">{when(p.at)}{p.gps ? ` · ${p.gps}` : ""}</span>
          {onRemove && <button type="button" onClick={() => onRemove(p.id)} className="inline-flex items-center gap-1 font-semibold text-[#a1301f] hover:underline"><Trash2 aria-hidden className="size-3.5" /> Hapus</button>}
        </li>
      ))}
    </ul>
  );
}
