"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Send } from "lucide-react";
import { firstInvalidStep, validateEvidenceFile, validateFarmerStep, emptyFarmerForm, FARMER_STEP_COUNT } from "@/features/ipit/farmers/validation";
import { buildCreateInput } from "@/features/ipit/farmers/payload";
import { createKeyHolder } from "@/features/ipit/farmers/idempotency";
import type { DuplicateCheckResult, Farmer, FarmerFormValues } from "@/features/ipit/farmers/types";
import type { FieldErrors } from "@/features/ipit/types";
import { farmerService } from "@/services/ipit/farmers";
import { Stepper } from "@/components/ipit/register/Stepper";
import { StepResidence } from "@/components/ipit/register/steps";
import { FieldError } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { CapacityBanner } from "./CapacityBanner";
import { DuplicateNotice } from "./DuplicateNotice";
import { StepFarmerConsent, StepFarmerIdentity, StepFarmerReview, StepFarmerSectors } from "./FarmerWizardSteps";

const LABELS = ["Identitas", "Alamat", "Persetujuan", "Sektor usaha", "Tinjau dan kirim"];
const TITLES = ["Identitas petani", "Alamat petani", "Persetujuan petani", "Sektor usaha", "Tinjau dan kirim"];

type Done = { farmer: Farmer; demo: boolean; persisted: boolean; evidenceWarning: string | null };

