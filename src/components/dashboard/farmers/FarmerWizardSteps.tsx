"use client";

import { useRef } from "react";
import { FileText, Trash2, Upload } from "lucide-react";
import { consentDraft, consentEvidence, consentMethodOptions, sectorOptions } from "@/config/farmers";
import { maskNik } from "@/features/ipit/validation";
import { missingOptional, normalizeMainSector } from "@/features/ipit/farmers/validation";
import { GENDER_LABEL, METHOD_LABEL, SECTOR_LABEL } from "@/features/ipit/farmers/labels";
import type { BusinessSector, FarmerFormValues } from "@/features/ipit/farmers/types";
import type { FieldErrors } from "@/features/ipit/types";
import { Checkbox, Field, FieldError, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";

export type FarmerStepProps = {
  values: FarmerFormValues;
  errors: FieldErrors;
  set: <K extends keyof FarmerFormValues>(key: K, value: FarmerFormValues[K]) => void;
};

/* ───── Langkah 1: identitas ───── */
export function StepFarmerIdentity({ values, errors, set, nikEditable = true }: FarmerStepProps & { nikEditable?: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="fullName" label="Nama lengkap sesuai identitas" required error={errors.fullName} className="sm:col-span-2">
        {(p) => <input {...p} className={inputClass} type="text" autoComplete="off" value={values.fullName} onChange={(e) => set("fullName", e.target.value)} />}
      </Field>
      {nikEditable && (
        <Field id="nik" label="NIK" required error={errors.nik} hint="16 digit angka. Hanya dikirim sekali ke server saat pendaftaran; tidak disimpan di browser.">
          {(p) => <input {...p} className={inputClass} type="text" inputMode="numeric" autoComplete="off" maxLength={16} placeholder="16 digit" value={values.nik} onChange={(e) => set("nik", e.target.value.replace(/\D/g, "").slice(0, 16))} />}
        </Field>
      )}
      <Field id="gender" label="Jenis kelamin" required error={errors.gender}>
        {(p) => (
          <select {...p} className={inputClass} value={values.gender} onChange={(e) => set("gender", e.target.value as FarmerFormValues["gender"])}>
            <option value="">Pilih jenis kelamin</option>
            <option value="L">Laki-laki</option>
            <option value="P">Perempuan</option>
          </select>
        )}
      </Field>
      <Field id="birthDate" label="Tanggal lahir" required error={errors.birthDate}>
        {(p) => <input {...p} className={inputClass} type="date" max={today} autoComplete="off" value={values.birthDate} onChange={(e) => set("birthDate", e.target.value)} />}
      </Field>
      <Field id="phone" label="Nomor telepon" required error={errors.phone} hint="Contoh: 081234567890">
        {(p) => <input {...p} className={inputClass} type="tel" inputMode="tel" autoComplete="off" value={values.phone} onChange={(e) => set("phone", e.target.value)} />}
      </Field>
      <Field id="email" label="Email" optional error={errors.email}>
        {(p) => <input {...p} className={inputClass} type="email" autoComplete="off" value={values.email} onChange={(e) => set("email", e.target.value)} />}
      </Field>
      <Field id="occupation" label="Pekerjaan utama" optional error={errors.occupation} className="sm:col-span-2">
        {(p) => <input {...p} className={inputClass} type="text" autoComplete="off" value={values.occupation} onChange={(e) => set("occupation", e.target.value)} />}
      </Field>
    </div>
  );
}

/* ───── Langkah 3: persetujuan ───── */
export function StepFarmerConsent({
  values, errors, set, file, fileError, onFile, onRemoveFile,
}: FarmerStepProps & { file: File | null; fileError?: string; onFile: (f: File) => void; onRemoveFile: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-6">
      <div role="note" className="rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-3 text-sm leading-relaxed text-[#5c4d0e]">
        <strong>Pemuda pendamping wajib memperoleh persetujuan petani sebelum data dikirim.</strong> Data tidak boleh dikirim tanpa persetujuan tercatat.
      </div>

      <section aria-labelledby="consent-draft-title" className="rounded-xl border border-mist bg-paper p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="consent-draft-title" className="font-display text-base font-bold text-forest">{consentDraft.title}</h3>
          <span className="rounded-full bg-[#f6f0d3] px-2 py-0.5 text-xs font-bold text-[#5c4d0e]">Perlu ditinjau organisasi/hukum</span>
        </div>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
          {consentDraft.points.map((t) => <li key={t}>{t}</li>)}
        </ul>
      </section>

      <div className="space-y-3">
        <Checkbox id="consentInformed" checked={values.consentInformed} onChange={(v) => set("consentInformed", v)} error={errors.consentInformed}>
          Saya telah menjelaskan tujuan pengumpulan data di atas kepada petani.
        </Checkbox>
        <Checkbox id="consentGiven" checked={values.consentGiven} onChange={(v) => set("consentGiven", v)} error={errors.consentGiven}>
          Petani menyatakan setuju datanya dikumpulkan dan diproses sesuai tujuan tersebut.
        </Checkbox>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="consentDate" label="Tanggal persetujuan diberikan" required error={errors.consentDate}>
          {(p) => <input {...p} className={inputClass} type="date" max={today} value={values.consentDate} onChange={(e) => set("consentDate", e.target.value)} />}
        </Field>
        <Field id="consentMethod" label="Cara persetujuan diperoleh" required error={errors.consentMethod}>
          {(p) => (
            <select {...p} className={inputClass} value={values.consentMethod} onChange={(e) => set("consentMethod", e.target.value as FarmerFormValues["consentMethod"])}>
              <option value="">Pilih cara persetujuan</option>
              {consentMethodOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
        </Field>
        {values.consentMethod === "lainnya" && (
          <Field id="consentMethodNote" label="Jelaskan cara persetujuan" required error={errors.consentMethodNote} className="sm:col-span-2">
            {(p) => <input {...p} className={inputClass} type="text" value={values.consentMethodNote} onChange={(e) => set("consentMethodNote", e.target.value)} />}
          </Field>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-[0.95rem] font-semibold">Bukti persetujuan <span className="font-normal text-muted">(opsional, disarankan)</span></p>
        <p className="mb-2 text-sm text-muted">
          Foto formulir atau berkas lain. JPG, PNG, atau PDF, maksimal {consentEvidence.maxSizeMB} MB. Berkas hanya dikirim bersama pendaftaran dan tidak disimpan di browser.
        </p>
        {file ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-mist bg-white p-3">
            <span className="flex min-w-0 items-center gap-2 text-sm"><FileText aria-hidden className="size-4 shrink-0 text-leaf" /><span className="truncate">{file.name}</span></span>
            <button type="button" onClick={onRemoveFile} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[#a1301f] hover:bg-mist">
              <Trash2 aria-hidden className="size-4" /> Hapus<span className="sr-only"> {file.name}</span>
            </button>
          </div>
        ) : (
          <>
            <input ref={input} id="consentEvidence" type="file" accept={consentEvidence.accept.join(",")} className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
            <label htmlFor="consentEvidence" className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white focus-within:outline focus-within:outline-3">
              <Upload aria-hidden className="size-4" /> Pilih berkas
            </label>
          </>
        )}
        {fileError && <FieldError>{fileError}</FieldError>}
      </div>
    </div>
  );
}

/* ───── Langkah 4: sektor usaha ───── */
export function StepFarmerSectors({ values, errors, set }: FarmerStepProps) {
  function toggle(s: BusinessSector, on: boolean) {
    const next = on ? [...values.sectors, s] : values.sectors.filter((x) => x !== s);
    set("sectors", next);
    set("mainSector", normalizeMainSector(next, values.mainSector));
  }
  return (
    <div className="space-y-5">
      <fieldset aria-describedby={errors.sectors ? "sectors-error" : undefined}>
        <legend className="mb-1 text-[0.95rem] font-semibold">Sektor usaha petani <span aria-hidden className="text-[#a1301f]">*</span></legend>
        <p className="mb-3 text-sm text-muted">Pilih semua yang dijalankan. Petani boleh menjalankan lebih dari satu sektor. Pengukuran lahan tidak diperlukan pada tahap ini.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {sectorOptions.map((o) => {
            const on = values.sectors.includes(o.value);
            return (
              <label key={o.value} htmlFor={`sector-${o.value}`} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-4 hover:border-leaf", on ? "border-leaf bg-moss/50" : "border-[#7d8d82]")}>
                <input id={`sector-${o.value}`} type="checkbox" checked={on} onChange={(e) => toggle(o.value, e.target.checked)} className="mt-1 size-5 shrink-0 accent-[#176b45]" />
                <span><span className="block font-semibold">{o.label}</span><span className="block text-sm text-muted">{o.hint}</span></span>
              </label>
            );
          })}
        </div>
        {errors.sectors && <FieldError id="sectors-error">{errors.sectors}</FieldError>}
      </fieldset>

      {values.sectors.length > 1 && (
        <Field id="mainSector" label="Sektor utama" required error={errors.mainSector} hint="Ditampilkan sebagai sektor usaha utama pada daftar petani.">
          {(p) => (
            <select {...p} className={inputClass} value={values.mainSector} onChange={(e) => set("mainSector", e.target.value as BusinessSector)}>
              {values.sectors.map((s) => <option key={s} value={s}>{SECTOR_LABEL[s]}</option>)}
            </select>
          )}
        </Field>
      )}
    </div>
  );
}

/* ───── Langkah 5: tinjau ───── */
function ReviewSection({ title, step, onEdit, children }: { title: string; step: number; onEdit: (step: number) => void; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-mist p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-bold text-forest">{title}</h3>
        <button type="button" onClick={() => onEdit(step)} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-leaf hover:bg-mist">Ubah<span className="sr-only"> {title}</span></button>
      </div>
      <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">{children}</dl>
    </section>
  );
}

export function StepFarmerReview({ values, file, onEdit }: { values: FarmerFormValues; file: File | null; onEdit: (step: number) => void }) {
  const missing = missingOptional(values, !!file);
  const row = (k: string, v: React.ReactNode) => (<><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></>);
  const blank = <span className="text-muted">Belum diisi</span>;
  return (
    <div className="space-y-4">
      {missing.length > 0 && (
        <p role="note" className="rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-3 text-sm text-[#5c4d0e]">
          <strong>Informasi opsional belum lengkap:</strong> {missing.join(", ")}. Anda tetap dapat mengirim, dan melengkapinya nanti.
        </p>
      )}
      <ReviewSection onEdit={onEdit} title="Identitas" step={0}>
        {row("Nama", values.fullName)}
        {row("NIK", maskNik(values.nik))}
        {row("Tanggal lahir", values.birthDate)}
        {row("Jenis kelamin", values.gender ? GENDER_LABEL[values.gender] : blank)}
        {row("Telepon", values.phone)}
        {row("Email", values.email || blank)}
        {row("Pekerjaan", values.occupation || blank)}
      </ReviewSection>
      <ReviewSection onEdit={onEdit} title="Alamat" step={1}>
        {row("Provinsi", values.provinceName)}
        {row("Kabupaten/kota", values.regencyName)}
        {row("Kecamatan", values.districtName)}
        {row("Desa/kelurahan", values.villageName)}
        {row("Alamat", values.address)}
        {row("Kode pos", values.postalCode || blank)}
      </ReviewSection>
      <ReviewSection onEdit={onEdit} title="Persetujuan" step={2}>
        {row("Status", values.consentGiven && values.consentInformed ? "Petani telah diberi tahu dan menyetujui" : blank)}
        {row("Tanggal", values.consentDate)}
        {row("Cara", values.consentMethod ? METHOD_LABEL[values.consentMethod] + (values.consentMethod === "lainnya" ? `: ${values.consentMethodNote}` : "") : blank)}
        {row("Bukti", file ? file.name : blank)}
      </ReviewSection>
      <ReviewSection onEdit={onEdit} title="Sektor usaha" step={3}>
        {row("Sektor", values.sectors.map((s) => SECTOR_LABEL[s] + (s === values.mainSector && values.sectors.length > 1 ? " (utama)" : "")).join(", "))}
        {row("Lahan", <span className="text-muted">Belum diukur (fase berikutnya)</span>)}
      </ReviewSection>
    </div>
  );
}
