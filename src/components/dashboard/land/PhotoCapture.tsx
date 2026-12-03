"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, RefreshCw, Trash2 } from "lucide-react";
import { photoCategories, photoConfig } from "@/config/land";
import { validatePhotoFile } from "@/features/ipit/land/validation";
import type { LocalPhoto } from "@/features/ipit/land/offline/types";
import type { PhotoCategory } from "@/features/ipit/land/types";

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `ph-${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * Dokumentasi foto. Foto hanya ada di memori halaman (dan antrean IndexedDB saat survei) — tidak pernah di
 * localStorage/sessionStorage. Waktu/lokasi adalah klaim perangkat, bukan bukti keaslian.
 */
export function PhotoCapture({ photos, onChange, position, disabled }: {
  photos: LocalPhoto[]; onChange: (p: LocalPhoto[]) => void;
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

  function pick(category: PhotoCategory, file: File | undefined) {
    if (!file) return;
    const err = validatePhotoFile(file);
    if (err) return setErrors((e) => ({ ...e, [category]: err }));
    setErrors((e) => { const { [category]: _x, ...rest } = e; void _x; return rest; });
    const prev = category === "pendukung" ? null : photos.find((p) => p.category === category);
    const next: LocalPhoto = {
      id: newId(), category, description: prev?.description ?? "", fileName: file.name, mimeType: file.type, sizeBytes: file.size,
      capturedAt: new Date().toISOString(), location: position ? { lat: position.lat, lng: position.lng, accuracyM: position.accuracyM } : null,
      blob: file, uploadStatus: "lokal",
    };
    onChange([...photos.filter((p) => p.id !== prev?.id), next]);
  }
  const remove = (id: string) => onChange(photos.filter((p) => p.id !== id));
  const describe = (id: string, description: string) => onChange(photos.map((p) => (p.id === id ? { ...p, description } : p)));
  const main = photoCategories.filter((c) => c[0] !== "pendukung");
  const extra = photos.filter((p) => p.category === "pendukung");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Ambil minimal {photoConfig.targetCount} foto dari sudut berbeda di sekitar batas lahan bila memungkinkan (JPG/PNG, maks {photoConfig.maxSizeMB} MB). Waktu dan lokasi pada foto hanyalah catatan dari perangkat, bukan bukti keaslian.</p>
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
        <label className={`mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-leaf px-4 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white ${disabled ? "pointer-events-none opacity-50" : ""}`}>
          <Camera aria-hidden className="size-4" /> Tambah foto pendukung
          <input type="file" accept={photoConfig.accept.join(",")} capture="environment" className="sr-only" data-testid="photo-input-pendukung" disabled={disabled}
            onChange={(e) => { pick("pendukung", e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {errors.pendukung && <p role="alert" className="mt-1 text-sm text-[#a1301f]">{errors.pendukung}</p>}
      </div>
    </div>
  );
}

function Slot({ cat, label, ph, url, err, disabled, onPick, onRemove, onDescribe }: {
  cat: PhotoCategory; label: string; ph?: LocalPhoto; url?: string; err?: string; disabled?: boolean;
  onPick: (c: PhotoCategory, f: File | undefined) => void; onRemove: (id: string) => void; onDescribe: (id: string, d: string) => void;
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
            {cat !== "pendukung" && (
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-leaf px-3 text-xs font-semibold text-leaf hover:bg-leaf hover:text-white">
                <RefreshCw aria-hidden className="size-3.5" /> Ganti
                <input type="file" accept={photoConfig.accept.join(",")} capture="environment" className="sr-only" disabled={disabled} onChange={(e) => { onPick(cat, e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
            <button type="button" disabled={disabled} onClick={() => onRemove(ph.id)} aria-label={`Hapus ${label}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#a1301f] px-3 text-xs font-semibold text-[#a1301f] hover:bg-[#a1301f] hover:text-white"><Trash2 aria-hidden className="size-3.5" /> Hapus</button>
          </div>
        </div>
      ) : (
        <label className={`mt-2 flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#7d8d82] text-sm text-muted hover:border-leaf hover:text-leaf ${disabled ? "pointer-events-none opacity-50" : ""}`}>
          <Camera aria-hidden className="size-5" /> Ambil atau pilih foto
          <input type="file" accept={photoConfig.accept.join(",")} capture="environment" className="sr-only" data-testid={`photo-input-${cat}`} disabled={disabled} onChange={(e) => { onPick(cat, e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-[#a1301f]">{err}</p>}
    </div>
  );
}
