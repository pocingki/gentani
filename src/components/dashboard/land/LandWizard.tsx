"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Send } from "lucide-react";
import { buildLandCreateInput, emptyLandForm, firstInvalidLandStep, validateLandStep } from "@/features/ipit/land/validation";
import { TENURE_LABEL, USAGE_LABEL } from "@/features/ipit/land/labels";
import { createKeyHolder } from "@/features/ipit/farmers/idempotency";
import type { LandFormValues, LandParcel } from "@/features/ipit/land/types";
import type { FieldErrors } from "@/features/ipit/types";
import { farmerService } from "@/services/ipit/farmers";
import { landService } from "@/services/ipit/land";
import { Stepper } from "@/components/ipit/register/Stepper";
import { FieldError } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { FarmerPicker } from "./FarmerPicker";
import { LandBasicsFields, LandLocationFields } from "./LandFormFields";

const LABELS = ["Petani dan lahan", "Lokasi dan penguasaan", "Tinjau dan simpan"];
const base = "/ipit/dashboard/lahan";

export function LandWizard({ farmerId }: { farmerId?: string }) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<LandFormValues>({ ...emptyLandForm, farmerId: farmerId ?? "" });
  const [farmerMasked, setFarmerMasked] = useState<string | undefined>();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ parcel: LandParcel; demo: boolean; persisted: boolean } | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [stepTick, setStepTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keyFor = useRef(createKeyHolder()).current;

  // Prefill petani dari tautan "Tambah lahan" di detail petani (ID internal, bukan NIK)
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
  useEffect(() => { if (done) document.getElementById("land-done-title")?.focus(); }, [done]);

  function set<K extends keyof LandFormValues>(key: K, value: LandFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }
  const goTo = (n: number) => { setStep(n); setError(null); setErrors({}); setStepTick((t) => t + 1); };
  const isLast = step === LABELS.length - 1;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isLast) {
      const errs = validateLandStep(step, values);
      setErrors(errs);
      if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
      return goTo(step + 1);
    }
    const bad = firstInvalidLandStep(values);
    if (bad >= 0) { goTo(bad); return; }
    setSubmitting(true); setError(null);
    const input = buildLandCreateInput(values);
    const res = await landService.create(input, keyFor(JSON.stringify(input)), { farmerName: values.farmerName });
    setSubmitting(false);
    if (res.kind === "ok") setDone({ parcel: res.data, demo: res.demo, persisted: res.persisted });
    else if (res.kind === "invalid") { setError(res.message); if (res.fieldErrors) setErrors(res.fieldErrors); }
    else if (res.kind === "rejected") setError(res.message);
    else if (res.kind === "unauthenticated") setError("Sesi Anda telah berakhir. Silakan login kembali.");
    else if (res.kind === "forbidden") setError("Akun Anda tidak berhak menambahkan lahan untuk petani ini.");
    else setError(res.message);
  }

  if (done) {
    const { parcel, demo, persisted } = done;
    return (
      <section aria-labelledby="land-done-title" className="space-y-5 rounded-xl border border-mist bg-white p-6 sm:p-8">
        <h1 id="land-done-title" tabIndex={-1} className="font-display text-2xl font-extrabold text-forest outline-none">{demo ? "Simulasi pencatatan lahan selesai (mode demo)" : "Lahan tercatat di server"}</h1>
        <p className="text-[0.95rem]">{persisted ? `Lahan "${parcel.name}" telah diterima server dengan status Belum Diukur.` : `Lahan "${parcel.name}" hanya ada di memori halaman ini dan akan hilang saat dimuat ulang. Tidak ada yang tersimpan permanen.`}</p>
        <p className="text-sm text-muted">ID Lahan diterbitkan oleh server dan belum tersedia. Lahan ini belum diukur; pengukuran GPS dapat dilakukan sekarang atau nanti.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`${base}/${encodeURIComponent(parcel.id)}/ukur`} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Mulai pengukuran GPS</Link>
          <Link href={`${base}/${encodeURIComponent(parcel.id)}`} className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Lihat detail lahan</Link>
          <Link href={base} className="rounded-full border border-[#7d8d82] px-5 py-3 text-sm font-semibold hover:border-leaf">Ke daftar lahan</Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Tambah Lahan" description="Catat lahan yang digunakan atau dikelola petani. Pengukuran GPS dapat menyusul." />
      {landService.isMock && <p className="rounded-xl bg-[#f1ecd6] px-4 py-3 text-sm text-[#5c4d0e]">Mode demo: data tidak disimpan secara permanen dan tidak dikirim ke server.</p>}
      <Stepper current={step} labels={LABELS} />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="mb-6 font-display text-xl font-bold text-forest outline-none">{["Petani dan lahan", "Lokasi dan penguasaan", "Tinjau dan simpan"][step]}</h2>
        <div aria-live="polite" className="sr-only">{Object.keys(errors).length > 0 && `Terdapat ${Object.keys(errors).length} isian yang perlu diperbaiki.`}</div>

        {step === 0 && (
          <div className="space-y-6">
            <FarmerPicker selected={values.farmerId ? { id: values.farmerId, name: values.farmerName || "Petani terpilih", nikMasked: farmerMasked } : null} error={errors.farmerId}
              onSelect={(f) => { set("farmerId", f.id); set("farmerName", f.name); setFarmerMasked(f.nikMasked); }} onClear={() => { set("farmerId", ""); set("farmerName", ""); setFarmerMasked(undefined); }} />
            <LandBasicsFields values={values} errors={errors} set={set} />
          </div>
        )}
        {step === 1 && <LandLocationFields values={values} errors={errors} set={set} />}
        {step === 2 && <Review values={values} masked={farmerMasked} onEdit={goTo} />}

        {error && <div className="mt-6" role="alert"><FieldError>{error}</FieldError></div>}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => goTo(step - 1)} disabled={step === 0 || submitting}
            className={cn("inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf", step === 0 && "hidden sm:invisible sm:inline-flex")}>
            <ArrowLeft aria-hidden className="size-4" /> Kembali
          </button>
          <button type="submit" disabled={submitting} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
            {submitting ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Menyimpan…</> : isLast ? <>Simpan lahan <Send aria-hidden className="size-4" /></> : <>Lanjut <ArrowRight aria-hidden className="size-4" /></>}
          </button>
        </div>
      </form>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) { return (<><dt className="text-muted">{k}</dt><dd>{v || <span className="text-muted">—</span>}</dd></>); }

