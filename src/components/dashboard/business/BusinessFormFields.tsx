"use client";

import { operationalOptions, sectorOptions, unitSuggestions } from "@/config/business";
import type { BusinessFormValues, OperationalStatus, UnitSector } from "@/features/ipit/business/types";
import type { FieldErrors } from "@/features/ipit/types";
import { Field, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";

type Set = <K extends keyof BusinessFormValues>(key: K, value: BusinessFormValues[K]) => void;
type P = { values: BusinessFormValues; errors: FieldErrors; set: Set };

export function UnitBasicsFields({ values, errors, set }: P) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="name" label="Nama unit usaha" required error={errors.name} className="sm:col-span-2" hint="Misalnya: Kebun cabai keluarga, Kolam lele belakang rumah.">
        {(p) => <input {...p} className={inputClass} type="text" maxLength={120} value={values.name} onChange={(e) => set("name", e.target.value)} />}
      </Field>
      <fieldset className="sm:col-span-2" aria-describedby={errors.sector ? "sector-error" : undefined}>
        <legend className="mb-1.5 text-[0.95rem] font-semibold">Sektor usaha <span aria-hidden className="text-[#a1301f]">*</span></legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {sectorOptions.map((o) => (
            <label key={o.value} htmlFor={`sector-${o.value}`} className={cn("flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-[#7d8d82] bg-white px-4 py-2.5 text-[0.95rem] hover:border-leaf", values.sector === o.value && "border-leaf bg-moss/40")}>
              <input id={`sector-${o.value}`} type="radio" name="sector" className="mt-1 size-5 accent-[#176B45]" checked={values.sector === o.value} onChange={() => set("sector", o.value as UnitSector)} />
              <span>{o.label}<span className="block text-xs text-muted">{o.hint}</span></span>
            </label>
          ))}
        </div>
        {errors.sector && <p id="sector-error" role="alert" className="mt-1.5 text-sm text-[#a1301f]">{errors.sector}</p>}
      </fieldset>
      <Field id="businessType" label="Jenis kegiatan usaha" required error={errors.businessType} hint="Misalnya: budidaya, pembibitan, penggilingan.">
        {(p) => <input {...p} className={inputClass} type="text" maxLength={80} value={values.businessType} onChange={(e) => set("businessType", e.target.value)} />}
      </Field>
      <Field id="startYear" label="Tahun mulai usaha" required error={errors.startYear}>
        {(p) => <input {...p} className={inputClass} inputMode="numeric" maxLength={4} placeholder="2021" value={values.startYear} onChange={(e) => set("startYear", e.target.value.replace(/\D/g, ""))} />}
      </Field>
      <Field id="operationalStatus" label="Status operasional" required error={errors.operationalStatus} className="sm:col-span-2">
        {(p) => (
          <select {...p} className={inputClass} value={values.operationalStatus} onChange={(e) => set("operationalStatus", e.target.value as OperationalStatus)}>
            {operationalOptions.map((o) => <option key={o.value} value={o.value}>{o.label} — {o.help}</option>)}
          </select>
        )}
      </Field>
      <Field id="description" label="Deskripsi usaha" optional error={errors.description} className="sm:col-span-2">
        {(p) => <textarea {...p} className={cn(inputClass, "min-h-24")} rows={3} maxLength={1000} value={values.description} onChange={(e) => set("description", e.target.value)} />}
      </Field>
    </div>
  );
}

export function UnitLocationFields({ values, errors, set }: P) {
  const t = (id: keyof BusinessFormValues, label: string, o: { required?: boolean; hint?: string } = {}) => (
    <Field id={String(id)} label={label} required={o.required} optional={!o.required} error={errors[id as string]} hint={o.hint}>
      {(p) => <input {...p} className={inputClass} type="text" value={values[id] as string} onChange={(e) => set(id, e.target.value as never)} />}
    </Field>
  );
  return (
    <div className="space-y-5">
      <p className="rounded-lg bg-paper p-3 text-sm">Lokasi usaha dapat berbeda dari domisili petani dan dari lokasi unit usaha lain milik petani yang sama.</p>
      <div className="grid gap-5 sm:grid-cols-2">
        {t("provinceName", "Provinsi", { required: true })}
        {t("regencyName", "Kabupaten/kota", { required: true })}
        {t("districtName", "Kecamatan")}
        {t("villageName", "Desa/kelurahan")}
        <Field id="address" label="Alamat atau keterangan lokasi" optional error={errors.address} className="sm:col-span-2">
          {(p) => <textarea {...p} className={cn(inputClass, "min-h-20")} rows={2} value={values.address} onChange={(e) => set("address", e.target.value)} />}
        </Field>
        <Field id="lat" label="Lintang (opsional)" optional error={errors.lat} hint="Diketik manual, bukan hasil pengukuran. Misalnya: -7.250445">
          {(p) => <input {...p} className={inputClass} inputMode="decimal" value={values.lat} onChange={(e) => set("lat", e.target.value)} />}
        </Field>
        <Field id="lng" label="Bujur (opsional)" optional error={errors.lng} hint="Misalnya: 112.768845">
          {(p) => <input {...p} className={inputClass} inputMode="decimal" value={values.lng} onChange={(e) => set("lng", e.target.value)} />}
        </Field>
      </div>
    </div>
  );
}

export function UnitInfraFields({ values, errors, set }: P) {
  const area = (id: "inputs" | "infrastructure" | "equipment" | "conditionNotes", label: string, hint?: string) => (
    <Field id={id} label={label} optional hint={hint} className="sm:col-span-2">
      {(p) => <textarea {...p} className={cn(inputClass, "min-h-20")} rows={2} value={values[id]} onChange={(e) => set(id, e.target.value)} />}
    </Field>
  );
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {area("inputs", "Sarana produksi", "Misalnya: benih, pakan, pupuk yang dipakai.")}
      {area("infrastructure", "Infrastruktur", "Misalnya: kandang, kolam, saluran air, gudang.")}
      {area("equipment", "Peralatan")}
      <Field id="productionCapacity" label="Kapasitas produksi" optional error={errors.productionCapacity} hint="Angka saja, misalnya: 500 atau 2,5.">
        {(p) => <input {...p} className={inputClass} inputMode="decimal" value={values.productionCapacity} onChange={(e) => set("productionCapacity", e.target.value)} />}
      </Field>
      <Field id="productionCapacityUnit" label="Satuan kapasitas" optional error={errors.productionCapacityUnit} hint="Misalnya: kg per bulan, ekor.">
        {(p) => <><input {...p} list="unit-suggestions" className={inputClass} value={values.productionCapacityUnit} onChange={(e) => set("productionCapacityUnit", e.target.value)} /><datalist id="unit-suggestions">{unitSuggestions.map((u) => <option key={u} value={u} />)}</datalist></>}
      </Field>
      {area("conditionNotes", "Catatan kondisi sarana")}
      <Field id="notes" label="Catatan lain" optional className="sm:col-span-2">
        {(p) => <textarea {...p} className={cn(inputClass, "min-h-20")} rows={2} value={values.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>
    </div>
  );
}
