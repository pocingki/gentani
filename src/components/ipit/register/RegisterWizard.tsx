"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Send } from "lucide-react";
import { cn } from "@/lib/cn";
import { documentRequirements } from "@/config/ipit";
import {
  STEP_COUNT,
  emptyValues,
  validateFile,
  validateStep,
} from "@/features/ipit/validation";
import type { DocumentFiles, FieldErrors, RegistrationValues } from "@/features/ipit/types";
import { submitRegistration } from "@/services/ipit/registration.service";
import { blockingMessage, prepareImage } from "@/features/ipit/image-client";
import { ServiceConfigNotice } from "@/components/portal/ServiceConfigNotice";
import { FieldError } from "@/components/ui/form";
import { STEP_LABELS, Stepper } from "./Stepper";
import { StepDocuments, StepEducation, StepIdentity, StepResidence } from "./steps";
import { StepReview } from "./StepReview";
import { Confirmation } from "./Confirmation";

const STEP_TITLES = [
  "Identitas pribadi",
  "Informasi domisili",
  "Pendidikan dan aktivitas",
  "Dokumen persyaratan",
  "Ringkasan dan persetujuan",
];

export function RegisterWizard({ revision = false }: { revision?: boolean }) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<RegistrationValues>(emptyValues);
  const [files, setFiles] = useState<DocumentFiles>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState<{ registrationNumber: string } | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [stepTick, setStepTick] = useState(0);

  // Pindahkan fokus ke judul langkah setiap kali langkah berubah
  useEffect(() => {
    if (stepTick === 0) return;
    headingRef.current?.focus();
    headingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [stepTick]);

  // Setelah validasi gagal, fokus ke isian pertama yang bermasalah
  useEffect(() => {
    if (focusTick === 0) return;
    const el = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.focus();
  }, [focusTick]);

  // Setelah terkirim, fokus ke judul konfirmasi
  useEffect(() => {
    if (done) document.getElementById("konfirmasi-title")?.focus();
  }, [done]);

  function set<K extends keyof RegistrationValues>(key: K, value: RegistrationValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const { [key as string]: _removed, ...rest } = e;
      void _removed;
      return rest;
    });
  }

  async function onFile(id: string, original: File) {
    const req = documentRequirements.find((r) => r.id === id);
    if (!req) return;
    // Foto diperkecil dulu (batas ukuran berlaku untuk hasil kompresi), lalu kualitasnya diperiksa (buram/gelap/silau/terlalu kecil).
    const typeMsg = req.accept.includes(original.type) ? null : validateFile(original, req);
    const { file, issues } = typeMsg ? { file: original, issues: [] } : await prepareImage(original, id);
    const msg = typeMsg ?? validateFile(file, req) ?? blockingMessage(issues);
    if (msg) {
      setErrors((e) => ({ ...e, [id]: msg }));
      return;
    }
    setFiles((f) => ({ ...f, [id]: file }));
    setErrors((e) => {
      const { [id]: _removed, ...rest } = e;
      void _removed;
      return rest;
    });
  }

  function onRemove(id: string) {
    setFiles((f) => ({ ...f, [id]: null }));
  }

  function goTo(next: number) {
    setStep(next);
    setStepTick((t) => t + 1);
  }

  function handleNext() {
    const e = validateStep(step, values, files);
    setErrors(e);
    if (Object.keys(e).length) {
      setFocusTick((t) => t + 1);
      return;
    }
    goTo(step + 1);
  }

  async function handleSubmit() {
    setSubmitError(null);
    // Validasi ulang seluruh langkah; kembali ke langkah pertama yang bermasalah
    for (let s = 0; s < STEP_COUNT; s++) {
      const e = validateStep(s, values, files);
      if (Object.keys(e).length) {
        setErrors(e);
        if (s !== step) goTo(s);
        setFocusTick((t) => t + 1);
        return;
      }
    }
    setSubmitting(true);
    let res: Awaited<ReturnType<typeof submitRegistration>>;
    try {
      res = await submitRegistration(values, files);
    } catch {
      res = { ok: false, message: "Terjadi kesalahan saat mengirim. Coba lagi." };
    } finally {
      setSubmitting(false); // tombol & formulir tidak pernah terkunci permanen
    }
    if (res.ok) {
      setDone({ registrationNumber: res.registrationNumber });
    } else {
      setSubmitError(res.message);
      if (res.fieldErrors) setErrors(res.fieldErrors);
    }
  }

  if (done) {
    return <Confirmation registrationNumber={done.registrationNumber} />;
  }

  const isLast = step === STEP_COUNT - 1;

  return (
    <div className="space-y-8">
      <ServiceConfigNotice />
      {revision && (
        <p role="note" className="rounded-xl border border-mist bg-white px-4 py-3 text-sm text-muted">
          Data pendaftaran sebelumnya tidak dimuat otomatis ke formulir. Isi ulang formulir lengkap
          sesuai catatan perbaikan dari admin, lalu kirim kembali.
        </p>
      )}

      <Stepper current={step} />

      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (isLast) void handleSubmit();
          else handleNext();
        }}
        className="rounded-3xl border border-mist bg-white p-5 sm:p-9"
      >
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="mb-6 text-2xl font-extrabold text-forest outline-none sm:text-[1.7rem]"
        >
          {STEP_TITLES[step]}
        </h2>

        {/* Ringkasan galat untuk pembaca layar */}
        <div aria-live="polite" className="sr-only">
          {Object.keys(errors).length > 0 && `Terdapat ${Object.keys(errors).length} isian yang perlu diperbaiki.`}
        </div>

        {step === 0 && <StepIdentity values={values} errors={errors} set={set} />}
        {step === 1 && <StepResidence values={values} errors={errors} set={set} />}
        {step === 2 && <StepEducation values={values} errors={errors} set={set} />}
        {step === 3 && <StepDocuments files={files} errors={errors} onFile={onFile} onRemove={onRemove} />}
        {step === 4 && (
          <StepReview values={values} files={files} errors={errors} set={set} onEdit={goTo} />
        )}

        {submitError && (
          <div className="mt-6">
            <FieldError>{submitError}</FieldError>
          </div>
        )}

        <div className="mt-9 flex flex-col-reverse gap-3 border-t border-mist pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => goTo(step - 1)}
            disabled={step === 0 || submitting}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-full border border-[#7d8d82] px-6 py-3.5 text-[0.95rem] font-semibold text-ink transition-colors hover:border-leaf hover:text-leaf",
              step === 0 && "hidden sm:invisible sm:inline-flex",
            )}
          >
            <ArrowLeft aria-hidden className="size-4" /> Kembali
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-leaf px-7 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-forest disabled:opacity-70"
          >
            {submitting ? (
              <>
                <LoaderCircle aria-hidden className="size-4 animate-spin" /> Mengirim…
              </>
            ) : isLast ? (
              <>
                Kirim Pendaftaran <Send aria-hidden className="size-4" />
              </>
            ) : (
              <>
                Lanjut: {STEP_LABELS[step + 1]} <ArrowRight aria-hidden className="size-4" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
