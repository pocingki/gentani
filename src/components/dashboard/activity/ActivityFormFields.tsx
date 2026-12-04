"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Trash2 } from "lucide-react";
import { ALLOWED_EXT_LABEL, ALLOWED_MIME, DESCRIPTION_MAX, MAX_ATTACHMENTS, activityTypes, getActivityType } from "@/config/activity";
import { visibleRelations, relationNeed } from "@/features/ipit/activity/rules";
import type { ActivityFormValues } from "@/features/ipit/activity/types";
import { gpsAccuracyWarning } from "@/features/ipit/activity/validation";
import { todayIso } from "@/features/ipit/business/validation";
import type { BusinessUnit } from "@/features/ipit/business/types";
import type { FieldErrors } from "@/features/ipit/types";
import { businessService } from "@/services/ipit/business";
import { landService } from "@/services/ipit/land";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";

export type SetField = <K extends keyof ActivityFormValues>(key: K, value: ActivityFormValues[K]) => void;
type P = { values: ActivityFormValues; errors: FieldErrors; set: SetField };
const grouped = () => { const m = new Map<string, typeof activityTypes>(); for (const t of activityTypes) m.set(t.group, [...(m.get(t.group) ?? []), t]); return [...m]; };

export function IdentityFields({ values: v, errors: e, set }: P) {
  const cfg = getActivityType(v.type);
  return (
    <div className="space-y-5">
      <Field id="type" label="Tipe aktivitas" required error={e.type}>
        {(p) => (
          <select {...p} className={inputClass} value={v.type} onChange={(ev) => set("type", ev.target.value)}>
            <option value="">Pilih tipe aktivitas</option>
            {grouped().map(([g, ts]) => <optgroup key={g} label={g}>{ts.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</optgroup>)}
          </select>
        )}
      </Field>
      {cfg && (
        <p className="rounded-lg bg-paper p-3 text-sm" data-testid="type-hint">
          {cfg.documentation === "required" ? "Tipe ini wajib menyertakan dokumentasi. " : "Dokumentasi opsional untuk tipe ini. "}
          {(["land", "unit"] as const).filter((r) => cfg[r] === "required").map((r) => (r === "land" ? "Wajib dihubungkan ke lahan. " : "Wajib dihubungkan ke unit usaha. ")).join("")}
          {visibleRelations(v.type).length === 0 && "Tipe ini tidak memerlukan lahan atau unit usaha."}
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        <Field id="date" label="Tanggal aktivitas" required error={e.date}>{(p) => <input {...p} type="date" max={todayIso()} className={inputClass} value={v.date} onChange={(ev) => set("date", ev.target.value)} />}</Field>
        <Field id="startTime" label="Jam mulai" optional error={e.startTime}>{(p) => <input {...p} type="time" className={inputClass} value={v.startTime} onChange={(ev) => set("startTime", ev.target.value)} />}</Field>
        <Field id="endTime" label="Jam selesai" optional error={e.endTime}>{(p) => <input {...p} type="time" className={inputClass} value={v.endTime} onChange={(ev) => set("endTime", ev.target.value)} />}</Field>
      </div>
      <Field id="title" label="Judul aktivitas" required error={e.title} hint="Ringkas, mis. Pendampingan penanaman padi blok A.">{(p) => <input {...p} className={inputClass} value={v.title} onChange={(ev) => set("title", ev.target.value)} />}</Field>
    </div>
  );
}

const sel = "mb-0";
/** Relasi aktivitas: hanya yang relevan menurut tipe. Opsi dimuat dari modul lahan (03C) dan unit usaha (03D) milik petani terpilih. */
export function RelationFields({ values: v, errors: e, set }: P) {
  const vis = visibleRelations(v.type);
  const cfg = getActivityType(v.type);
  // Hasil dimuat disimpan bersama kuncinya; nilai diturunkan saat render sehingga data petani/unit sebelumnya tidak pernah tampil.
  const [landsFor, setLandsFor] = useState<{ key: string; items: { id: string; name: string }[] } | null>(null);
  const [unitsFor, setUnitsFor] = useState<{ key: string; items: { id: string; name: string }[] } | null>(null);
  const [unitFor, setUnitFor] = useState<{ key: string; unit: BusinessUnit | null } | null>(null);
  const lands = v.farmerId && landsFor?.key === v.farmerId ? landsFor.items : null;
  const units = v.farmerId && unitsFor?.key === v.farmerId ? unitsFor.items : null;
  const unit = v.businessUnitId && unitFor?.key === v.businessUnitId ? unitFor.unit : null;
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    const fid = v.farmerId; if (!fid) return;
    let off = false;
    landService.search({ query: "", province: "", status: "", usage: "", verification: "", sortKey: "name", sortDir: "asc", page: 1, pageSize: 100, farmerId: fid } as never).then((r) => { if (!off) { setLandsFor({ key: fid, items: r.kind === "ok" ? r.data.items.map((l) => ({ id: l.id, name: l.name })) : [] }); if (r.kind !== "ok") setLoadErr("Daftar lahan petani tidak dapat dimuat."); } });
    businessService.byFarmer(fid).then((r) => { if (!off) { setUnitsFor({ key: fid, items: r.kind === "ok" ? r.data.map((u) => ({ id: u.id, name: u.name })) : [] }); if (r.kind !== "ok") setLoadErr("Daftar unit usaha petani tidak dapat dimuat."); } });
    return () => { off = true; };
  }, [v.farmerId]);
  useEffect(() => {
    const uid = v.businessUnitId; if (!uid) return;
    let off = false;
    businessService.get(uid).then((r) => { if (!off) setUnitFor({ key: uid, unit: r.kind === "ok" ? r.data : null }); });
    return () => { off = true; };
  }, [v.businessUnitId]);

  if (!v.farmerId) return <p className="text-sm text-muted">Pilih petani untuk menghubungkan lahan atau unit usaha.</p>;
  if (!v.type) return <p className="text-sm text-muted">Pilih tipe aktivitas di langkah sebelumnya agar relasi yang relevan tampil.</p>;
  if (vis.length === 0) return <p className="rounded-lg bg-paper p-3 text-sm" data-testid="no-relations">Tipe aktivitas ini tidak memerlukan lahan, unit usaha, komoditas, atau siklus produksi.</p>;
  const star = (r: "land" | "unit" | "commodity" | "cycle") => relationNeed(cfg ?? null, r) === "required";
  const none = (list: unknown[] | null, what: string) => list !== null && list.length === 0 && <p className="mt-1 text-xs text-muted">Petani ini belum memiliki {what} terdaftar. {star(what === "lahan" ? "land" : "unit") ? "Daftarkan terlebih dahulu di modul terkait." : "Bagian ini opsional."}</p>;
  const commodities = unit?.commodities ?? [];
  const cycles = (unit?.cycles ?? []).filter((c) => c.commodityId === v.commodityId);
  return (
    <div className="space-y-5">
      {loadErr && <p role="alert" className="text-sm text-[#7d2217]">{loadErr}</p>}
      {vis.includes("land") && (
        <Field id="landParcelId" label="Lahan terkait" required={star("land")} optional={!star("land")} error={e.landParcelId} className={sel}>
          {(p) => (<><select {...p} className={inputClass} value={v.landParcelId} disabled={lands === null} onChange={(ev) => set("landParcelId", ev.target.value)}>
            <option value="">{lands === null ? "Memuat lahan…" : "Tidak dihubungkan ke lahan"}</option>{(lands ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>{none(lands, "lahan")}</>)}
        </Field>
      )}
      {vis.includes("unit") && (
        <Field id="businessUnitId" label="Unit usaha terkait" required={star("unit")} optional={!star("unit")} error={e.businessUnitId}>
          {(p) => (<><select {...p} className={inputClass} value={v.businessUnitId} disabled={units === null} onChange={(ev) => { set("businessUnitId", ev.target.value); set("commodityId", ""); set("cycleId", ""); }}>
            <option value="">{units === null ? "Memuat unit usaha…" : "Tidak dihubungkan ke unit usaha"}</option>{(units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>{none(units, "unit usaha")}</>)}
        </Field>
      )}
      {vis.includes("commodity") && v.businessUnitId && (
        <Field id="commodityId" label="Komoditas terkait" required={star("commodity")} optional={!star("commodity")} error={e.commodityId}>
          {(p) => (<select {...p} className={inputClass} value={v.commodityId} onChange={(ev) => { set("commodityId", ev.target.value); set("cycleId", ""); }}>
            <option value="">Tidak dihubungkan ke komoditas</option>{commodities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.variety ? ` (${c.variety})` : ""}</option>)}</select>)}
        </Field>
      )}
      {vis.includes("cycle") && v.commodityId && (
        <Field id="cycleId" label="Siklus produksi terkait" required={star("cycle")} optional={!star("cycle")} error={e.cycleId}>
          {(p) => (<><select {...p} className={inputClass} value={v.cycleId} onChange={(ev) => set("cycleId", ev.target.value)}>
            <option value="">Tidak dihubungkan ke siklus</option>{cycles.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
            {cycles.length === 0 && <p className="mt-1 text-xs text-muted">Komoditas ini belum memiliki siklus produksi.</p>}</>)}
        </Field>
      )}
      <p className="text-xs text-muted">Hanya lahan dan unit usaha milik petani terpilih yang dapat dihubungkan. Server memvalidasi ulang relasi ini.</p>
    </div>
  );
}

export function DetailFields({ values: v, errors: e, set }: P) {
  const [gps, setGps] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const warn = gpsAccuracyWarning(v.accuracyM.trim() !== "" ? Number(v.accuracyM) : null);
  function locate() {
    if (typeof navigator === "undefined" || !navigator.geolocation) return setGps({ busy: false, error: "Perangkat atau browser ini tidak menyediakan GPS. Isi koordinat manual atau lewati." });
    setGps({ busy: true, error: null });
    navigator.geolocation.getCurrentPosition(
      (pos) => { set("lat", pos.coords.latitude.toFixed(6)); set("lng", pos.coords.longitude.toFixed(6)); set("accuracyM", String(Math.round(pos.coords.accuracy))); setGps({ busy: false, error: null }); },
      (err) => setGps({ busy: false, error: err.code === 1 ? "Izin lokasi ditolak. Aktifkan izin lokasi di browser atau isi koordinat manual." : err.code === 3 ? "Waktu pengambilan lokasi habis. Coba lagi di tempat terbuka." : "Lokasi tidak dapat diambil saat ini." }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }
  return (
    <div className="space-y-5">
      <Field id="description" label="Deskripsi kegiatan" required error={e.description} hint={`Apa yang dilakukan dan ditemukan. ${v.description.trim().length}/${DESCRIPTION_MAX} karakter.`}>
        {(p) => <textarea {...p} rows={5} className={cn(inputClass, "min-h-32")} value={v.description} onChange={(ev) => set("description", ev.target.value)} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="provinceName" label="Provinsi lokasi aktivitas" required error={e.provinceName}>{(p) => <input {...p} className={inputClass} value={v.provinceName} onChange={(ev) => set("provinceName", ev.target.value)} />}</Field>
        <Field id="regencyName" label="Kabupaten/kota lokasi aktivitas" required error={e.regencyName}>{(p) => <input {...p} className={inputClass} value={v.regencyName} onChange={(ev) => set("regencyName", ev.target.value)} />}</Field>
      </div>
      <fieldset className="space-y-3 rounded-xl border border-mist p-4">
        <legend className="px-2 font-display text-sm font-bold text-forest">Lokasi GPS (opsional)</legend>
        <p className="text-xs text-muted">Koordinat diambil satu kali saat tombol ditekan, hanya ketika halaman ini terbuka. Tidak ada pelacakan di latar belakang.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={locate} disabled={gps.busy} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-60">{gps.busy ? "Mengambil lokasi…" : "Ambil lokasi saat ini"}</button>
          {(v.lat || v.lng) && <button type="button" onClick={() => { set("lat", ""); set("lng", ""); set("accuracyM", ""); }} className="inline-flex min-h-11 items-center rounded-full border border-[#7d8d82] px-5 text-sm font-semibold hover:border-leaf">Hapus koordinat</button>}
        </div>
        {gps.error && <p role="alert" className="text-sm text-[#7d2217]">{gps.error}</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="lat" label="Lintang" optional error={e.lat}>{(p) => <input {...p} inputMode="decimal" className={inputClass} value={v.lat} onChange={(ev) => set("lat", ev.target.value)} />}</Field>
          <Field id="lng" label="Bujur" optional error={e.lng}>{(p) => <input {...p} inputMode="decimal" className={inputClass} value={v.lng} onChange={(ev) => set("lng", ev.target.value)} />}</Field>
          <Field id="accuracyM" label="Akurasi (m)" optional error={e.accuracyM}>{(p) => <input {...p} inputMode="decimal" className={inputClass} value={v.accuracyM} onChange={(ev) => set("accuracyM", ev.target.value)} />}</Field>
        </div>
        {warn && <p className="text-sm text-[#5c4d0e]" data-testid="gps-warning">{warn}</p>}
      </fieldset>
    </div>
  );
}

export function OutcomeFields({ values: v, errors: e, set }: P) {
  return (
    <div className="space-y-5">
      <Field id="outcome" label="Hasil kegiatan" optional error={e.outcome} hint="Apa hasil atau temuan dari kegiatan ini.">{(p) => <textarea {...p} rows={4} className={cn(inputClass, "min-h-28")} value={v.outcome} onChange={(ev) => set("outcome", ev.target.value)} />}</Field>
      <Field id="followUp" label="Rencana tindak lanjut" optional error={e.followUp} hint="Langkah berikutnya yang disepakati atau direncanakan.">{(p) => <textarea {...p} rows={4} className={cn(inputClass, "min-h-28")} value={v.followUp} onChange={(ev) => set("followUp", ev.target.value)} />}</Field>
    </div>
  );
}

export type AttachmentView = { id: string; fileName: string; mimeType: string; sizeBytes: number; at: string; previewUrl: string | null; storage?: string };
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (iso: string) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Pemilih dokumentasi: tipe/ukuran divalidasi oleh pemanggil (onAdd mengembalikan daftar pesan galat). */
export function AttachmentPicker({ items, onAdd, onRemove, error, note, busy, readOnly }: {
  items: AttachmentView[]; onAdd: (files: File[]) => string[] | Promise<string[]>; onRemove?: (id: string) => void; error?: string; note?: string; busy?: boolean; readOnly?: boolean;
}) {
  const [problems, setProblems] = useState<string[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  async function pick(list: FileList | null) {
    if (!list || list.length === 0) return;
    const out = await onAdd([...list]);
    setProblems(out);
    if (ref.current) ref.current.value = "";
  }
  return (
    <div className="space-y-4" data-testid="attachments">
      {!readOnly && <p className="text-sm text-muted">Foto atau PDF, maksimal {MAX_ATTACHMENTS} berkas. Format {ALLOWED_EXT_LABEL}. {note}</p>}
      {!readOnly && <div>
        <label htmlFor="attachments" className="mb-1.5 block text-[0.95rem] font-semibold">Tambah dokumentasi</label>
        <input id="attachments" ref={ref} type="file" multiple accept={ALLOWED_MIME.join(",")} disabled={busy} onChange={(e) => void pick(e.target.files)}
          aria-invalid={error ? true : undefined} className="block w-full rounded-xl border border-dashed border-[#7d8d82] bg-white p-3 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-leaf file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white" />
        {error && <FieldError>{error}</FieldError>}
      </div>}
      {problems.length > 0 && <ul role="alert" className="space-y-1 text-sm text-[#7d2217]" data-testid="attachment-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {items.length === 0 ? <p className="text-sm text-muted">Belum ada dokumentasi.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="attachment-list">
          {items.map((a) => (
            <li key={a.id} className="flex gap-3 rounded-xl border border-mist p-3 text-sm" data-testid="attachment-item">
              {a.previewUrl && a.mimeType.startsWith("image/") ? (
                // Pratinjau lokal (blob:/data:) — next/image tidak berlaku untuk URL objek lokal.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.previewUrl} alt={`Pratinjau ${a.fileName}`} className="size-16 shrink-0 rounded-lg object-cover" />
              )
                : <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-paper text-forest">{a.mimeType === "application/pdf" ? <FileText aria-hidden className="size-6" /> : <Camera aria-hidden className="size-6" />}</span>}
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold">{a.fileName}</span>
                <span className="block text-xs text-muted">{kb(a.sizeBytes)} · diunggah {when(a.at)}</span>
                {onRemove && <button type="button" onClick={() => onRemove(a.id)} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#a1301f] hover:underline"><Trash2 aria-hidden className="size-3.5" /> Hapus<span className="sr-only"> {a.fileName}</span></button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
