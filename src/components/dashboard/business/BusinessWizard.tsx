"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Send } from "lucide-react";
import { OPERATIONAL_LABEL, SECTOR_LABEL } from "@/features/ipit/business/labels";
import type { BusinessFormValues, BusinessUnit } from "@/features/ipit/business/types";
import { buildBusinessCreateInput, emptyBusinessForm, firstInvalidUnitStep, validateUnitStep } from "@/features/ipit/business/validation";
import { createKeyHolder } from "@/features/ipit/farmers/idempotency";
import type { FieldErrors } from "@/features/ipit/types";
import { businessService } from "@/services/ipit/business";
import { farmerService } from "@/services/ipit/farmers";
import { Stepper } from "@/components/ipit/register/Stepper";
import { FieldError } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { FarmerPicker } from "../land/FarmerPicker";
import { UnitBasicsFields, UnitInfraFields, UnitLocationFields } from "./BusinessFormFields";
import { LandPicker } from "./LandPicker";

import { LocalCameraPhotos, uploadLocalPhotos, type LocalCameraPhoto } from "../rewards/CameraPhotos";
const LABELS = ["Identitas unit", "Lokasi usaha", "Lahan dan sarana", "Tinjau dan simpan"];
const base = "/ipit/dashboard/unit-usaha";

