"use client";

import { todayIso } from "@/lib/field-date";
import { useEffect, useMemo, useState } from "react";
import { FileText, RefreshCw, Trash2, Upload } from "lucide-react";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import {
  documentRequirements,
  educationOptions,
  fieldLimits,
  mimeLabels,
  occupationOptions,
} from "@/config/ipit";
import type { AddressKey, AddressValues, DocumentFiles, FieldErrors, RegionOption, RegistrationValues } from "@/features/ipit/types";
import {
  getDistricts,
  getProvinces,
  getRegencies,
  getVillages,
  hasRegionApi,
} from "@/services/ipit/region.service";

export type StepProps = {
  values: RegistrationValues;
  errors: FieldErrors;
  set: <K extends keyof RegistrationValues>(key: K, value: RegistrationValues[K]) => void;
};

/* ───────────── Step 1 — Identitas ───────────── */
export function StepIdentity({ values, errors, set }: StepProps) {
  const today = todayIso();
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="fullName" label="Nama lengkap sesuai identitas" required error={errors.fullName} className="sm:col-span-2">
        {(p) => (
          <input {...p} className={inputClass} type="text" autoComplete="name" value={values.fullName}
            onChange={(e) => set("fullName", e.target.value)} />
        )}
      </Field>

      <Field id="nik" label="NIK" required error={errors.nik}
        hint="16 digit angka. NIK digunakan untuk verifikasi pendaftaran.">
        {(p) => (
          <input {...p} className={inputClass} type="text" inputMode="numeric" autoComplete="off"
            maxLength={16} placeholder="16 digit" value={values.nik}
            onChange={(e) => set("nik", e.target.value.replace(/\D/g, "").slice(0, 16))} />
        )}
      </Field>

      <Field id="gender" label="Jenis kelamin" required error={errors.gender}>
        {(p) => (
          <select {...p} className={inputClass} value={values.gender}
            onChange={(e) => set("gender", e.target.value as RegistrationValues["gender"])}>
            <option value="">Pilih jenis kelamin</option>
            <option value="L">Laki-laki</option>
            <option value="P">Perempuan</option>
          </select>
        )}
      </Field>

      <Field id="birthPlace" label="Tempat lahir" required error={errors.birthPlace}>
        {(p) => (
          <input {...p} className={inputClass} type="text" autoComplete="off" value={values.birthPlace}
            onChange={(e) => set("birthPlace", e.target.value)} />
        )}
      </Field>

      <Field id="birthDate" label="Tanggal lahir" required error={errors.birthDate}>
        {(p) => (
          <input {...p} className={inputClass} type="date" max={today} autoComplete="bday" value={values.birthDate}
            onChange={(e) => set("birthDate", e.target.value)} />
        )}
      </Field>

      <Field id="whatsapp" label="Nomor WhatsApp aktif" required error={errors.whatsapp}
        hint="Misalnya: 081234567890">
        {(p) => (
          <input {...p} className={inputClass} type="tel" inputMode="tel" autoComplete="tel" value={values.whatsapp}
            onChange={(e) => set("whatsapp", e.target.value)} />
        )}
      </Field>

      <Field id="email" label="Email aktif" required error={errors.email} hint="Misalnya: nama@email.com">
        {(p) => (
          <input {...p} className={inputClass} type="email" autoComplete="email" value={values.email}
            onChange={(e) => set("email", e.target.value)} />
        )}
      </Field>
    </div>
  );
}

/* ───────────── Step 2 — Domisili ───────────── */
function RegionSelect({
  id, label, load, parentKey, disabled, valueId, error, onPick, onFail,
}: {
  id: string;
  label: string;
  load: () => Promise<RegionOption[]>;
  parentKey: string;
  disabled: boolean;
  valueId: string;
  error?: string;
  onPick: (o: RegionOption | null) => void;
  onFail: () => void;
}) {
  // Opsi disimpan bersama parentKey-nya; opsi/loading diturunkan saat render (tidak ada setState sinkron di effect).
  const [loaded, setLoaded] = useState<{ key: string; options: RegionOption[] } | null>(null);
  const options = !disabled && loaded?.key === parentKey ? loaded.options : [];
  const loading = !disabled && loaded?.key !== parentKey;

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    load()
      .then((o) => { if (!cancelled) setLoaded({ key: parentKey, options: o }); })
      .catch(() => { if (!cancelled) { setLoaded({ key: parentKey, options: [] }); onFail(); } });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentKey, disabled]);

  return (
    <Field id={id} label={label} required error={error}>
      {(p) => (
        <select {...p} className={inputClass} disabled={disabled || loading} value={valueId}
          onChange={(e) => onPick(options.find((o) => o.id === e.target.value) ?? null)}>
          <option value="">{loading ? "Memuat…" : `Pilih ${label.toLowerCase()}`}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      )}
    </Field>
  );
}

export type ResidenceProps = {
  values: AddressValues;
  errors: FieldErrors;
  set: (key: AddressKey, value: string) => void;
};

