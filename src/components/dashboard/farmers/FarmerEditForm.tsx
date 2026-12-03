"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { diffFarmer, formFromFarmer } from "@/features/ipit/farmers/payload";
import { validateChangeReason, validateFarmerIdentity, validateFarmerSectors } from "@/features/ipit/farmers/validation";
import { validateResidence } from "@/features/ipit/validation";
import type { Farmer, FarmerFormValues } from "@/features/ipit/farmers/types";
import type { FieldErrors } from "@/features/ipit/types";
import { farmerService } from "@/services/ipit/farmers";
import { StepResidence } from "@/components/ipit/register/steps";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { StepFarmerIdentity, StepFarmerSectors } from "./FarmerWizardSteps";
import { LoadingNote, ServiceError } from "./ServiceStates";
import { useAsyncResult } from "./useAsync";

export function FarmerEditForm({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => farmerService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat data petani…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data petani" />;
  return <Form farmer={result.data} onReload={reload} />;
}

function Form({ farmer, onReload }: { farmer: Farmer; onReload: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<FarmerFormValues>(() => formFromFarmer(farmer));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const diff = useMemo(() => diffFarmer(farmer, values), [farmer, values]);

  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);

  function set<K extends keyof FarmerFormValues>(key: K, value: FarmerFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: FieldErrors = { ...validateFarmerIdentity(values, { withNik: false }), ...validateResidence(values), ...validateFarmerSectors(values) };
    if (diff.summary.length > 0) { const r = validateChangeReason(reason); if (r) errs.reason = r; }
    setErrors(errs);
    if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
    if (diff.summary.length === 0) return setError({ message: "Belum ada perubahan untuk disimpan." });

    setBusy(true);
    const res = await farmerService.update(farmer.id, { changes: diff.input, reason: reason.trim(), expectedVersion: farmer.version });
    setBusy(false);
    if (res.kind === "ok") {
      toast.push(res.persisted ? "Perubahan data petani disimpan." : "Mode demo: perubahan hanya ada di memori halaman ini dan hilang saat dimuat ulang.");
      router.push(`/ipit/dashboard/petani/${encodeURIComponent(farmer.id)}`);
    } else if (res.kind === "rejected") setError({ message: res.message, conflict: res.code === "VERSION_CONFLICT" });
    else if (res.kind === "invalid") { setError({ message: res.message }); if (res.fieldErrors) setErrors(res.fieldErrors); }
    else if (res.kind === "unauthenticated") setError({ message: "Sesi Anda telah berakhir. Silakan login kembali." });
    else if (res.kind === "forbidden") setError({ message: "Akun Anda tidak berwenang mengubah data ini. Perubahan data identitas memerlukan otorisasi server." });
    else setError({ message: res.message });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Ubah data: ${farmer.fullName}`} description="Setiap perubahan dicatat di riwayat audit beserta alasannya." />
      <form ref={formRef} noValidate onSubmit={submit} className="space-y-8 rounded-xl border border-mist bg-white p-5 sm:p-8">
        <section aria-labelledby="e-id"><h2 id="e-id" className="mb-4 font-display text-lg font-bold text-forest">Identitas</h2>
          <div className="mb-5 rounded-lg bg-paper p-3 text-sm"><span className="text-muted">NIK: </span><span className="font-mono">{farmer.nikMasked}</span>
            <p className="mt-1 text-xs text-muted">NIK tidak dapat diubah dari formulir ini. Koreksi NIK memerlukan proses terkontrol oleh administrator di server.</p></div>
          <StepFarmerIdentity values={values} errors={errors} set={set} nikEditable={false} />
        </section>
        <section aria-labelledby="e-addr"><h2 id="e-addr" className="mb-4 font-display text-lg font-bold text-forest">Alamat</h2>
          <StepResidence values={values} errors={errors} set={(k, v) => set(k, v)} /></section>
        <section aria-labelledby="e-sec"><h2 id="e-sec" className="mb-4 font-display text-lg font-bold text-forest">Sektor usaha</h2>
          <StepFarmerSectors values={values} errors={errors} set={set} /></section>

        <section aria-labelledby="e-chg" className="space-y-4 border-t border-mist pt-6">
          <h2 id="e-chg" className="font-display text-lg font-bold text-forest">Ringkasan perubahan</h2>
          {diff.summary.length === 0 ? <p className="text-sm text-muted">Belum ada perubahan.</p> : (
            <ul className="space-y-1.5 text-sm">
              {diff.summary.map((c) => <li key={c.field}><strong>{c.field}</strong>: <span className="text-muted">{c.previous}</span> → {c.next}</li>)}
            </ul>
          )}
          <Field id="reason" label="Alasan perubahan" required={diff.summary.length > 0} error={errors.reason} hint="Dicatat di audit bersama pelaksana dan waktu. Riwayat nilai lama tetap tersimpan.">
            {(p) => <textarea {...p} className={cn(inputClass, "min-h-24")} rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setErrors((x) => { const { reason: _r, ...rest } = x; void _r; return rest; }); }} />}
          </Field>
          <p className="text-xs text-muted">Perubahan data sensitif (mis. nama atau tanggal lahir) dapat memerlukan otorisasi server. Pendamping aktif tidak diubah dari sini.</p>
        </section>

        {error && (
          <div role="alert"><FieldError>{error.message}</FieldError>
            {error.conflict && <button type="button" onClick={onReload} className="mt-2 text-sm font-semibold text-leaf hover:underline">Muat ulang data terbaru</button>}</div>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <button type="button" onClick={() => router.push(`/ipit/dashboard/petani/${encodeURIComponent(farmer.id)}`)} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf">Batal</button>
          <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
            {busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Menyimpan…</> : "Simpan perubahan"}
          </button>
        </div>
      </form>
    </div>
  );
}