export function FarmerWizard() {
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<FarmerFormValues>(emptyFarmerForm);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | undefined>();
  const [checking, setChecking] = useState(false);
  const [dup, setDup] = useState<{ sig: string; result: DuplicateCheckResult } | null>(null);
  const [dupFailed, setDupFailed] = useState(false);
  const [dupAck, setDupAck] = useState(false);
  const [dupReason, setDupReason] = useState("");
  const [dupReasonError, setDupReasonError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; code?: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [stepTick, setStepTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  const keyFor = useRef(createKeyHolder()).current;

  useEffect(() => { if (stepTick) { headingRef.current?.focus(); headingRef.current?.scrollIntoView({ block: "start" }); } }, [stepTick]);
  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  useEffect(() => { if (done) document.getElementById("farmer-done-title")?.focus(); }, [done]);

  const identitySig = `${values.nik}|${values.fullName.trim().toLowerCase()}|${values.birthDate}`;
  const activeDup = dup && dup.sig === identitySig ? dup.result : null;

  function set<K extends keyof FarmerFormValues>(key: K, value: FarmerFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }
  const goTo = (n: number) => { setStep(n); setStepTick((t) => t + 1); };

  function onFile(f: File) {
    const msg = validateEvidenceFile(f);
    if (msg) return setFileError(msg);
    setFileError(undefined); setFile(f);
  }

  async function handleNext() {
    const e = validateFarmerStep(step, values);
    setErrors(e);
    if (Object.keys(e).length) return setFocusTick((t) => t + 1);

    if (step === 0) {
      // Pemeriksaan duplikat (UX saja; server memeriksa ulang). Diulang bila identitas berubah.
      let result = activeDup;
      if (!result && !dupFailed) {
        setChecking(true);
        const r = await farmerService.checkDuplicate({ nik: values.nik.trim(), fullName: values.fullName.trim(), birthDate: values.birthDate });
        setChecking(false);
        if (r.kind === "ok") { result = r.data; setDup({ sig: identitySig, result: r.data }); setDupAck(false); setDupFailed(false); }
        else setDupFailed(true);
      }
      if (result && result.status !== "none") {
        if (result.status === "exact" && !(result.canRequestReview && isAdmin && dupAck)) return;
        if (result.status === "exact" && dupReason.trim().length < 5) return setDupReasonError("Alasan peninjauan wajib diisi (minimal 5 karakter).");
        if (result.status === "possible" && !dupAck) return;
      }
    }
    goTo(step + 1);
  }

  async function handleSubmit() {
    setSubmitError(null);
    const bad = firstInvalidStep(values);
    if (bad !== -1) { setErrors(validateFarmerStep(bad, values)); goTo(bad); setFocusTick((t) => t + 1); return; }
    const review = activeDup?.status === "exact" && dupAck && isAdmin ? dupReason : undefined;
    const input = buildCreateInput(values, review);
    setSubmitting(true);
    // Kunci idempotensi bertahan untuk retry dengan data sama; berubah bila data berubah. NIK tidak ikut di signature.
    const key = keyFor(JSON.stringify({ ...input, nik: input.nik.length }));
    const res = await farmerService.create(input, key);
    if (res.kind !== "ok") {
      setSubmitting(false);
      if (res.kind === "invalid") { setSubmitError({ message: res.message }); if (res.fieldErrors) setErrors(res.fieldErrors); }
      else if (res.kind === "rejected") setSubmitError({ message: res.message, code: res.code });
      else if (res.kind === "unauthenticated") setSubmitError({ message: "Sesi Anda telah berakhir. Silakan login kembali." });
      else if (res.kind === "forbidden") setSubmitError({ message: "Akun Anda tidak berhak mendaftarkan petani." });
      else setSubmitError({ message: res.message });
      return;
    }
    let evidenceWarning: string | null = null;
    if (file && !res.demo) {
      const up = await farmerService.uploadConsentEvidence(res.data.id, file);
      if (up.kind !== "ok") evidenceWarning = "Pendaftaran terkirim, tetapi bukti persetujuan gagal diunggah. Unggah ulang dari halaman detail petani, tab Dokumen dan persetujuan.";
    }
    setSubmitting(false);
    // Kosongkan NIK dari state setelah terkirim
    setValues((v) => ({ ...v, nik: "" }));
    setDone({ farmer: res.data, demo: res.demo, persisted: res.persisted, evidenceWarning });
  }

  if (done) return <Confirmation done={done} hasFile={!!file} />;

  const isLast = step === FARMER_STEP_COUNT - 1;
  const showDup = step === 0 && activeDup && activeDup.status !== "none";

  return (
    <div className="space-y-6">
      <PageHeader title="Tambah Petani" description="Daftarkan petani baru. Pastikan persetujuan petani sudah diperoleh." />
      <CapacityBanner />
      <Stepper current={step} labels={LABELS} />

      <form ref={formRef} noValidate onSubmit={(e) => { e.preventDefault(); if (isLast) void handleSubmit(); else void handleNext(); }}
        className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="mb-6 font-display text-2xl font-extrabold text-forest outline-none">{TITLES[step]}</h2>
        <div aria-live="polite" className="sr-only">{Object.keys(errors).length > 0 && `Terdapat ${Object.keys(errors).length} isian yang perlu diperbaiki.`}</div>

        {step === 0 && <StepFarmerIdentity values={values} errors={errors} set={set} />}
        {step === 1 && <StepResidence values={values} errors={errors} set={(k, v) => set(k, v)} />}
        {step === 2 && <StepFarmerConsent values={values} errors={errors} set={set} file={file} fileError={fileError} onFile={onFile} onRemoveFile={() => setFile(null)} />}
        {step === 3 && <StepFarmerSectors values={values} errors={errors} set={set} />}
        {step === 4 && (
          <>
            {dupFailed && <p role="note" className="mb-4 rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-3 text-sm text-[#5c4d0e]">Pemeriksaan duplikat awal tidak dapat dilakukan. Server tetap memeriksa saat pendaftaran dikirim.</p>}
            {farmerService.isMock && <p role="note" className="mb-4 rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-3 text-sm text-[#5c4d0e]"><strong>Mode demo.</strong> Pengiriman tidak menyimpan data secara permanen dan tidak menghasilkan ID Petani nasional.</p>}
            <StepFarmerReview values={values} file={file} onEdit={goTo} />
          </>
        )}

        {showDup && activeDup && (
          <div className="mt-6">
            <DuplicateNotice result={activeDup} isAdmin={isAdmin} ack={dupAck} onAck={setDupAck} reason={dupReason} onReason={(v) => { setDupReason(v); setDupReasonError(undefined); }} reasonError={dupReasonError} />
          </div>
        )}

        {submitError && (
          <div className="mt-6" role="alert">
            <FieldError>{submitError.message}</FieldError>
            {submitError.code === "DUPLICATE_NIK" && <button type="button" onClick={() => goTo(0)} className="mt-2 text-sm font-semibold text-leaf hover:underline">Periksa kembali identitas</button>}
          </div>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => goTo(step - 1)} disabled={step === 0 || submitting}
            className={cn("inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf", step === 0 && "hidden sm:invisible sm:inline-flex")}>
            <ArrowLeft aria-hidden className="size-4" /> Kembali
          </button>
          <button type="submit" disabled={submitting || checking}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
            {submitting || checking ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> {checking ? "Memeriksa duplikat…" : "Mengirim…"}</>
              : isLast ? <>Kirim pendaftaran <Send aria-hidden className="size-4" /></>
              : <>Lanjut <ArrowRight aria-hidden className="size-4" /></>}
          </button>
        </div>
      </form>
    </div>
  );
}

function Confirmation({ done, hasFile }: { done: Done; hasFile: boolean }) {
  const { farmer, demo, persisted } = done;
  return (
    <section aria-labelledby="farmer-done-title" className="space-y-5 rounded-xl border border-mist bg-white p-6 sm:p-8">
      <h1 id="farmer-done-title" tabIndex={-1} className="font-display text-2xl font-extrabold text-forest outline-none">
        {demo ? "Simulasi pendaftaran selesai (mode demo)" : "Pendaftaran petani diterima server"}
      </h1>
      <p className="text-[0.95rem]">
        {persisted
          ? `Data ${farmer.fullName} telah diterima server dengan status "Diajukan".`
          : `Data ${farmer.fullName} hanya ada di memori halaman ini dan akan hilang saat dimuat ulang. Tidak ada yang tersimpan permanen atau terkirim ke server.`}
      </p>
      <p className="text-sm text-muted">ID Petani nasional belum diterbitkan. ID hanya diterbitkan setelah pendaftaran disetujui melalui proses yang berlaku.</p>
      {hasFile && demo && <p className="text-sm text-muted">Bukti persetujuan tidak diunggah pada mode demo.</p>}
      {done.evidenceWarning && <p role="alert" className="text-sm font-medium text-[#a1301f]">{done.evidenceWarning}</p>}
      <div className="flex flex-wrap gap-3">
        <Link href={`/ipit/dashboard/petani/${encodeURIComponent(farmer.id)}`} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Lihat detail petani</Link>
        <Link href="/ipit/dashboard/petani" className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Ke daftar petani</Link>
      </div>
    </section>
  );
}