function Review({ values: v, masked, onEdit }: { values: LandFormValues; masked?: string; onEdit: (s: number) => void }) {
  const optional = [!v.commodity.trim() && "Komoditas", !v.detail.trim() && "Deskripsi lokasi", !v.accessConditions.trim() && "Kondisi akses", !v.hasFormalTitle && "Hak formal (sertifikat)"].filter(Boolean) as string[];
  return (
    <div className="space-y-6">
      <section aria-labelledby="r-a"><div className="mb-2 flex items-center justify-between"><h3 id="r-a" className="font-display text-base font-bold text-forest">Petani dan lahan</h3><button type="button" onClick={() => onEdit(0)} className="text-sm font-semibold text-leaf hover:underline">Ubah<span className="sr-only"> petani dan lahan</span></button></div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <Row k="Petani" v={v.farmerName} /><Row k="NIK" v={masked} /><Row k="Nama lahan" v={v.name} />
          <Row k="Penggunaan" v={v.usages.map((u) => USAGE_LABEL[u] + (v.usages.length > 1 && v.mainUsage === u ? " (utama)" : "")).join(", ")} /><Row k="Komoditas" v={v.commodity} />
        </dl></section>
      <section aria-labelledby="r-b"><div className="mb-2 flex items-center justify-between"><h3 id="r-b" className="font-display text-base font-bold text-forest">Lokasi dan penguasaan</h3><button type="button" onClick={() => onEdit(1)} className="text-sm font-semibold text-leaf hover:underline">Ubah<span className="sr-only"> lokasi dan penguasaan</span></button></div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <Row k="Lokasi" v={[v.villageName, v.districtName, v.regencyName, v.provinceName].filter(Boolean).join(", ")} /><Row k="Deskripsi" v={v.detail} />
          <Row k="Penguasaan" v={v.tenure ? TENURE_LABEL[v.tenure] : ""} /><Row k="Keterangan" v={v.tenureNote} />
          <Row k="Hak formal" v={v.hasFormalTitle === "ya" ? "Ada" : v.hasFormalTitle === "tidak" ? "Tidak ada (tetap dapat dicatat)" : ""} />
        </dl></section>
      <p className="rounded-xl bg-paper p-4 text-sm">Status awal: <strong>Belum Diukur</strong>. Batas dan luas lahan diperoleh dari pengukuran GPS, bukan dari isian ini. Lahan yang belum diukur tidak menghalangi pendampingan petani.</p>
      {optional.length > 0 && <p className="text-sm text-muted">Informasi opsional belum lengkap: {optional.join(", ")}.</p>}
    </div>
  );
}
