"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { CameraCapture, type CapturedPhoto } from "../activity/CameraCapture";
import { photoCategories, photoConfig } from "@/config/land";
import { validatePhotoFile } from "@/features/ipit/land/validation";
import type { LocalPhoto } from "@/features/ipit/land/offline/types";
import type { PhotoCategory } from "@/features/ipit/land/types";

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `ph-${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * Dokumentasi foto. Foto hanya ada di memori halaman (dan antrean IndexedDB saat survei) — tidak pernah di
 * localStorage/sessionStorage. Waktu/lokasi adalah klaim perangkat, bukan bukti keaslian.
 */
export function PhotoCapture({ photos, onChange, disabled }: {
  photos: LocalPhoto[]; onChange: (p: LocalPhoto[]) => void;
  /** Tidak dipakai lagi: lokasi foto diambil kamera aplikasi saat jepret. Dipertahankan agar pemanggil tetap kompatibel. */
  position?: { lat: number; lng: number; accuracyM: number | null } | null; disabled?: boolean;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const urls = useRef(new Map<string, string>());
  const previews = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of photos) {
      let u = urls.current.get(p.id);
      if (!u) { u = URL.createObjectURL(p.blob); urls.current.set(p.id, u); }
      m.set(p.id, u);
    }
    for (const [id, u] of urls.current) if (!m.has(id)) { URL.revokeObjectURL(u); urls.current.delete(id); }
    return m;
  }, [photos]);
  useEffect(() => { const map = urls.current; return () => { for (const u of map.values()) URL.revokeObjectURL(u); map.clear(); }; }, []);

  /** Hanya jepretan kamera aplikasi (tanpa galeri); titik GPS & waktu diambil saat jepret. */
  function pick(category: PhotoCategory, shot: CapturedPhoto): string | null {
    const fileName = `foto-lahan-${category}-${shot.capture.capturedAt.replace(/[:.]/g, "-")}.jpg`;
    const err = validatePhotoFile(new File([shot.blob], fileName, { type: "image/jpeg" }));
    if (err) { setErrors((e) => ({ ...e, [category]: err })); return err; }
    setErrors((e) => { const { [category]: _x, ...rest } = e; void _x; return rest; });
    const prev = category === "pendukung" ? null : photos.find((p) => p.category === category);
    const next: LocalPhoto = {
      id: newId(), category, description: prev?.description ?? "", fileName, mimeType: "image/jpeg", sizeBytes: shot.blob.size,
      capturedAt: shot.capture.capturedAt, location: { lat: shot.capture.lat, lng: shot.capture.lng, accuracyM: shot.capture.accuracyM },
      blob: shot.blob, uploadStatus: "lokal", source: "camera",
    };
    onChange([...photos.filter((p) => p.id !== prev?.id), next]);
    return null;
  }
  const remove = (id: string) => onChange(photos.filter((p) => p.id !== id));
  const describe = (id: string, description: string) => onChange(photos.map((p) => (p.id === id ? { ...p, description } : p)));
  const main = photoCategories.filter((c) => c[0] !== "pendukung");
  const extra = photos.filter((p) => p.category === "pendukung");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Ambil minimal {photoConfig.targetCount} foto dari sudut berbeda di sekitar batas lahan bila memungkinkan — foto diambil langsung dengan kamera aplikasi (bukan galeri), lengkap dengan titik GPS dan waktu jepret. Minimal 1 foto kamera menjadi syarat reward pengukuran lahan.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {main.map(([cat, label]) => {
          const ph = photos.find((p) => p.category === cat);
          return <Slot key={cat} cat={cat as PhotoCategory} label={label} ph={ph} url={ph ? previews.get(ph.id) : undefined} err={errors[cat]} disabled={disabled} onPick={pick} onRemove={remove} onDescribe={describe} />;
        })}
      </div>
      <div>
        <h4 className="text-sm font-semibold text-forest">Foto pendukung tambahan</h4>
        <ul className="mt-2 grid gap-3 sm:grid-cols-3">
          {extra.map((ph) => (
            <li key={ph.id}><Slot cat="pendukung" label={ph.fileName} ph={ph} url={previews.get(ph.id)} disabled={disabled} onPick={pick} onRemove={remove} onDescribe={describe} /></li>
          ))}
        </ul>
        <div className="mt-2" data-testid="photo-camera-pendukung"><CameraCapture disabled={disabled} onCapture={(p) => pick("pendukung", p)} /></div>
        {errors.pendukung && <p role="alert" className="mt-1 text-sm text-[#a1301f]">{errors.pendukung}</p>}
      </div>
    </div>
  );
}

function Slot({ cat, label, ph, url, err, disabled, onPick, onRemove, onDescribe }: {
  cat: PhotoCategory; label: string; ph?: LocalPhoto; url?: string; err?: string; disabled?: boolean;
  onPick: (c: PhotoCategory, p: CapturedPhoto) => string | null; onRemove: (id: string) => void; onDescribe: (id: string, d: string) => void;
}) {
  return (
    <div className="rounded-xl border border-mist p-3">
      <p className="text-sm font-semibold">{label}</p>
      {ph && url ? (
        <div className="mt-2 space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`Pratinjau ${label}`} className="h-32 w-full rounded-lg object-cover" />
          <p className="truncate text-xs text-muted" title={ph.fileName}>{ph.fileName} · {(ph.sizeBytes / 1024).toFixed(0)} KB</p>
          <input aria-label={`Keterangan ${label}`} className="w-full rounded-lg border border-[#7d8d82] px-3 py-2 text-sm" placeholder="Keterangan (opsional)" value={ph.description} disabled={disabled} onChange={(e) => onDescribe(ph.id, e.target.value)} />
          <div className="flex gap-2">
            <button type="button" disabled={disabled} onClick={() => onRemove(ph.id)} aria-label={`Hapus ${label}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#a1301f] px-3 text-xs font-semibold text-[#a1301f] hover:bg-[#a1301f] hover:text-white"><Trash2 aria-hidden className="size-3.5" /> Hapus</button>
          </div>
        </div>
      ) : (
        <div className="mt-2" data-testid={`photo-camera-${cat}`}><CameraCapture disabled={disabled} onCapture={(p) => onPick(cat, p)} /></div>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-[#a1301f]">{err}</p>}
    </div>
  );
}