/** Dipakai bersama oleh pendaftaran pemuda dan pendaftaran petani. */
export function StepResidence({ values, errors, set }: ResidenceProps) {
  // Mode API hanya bila API wilayah dikonfigurasi dan tidak gagal dimuat
  const [apiFailed, setApiFailed] = useState(false);
  const useApi = hasRegionApi && !apiFailed;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {hasRegionApi && apiFailed && (
        <p className="rounded-xl bg-[#f6f0d3] px-4 py-3 text-sm text-[#5c4d0e] sm:col-span-2">
          Data wilayah tidak dapat dimuat. Silakan isi wilayah secara manual.
        </p>
      )}

      {useApi ? (
        <>
          <RegionSelect id="provinceName" label="Provinsi" parentKey="root" disabled={false}
            load={getProvinces} valueId={values.provinceId} error={errors.provinceName}
            onFail={() => setApiFailed(true)}
            onPick={(o) => {
              set("provinceId", o?.id ?? ""); set("provinceName", o?.name ?? "");
              set("regencyId", ""); set("regencyName", "");
              set("districtId", ""); set("districtName", "");
              set("villageId", ""); set("villageName", "");
            }} />
          <RegionSelect id="regencyName" label="Kabupaten/kota" parentKey={values.provinceId}
            disabled={!values.provinceId} load={() => getRegencies(values.provinceId)}
            valueId={values.regencyId} error={errors.regencyName} onFail={() => setApiFailed(true)}
            onPick={(o) => {
              set("regencyId", o?.id ?? ""); set("regencyName", o?.name ?? "");
              set("districtId", ""); set("districtName", "");
              set("villageId", ""); set("villageName", "");
            }} />
          <RegionSelect id="districtName" label="Kecamatan" parentKey={values.regencyId}
            disabled={!values.regencyId} load={() => getDistricts(values.regencyId)}
            valueId={values.districtId} error={errors.districtName} onFail={() => setApiFailed(true)}
            onPick={(o) => {
              set("districtId", o?.id ?? ""); set("districtName", o?.name ?? "");
              set("villageId", ""); set("villageName", "");
            }} />
          <RegionSelect id="villageName" label="Desa/kelurahan" parentKey={values.districtId}
            disabled={!values.districtId} load={() => getVillages(values.districtId)}
            valueId={values.villageId} error={errors.villageName} onFail={() => setApiFailed(true)}
            onPick={(o) => {
              set("villageId", o?.id ?? ""); set("villageName", o?.name ?? "");
            }} />
        </>
      ) : (
        <>
          <Field id="provinceName" label="Provinsi" required error={errors.provinceName}>
            {(p) => <input {...p} className={inputClass} type="text" autoComplete="address-level1"
              value={values.provinceName} onChange={(e) => set("provinceName", e.target.value)} />}
          </Field>
          <Field id="regencyName" label="Kabupaten/kota" required error={errors.regencyName}>
            {(p) => <input {...p} className={inputClass} type="text" autoComplete="address-level2"
              value={values.regencyName} onChange={(e) => set("regencyName", e.target.value)} />}
          </Field>
          <Field id="districtName" label="Kecamatan" required error={errors.districtName}>
            {(p) => <input {...p} className={inputClass} type="text" autoComplete="off"
              value={values.districtName} onChange={(e) => set("districtName", e.target.value)} />}
          </Field>
          <Field id="villageName" label="Desa/kelurahan" required error={errors.villageName}>
            {(p) => <input {...p} className={inputClass} type="text" autoComplete="off"
              value={values.villageName} onChange={(e) => set("villageName", e.target.value)} />}
          </Field>
        </>
      )}

      <Field id="address" label="Alamat lengkap" required error={errors.address} className="sm:col-span-2"
        hint="Nama jalan, dusun/RT/RW, dan patokan lain bila ada.">
        {(p) => <textarea {...p} className={cn(inputClass, "min-h-24 resize-y")} rows={3}
          autoComplete="street-address" value={values.address}
          onChange={(e) => set("address", e.target.value)} />}
      </Field>

      <Field id="postalCode" label="Kode pos" optional error={errors.postalCode}>
        {(p) => <input {...p} className={inputClass} type="text" inputMode="numeric" maxLength={5}
          autoComplete="postal-code" value={values.postalCode}
          onChange={(e) => set("postalCode", e.target.value.replace(/\D/g, "").slice(0, 5))} />}
      </Field>
    </div>
  );
}