export function BusinessWizard({ farmerId }: { farmerId?: string }) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<BusinessFormValues>({ ...emptyBusinessForm, farmerId: farmerId ?? "" });
  const [farmerMasked, setFarmerMasked] = useState<string | undefined>();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ unit: BusinessUnit; photoWarning: string | null } | null>(null);
  const [photos, setPhotos] = useState<LocalCameraPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | undefined>();
  const [focusTick, setFocusTick] = useState(0);
  const [stepTick, setStepTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keyFor = useRef(createKeyHolder()).current;

  useEffect(() => {
    if (!farmerId) return;
    let cancelled = false;
    farmerService.get(farmerId).then((r) => {
      if (cancelled) return;
      if (r.kind === "ok") { setValues((v) => ({ ...v, farmerId: r.data.id, farmerName: r.data.fullName })); setFarmerMasked(r.data.nikMasked); }
      else setValues((v) => ({ ...v, farmerId: "", farmerName: "" }));
    });
    return () => { cancelled = true; };
  }, [farmerId]);
  useEffect(() => { if (stepTick) { headingRef.current?.focus(); headingRef.current?.scrollIntoView({ block: "start" }); } }, [stepTick]);
  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  useEffect(() => { if (done) document.getElementById("unit-done-title")?.focus(); }, [done]);

  function set<K extends keyof BusinessFormValues>(key: K, value: BusinessFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }
  const goTo = (n: number) => { setStep(n); setError(null); setErrors({}); setStepTick((t) => t + 1); };
  const isLast = step === LABELS.length - 1;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isLast) {
      const errs = validateUnitStep(step, values);
      setErrors(errs);
      if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
      return goTo(step + 1);
    }
    const bad = firstInvalidUnitStep(values);
    if (bad >= 0) { goTo(bad); return; }
    if (photos.length < 1) { setPhotoError("Ambil minimal 1 foto unit usaha dengan kamera aplikasi."); document.getElementById("cam-photos-title")?.scrollIntoView({ block: "center" }); return; }
    setSubmitting(true); setError(null);
    const input = buildBusinessCreateInput(values);
    const res = await businessService.create(input, keyFor(JSON.stringify(input)));
    if (res.kind === "ok") {
      const failed = await uploadLocalPhotos("business-units", res.data.id, photos);
      setSubmitting(false);
      setDone({ unit: res.data, photoWarning: failed ? `${failed} foto unit usaha gagal diunggah. Ambil ulang dari halaman detail unit usaha.` : null });
      return;
    }
    setSubmitting(false);
    if (res.kind === "invalid") { setError(res.message); if (res.fieldErrors) setErrors(res.fieldErrors); }
    else if (res.kind === "rejected") setError(res.message);
    else if (res.kind === "unauthenticated") setError("Sesi Anda telah berakhir. Silakan login kembali.");
    else if (res.kind === "forbidden") setError("Akun Anda tidak berhak menambahkan unit usaha untuk petani ini.");
    else setError(res.message);
  }

  if (done) {
    const { unit } = done;
    return (
      <section aria-labelledby="unit-done-title" className="space-y-5 rounded-xl border border-mist bg-white p-6 sm:p-8">
        <h1 id="unit-done-title" tabIndex={-1} className="font-display text-2xl font-extrabold text-forest outline-none">Unit usaha tercatat di server</h1>
        <p className="text-[0.95rem]">{`Unit usaha "${unit.name}" telah diterima server.`}</p>
        {done.photoWarning && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-[#8a5a00]">{done.photoWarning}</p>}
        <p className="text-sm text-muted">Langkah berikutnya: tambahkan komoditas, lalu siklus produksi, dari halaman detail unit usaha.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`${base}/${encodeURIComponent(unit.id)}`} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Lihat detail dan tambah komoditas</Link>
          <Link href={base} className="rounded-full border border-[#7d8d82] px-5 py-3 text-sm font-semibold hover:border-leaf">Ke daftar unit usaha</Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Tambah Unit Usaha" description="Catat unit usaha petani. Komoditas dan siklus produksi ditambahkan setelah unit tersimpan." />
      <Stepper current={step} labels={LABELS} />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="mb-6 font-display text-xl font-bold text-forest outline-none">{LABELS[step]}</h2>
        <div aria-live="polite" className="sr-only">{Object.keys(errors).length > 0 && `Terdapat ${Object.keys(errors).length} isian yang perlu diperbaiki.`}</div>

        {step === 0 && (
          <div className="space-y-6">
            <FarmerPicker selected={values.farmerId ? { id: values.farmerId, name: values.farmerName || "Petani terpilih", nikMasked: farmerMasked } : null} error={errors.farmerId}
              onSelect={(f) => { set("farmerId", f.id); set("farmerName", f.name); setFarmerMasked(f.nikMasked); set("landParcelIds", []); }}
              onClear={() => { set("farmerId", ""); set("farmerName", ""); setFarmerMasked(undefined); set("landParcelIds", []); }} />
            <UnitBasicsFields values={values} errors={errors} set={set} />
          </div>
        )}
        {step === 1 && <UnitLocationFields values={values} errors={errors} set={set} />}
        {step === 2 && (
          <div className="space-y-8">
            <section aria-labelledby="w-lahan">
              <h3 id="w-lahan" className="font-display text-base font-bold text-forest">Hubungkan dengan lahan (opsional)</h3>
              <p className="mb-3 mt-1 text-sm text-muted">Pilih dari lahan petani yang sudah terdaftar. Tidak ada data lahan baru yang dibuat di sini.</p>
              <LandPicker farmerId={values.farmerId} selected={values.landParcelIds} name="wl" onToggle={(id, on) => set("landParcelIds", on ? [...values.landParcelIds, id] : values.landParcelIds.filter((x) => x !== id))} />
            </section>
            <section aria-labelledby="w-sarana">
              <h3 id="w-sarana" className="mb-3 font-display text-base font-bold text-forest">Sarana, infrastruktur, dan kapasitas (opsional)</h3>
              <UnitInfraFields values={values} errors={errors} set={set} />
            </section>
          </div>
        )}
        {step === 3 && <><Review values={values} masked={farmerMasked} onEdit={goTo} />
          <div className="mt-6"><LocalCameraPhotos what="unit usaha" photos={photos} onChange={(p) => { setPhotos(p); setPhotoError(undefined); }} error={photoError} /></div></>}

        {error && <div className="mt-6" role="alert"><FieldError>{error}</FieldError></div>}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => goTo(step - 1)} disabled={step === 0 || submitting}
            className={cn("inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf", step === 0 && "hidden sm:invisible sm:inline-flex")}>
            <ArrowLeft aria-hidden className="size-4" /> Kembali
          </button>
          <button type="submit" disabled={submitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
            {submitting ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Menyimpan…</> : isLast ? <>Simpan unit usaha <Send aria-hidden className="size-4" /></> : <>Lanjut <ArrowRight aria-hidden className="size-4" /></>}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Bagian ringkasan (didefinisikan di tingkat modul: komponen yang dibuat saat render kehilangan state di setiap render). */
function Sec({ id, title, step, onEdit, children }: { id: string; title: string; step: number; onEdit: (s: number) => void; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}><div className="mb-2 flex items-center justify-between"><h3 id={id} className="font-display text-base font-bold text-forest">{title}</h3><button type="button" onClick={() => onEdit(step)} className="text-sm font-semibold text-leaf hover:underline">Ubah<span className="sr-only"> {title}</span></button></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">{children}</dl></section>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) { return (<><dt className="text-muted">{k}</dt><dd>{v || <span className="text-muted">—</span>}</dd></>); }
function Review({ values: v, masked, onEdit }: { values: BusinessFormValues; masked?: string; onEdit: (s: number) => void }) {
  return (
    <div className="space-y-6">
      <Sec onEdit={onEdit} id="r-a" title="Identitas unit" step={0}>
        <Row k="Petani" v={v.farmerName} /><Row k="NIK" v={masked} /><Row k="Nama unit" v={v.name} /><Row k="Sektor" v={v.sector ? SECTOR_LABEL[v.sector] : ""} />
        <Row k="Jenis kegiatan" v={v.businessType} /><Row k="Tahun mulai" v={v.startYear} /><Row k="Status operasional" v={v.operationalStatus ? OPERATIONAL_LABEL[v.operationalStatus] : ""} /><Row k="Deskripsi" v={v.description} />
      </Sec>
      <Sec onEdit={onEdit} id="r-b" title="Lokasi usaha" step={1}>
        <Row k="Lokasi" v={[v.villageName, v.districtName, v.regencyName, v.provinceName].filter(Boolean).join(", ")} /><Row k="Alamat" v={v.address} /><Row k="Koordinat" v={v.lat && v.lng ? `${v.lat}, ${v.lng}` : ""} />
      </Sec>
      <Sec onEdit={onEdit} id="r-c" title="Lahan dan sarana" step={2}>
        <Row k="Lahan terhubung" v={v.landParcelIds.length ? `${v.landParcelIds.length} lahan` : "Tidak ada (unit tetap dapat disimpan)"} />
        <Row k="Sarana produksi" v={v.inputs} /><Row k="Infrastruktur" v={v.infrastructure} /><Row k="Peralatan" v={v.equipment} />
        <Row k="Kapasitas" v={v.productionCapacity ? `${v.productionCapacity} ${v.productionCapacityUnit}` : ""} />
      </Sec>
      <p className="rounded-lg bg-paper p-3 text-sm">Komoditas dan siklus produksi belum diisi pada tahap ini. Tambahkan dari halaman detail setelah unit tersimpan.</p>
    </div>
  );
}
