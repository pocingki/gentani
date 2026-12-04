"use client";

import { landUsageOptions, tenureOptions } from "@/config/land";
import type { FieldErrors } from "@/features/ipit/types";
import type { LandFormValues, LandUsage, Tenure } from "@/features/ipit/land/types";
import { normalizeMainUsage } from "@/features/ipit/land/validation";
import { Field, FieldError, inputClass } from "@/components/ui/form";

type Set = <K extends keyof LandFormValues>(key: K, value: LandFormValues[K]) => void;
type P = { values: LandFormValues; errors: FieldErrors; set: Set };

/** Nama, penggunaan, komoditas. */
export function LandBasicsFields({ values, errors, set }: P) {
  const toggle = (u: LandUsage, on: boolean) => {
    const next = on ? [...values.usages, u] : values.usages.filter((x) => x !== u);
    set("usages", next);
    set("mainUsage", normalizeMainUsage(next, values.mainUsage));
  };
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="name" label="Nama atau label lahan" required error={errors.name} hint="Misalnya: Lahan belakang rumah, Sawah dekat sungai." className="sm:col-span-2">
        {(p) => <input {...p} className={inputClass} type="text" maxLength={80} value={values.name} onChange={(e) => set("name", e.target.value)} />}
      </Field>
      <fieldset className="sm:col-span-2" aria-describedby={errors.usages ? "usages-error" : undefined}>
        <legend className="mb-1.5 text-[0.95rem] font-semibold">Penggunaan lahan <span aria-hidden className="text-[#a1301f]">*</span></legend>
        <p className="mb-2 text-sm text-muted">Boleh lebih dari satu.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {landUsageOptions.map(([v, l]) => (
            <label key={v} htmlFor={`usage-${v}`} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-[#7d8d82] bg-white px-4 text-[0.95rem] hover:border-leaf has-[:checked]:border-leaf has-[:checked]:bg-moss/50">
              <input id={`usage-${v}`} type="checkbox" className="size-5 accent-[#176B45]" checked={values.usages.includes(v as LandUsage)} onChange={(e) => toggle(v as LandUsage, e.target.checked)} />
              {l}
            </label>
          ))}
        </div>
        {errors.usages && <FieldError id="usages-error">{errors.usages}</FieldError>}
      </fieldset>
      {values.usages.length > 1 && (
        <Field id="mainUsage" label="Penggunaan utama" required error={errors.mainUsage}>
          {(p) => (
            <select {...p} className={inputClass} value={values.mainUsage} onChange={(e) => set("mainUsage", e.target.value as LandUsage)}>
              <option value="">Pilih penggunaan utama</option>
              {values.usages.map((u) => <option key={u} value={u}>{landUsageOptions.find((o) => o[0] === u)?.[1]}</option>)}
            </select>
          )}
        </Field>
      )}
      <Field id="commodity" label="Komoditas atau produksi terkait" optional hint="Isi hanya bila diketahui.">
        {(p) => <input {...p} className={inputClass} type="text" value={values.commodity} onChange={(e) => set("commodity", e.target.value)} />}
      </Field>
    </div>
  );
}

/** Lokasi (isian manual; belum ada API wilayah untuk lahan), penguasaan, akses, catatan. */
export function LandLocationFields({ values, errors, set }: P) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="loc-h">
        <h3 id="loc-h" className="mb-1 font-display text-base font-bold text-forest">Lokasi lahan</h3>
        <p className="mb-4 text-sm text-muted">Lokasi lahan boleh berbeda dari domisili petani dan dari wilayah pendamping. Isian manual; koordinat diperoleh dari pengukuran GPS.</p>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="provinceName" label="Provinsi" required error={errors.provinceName}>{(p) => <input {...p} className={inputClass} type="text" value={values.provinceName} onChange={(e) => set("provinceName", e.target.value)} />}</Field>
          <Field id="regencyName" label="Kabupaten/kota" required error={errors.regencyName}>{(p) => <input {...p} className={inputClass} type="text" value={values.regencyName} onChange={(e) => set("regencyName", e.target.value)} />}</Field>
          <Field id="districtName" label="Kecamatan" required error={errors.districtName}>{(p) => <input {...p} className={inputClass} type="text" value={values.districtName} onChange={(e) => set("districtName", e.target.value)} />}</Field>
          <Field id="villageName" label="Desa/kelurahan" required error={errors.villageName}>{(p) => <input {...p} className={inputClass} type="text" value={values.villageName} onChange={(e) => set("villageName", e.target.value)} />}</Field>
          <Field id="detail" label="Deskripsi lokasi" optional hint="Patokan, nama blok, atau arah menuju lahan." className="sm:col-span-2">
            {(p) => <textarea {...p} rows={3} className={inputClass} value={values.detail} onChange={(e) => set("detail", e.target.value)} />}
          </Field>
        </div>
      </section>
      <section aria-labelledby="ten-h">
        <h3 id="ten-h" className="mb-1 font-display text-base font-bold text-forest">Status penguasaan</h3>
        <p className="mb-4 text-sm text-muted">Sertifikat atau hak formal tidak wajib untuk mencatat lahan yang benar-benar digunakan atau dikelola petani.</p>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="tenure" label="Penguasaan lahan" required error={errors.tenure} hint={tenureOptions.find((o) => o[0] === values.tenure)?.[2]}>
            {(p) => (
              <select {...p} className={inputClass} value={values.tenure} onChange={(e) => set("tenure", e.target.value as Tenure)}>
                <option value="">Pilih status penguasaan</option>
                {tenureOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            )}
          </Field>
          <Field id="hasFormalTitle" label="Hak formal (sertifikat)" optional>
            {(p) => (
              <select {...p} className={inputClass} value={values.hasFormalTitle} onChange={(e) => set("hasFormalTitle", e.target.value as LandFormValues["hasFormalTitle"])}>
                <option value="">Belum dicatat</option><option value="ya">Ada</option><option value="tidak">Tidak ada</option>
              </select>
            )}
          </Field>
          <Field id="tenureNote" label={values.tenure === "lainnya" ? "Jelaskan pengaturan penguasaan" : "Keterangan penguasaan"} required={values.tenure === "lainnya"} optional={values.tenure !== "lainnya"} error={errors.tenureNote}
            hint="Mis. dasar penguasaan: perjanjian sewa, surat keterangan desa, atau kesepakatan lisan." className="sm:col-span-2">
            {(p) => <textarea {...p} rows={2} className={inputClass} value={values.tenureNote} onChange={(e) => set("tenureNote", e.target.value)} />}
          </Field>
        </div>
      </section>
      <section aria-labelledby="oth-h">
        <h3 id="oth-h" className="mb-4 font-display text-base font-bold text-forest">Akses dan catatan</h3>
        <div className="grid gap-5">
          <Field id="accessConditions" label="Kondisi akses" optional hint="Mis. jalan setapak, perlu menyeberang sungai.">{(p) => <textarea {...p} rows={2} className={inputClass} value={values.accessConditions} onChange={(e) => set("accessConditions", e.target.value)} />}</Field>
          <Field id="notes" label="Catatan" optional>{(p) => <textarea {...p} rows={3} className={inputClass} value={values.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
        </div>
      </section>
    </div>
  );
}