/* ───────────── Step 3 — Pendidikan & aktivitas ───────────── */
export function StepEducation({ values, errors, set }: StepProps) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="education" label="Pendidikan terakhir" required error={errors.education}>
        {(p) => (
          <select {...p} className={inputClass} value={values.education}
            onChange={(e) => set("education", e.target.value)}>
            <option value="">Pilih pendidikan terakhir</option>
            {educationOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
      </Field>
      <Field id="institution" label="Institusi pendidikan" required error={errors.institution}>
        {(p) => <input {...p} className={inputClass} type="text" autoComplete="organization"
          value={values.institution} onChange={(e) => set("institution", e.target.value)} />}
      </Field>
      <Field id="occupation" label="Pekerjaan atau aktivitas saat ini" required error={errors.occupation}
        className="sm:col-span-2">
        {(p) => (
          <select {...p} className={inputClass} value={values.occupation}
            onChange={(e) => set("occupation", e.target.value)}>
            <option value="">Pilih pekerjaan atau aktivitas</option>
            {occupationOptions.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
      </Field>
      <Field id="experience" label="Pengalaman organisasi atau pendampingan" optional error={errors.experience}
        hint="Boleh dikosongkan. Pengalaman bukan syarat wajib." className="sm:col-span-2">
        {(p) => (
          <>
            <textarea {...p} className={cn(inputClass, "min-h-28 resize-y")} rows={4}
              value={values.experience} onChange={(e) => set("experience", e.target.value)} />
            <Counter value={values.experience.length} max={fieldLimits.experienceMax} />
          </>
        )}
      </Field>
      <Field id="motivation" label="Motivasi bergabung dengan GENTANI" required error={errors.motivation}
        className="sm:col-span-2">
        {(p) => (
          <>
            <textarea {...p} className={cn(inputClass, "min-h-32 resize-y")} rows={5}
              value={values.motivation} onChange={(e) => set("motivation", e.target.value)} />
            <Counter value={values.motivation.length} max={fieldLimits.motivationMax} />
          </>
        )}
      </Field>
    </div>
  );
}

function Counter({ value, max }: { value: number; max: number }) {
  return (
    <p className={cn("mt-1 text-right text-xs", value > max ? "font-bold text-[#a1301f]" : "text-muted")}>
      {value}/{max}
    </p>
  );
}

/* ───────────── Step 4 — Dokumen ───────────── */
function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function DocumentUploader({
  req, file, error, onFile, onRemove,
}: {
  req: (typeof documentRequirements)[number];
  file: File | null;
  error?: string;
  onFile: (f: File) => void;
  onRemove: () => void;
}) {
  const previewUrl = useMemo(
    () => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const formats = req.accept.map((t) => mimeLabels[t] ?? t).join(", ");
  const errId = `${req.id}-error`;
  const hintId = `${req.id}-hint`;

  return (
    <div className={cn("rounded-2xl border bg-white p-5", error ? "border-[#a1301f]" : "border-[#7d8d82]/60")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-semibold text-ink">
          {req.label}
          {req.required ? (
            <span className="ml-1 text-sm font-semibold text-[#a1301f]">wajib</span>
          ) : (
            <span className="ml-1 text-sm font-normal text-muted">(opsional)</span>
          )}
        </p>
        <p id={hintId} className="text-sm text-muted">
          {formats} · maks. {req.maxSizeMB} MB
        </p>
      </div>
      <p className="mt-1 text-sm text-muted">{req.description}</p>

      <div className="mt-4">
        {file ? (
          <div className="flex items-center gap-4 rounded-xl bg-paper p-3">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt={`Pratinjau ${req.label}`} className="size-16 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-moss text-leaf">
                <FileText aria-hidden className="size-7" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
              <p className="text-xs text-muted">{formatSize(file.size)}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              <label htmlFor={`${req.id}-input`}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-leaf hover:bg-moss focus-within:outline focus-within:outline-2">
                <RefreshCw aria-hidden className="size-4" /> Ganti
                <span className="sr-only"> {req.label}</span>
              </label>
              <button type="button" onClick={onRemove}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-[#a1301f] hover:bg-[#f6dcd7]">
                <Trash2 aria-hidden className="size-4" /> Hapus
                <span className="sr-only"> {req.label}</span>
              </button>
            </div>
          </div>
        ) : (
          <label htmlFor={`${req.id}-input`}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#7d8d82] px-4 py-6 text-sm font-semibold text-leaf transition-colors hover:border-leaf hover:bg-moss/40">
            <Upload aria-hidden className="size-5" /> Pilih file
            <span className="sr-only"> {req.label}</span>
          </label>
        )}

        {/* Input file asli tetap dapat difokuskan lewat keyboard */}
        <input
          id={`${req.id}-input`}
          type="file"
          accept={req.accept.join(",")}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, error ? errId : ""].filter(Boolean).join(" ")}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = ""; // izinkan memilih file yang sama lagi
          }}
        />
      </div>
      {error && <FieldError id={errId}>{error}</FieldError>}
    </div>
  );
}

export function StepDocuments({
  files, errors, onFile, onRemove,
}: {
  files: DocumentFiles;
  errors: FieldErrors;
  onFile: (id: string, f: File) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Daftar dokumen dapat berubah sesuai ketentuan program. Dokumen hanya digunakan untuk proses verifikasi.
      </p>
      {documentRequirements.map((req) => (
        <DocumentUploader key={req.id} req={req} file={files[req.id] ?? null} error={errors[req.id]}
          onFile={(f) => onFile(req.id, f)} onRemove={() => onRemove(req.id)} />
      ))}
    </div>
  );
}
