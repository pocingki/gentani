"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { diffLand, formFromParcel } from "@/features/ipit/land/payload";
import { validateLandBasics, validateLandLocation } from "@/features/ipit/land/validation";
import { validateChangeReason } from "@/features/ipit/farmers/validation";
import type { LandFormValues, LandParcel } from "@/features/ipit/land/types";
import type { FieldErrors } from "@/features/ipit/types";
import { landService } from "@/services/ipit/land";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { LandBasicsFields, LandLocationFields } from "./LandFormFields";

export function LandEditForm({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => landService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat data lahan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data lahan" />;
  return <Form parcel={result.data} onReload={reload} />;
}

function Form({ parcel, onReload }: { parcel: LandParcel; onReload: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<LandFormValues>(() => formFromParcel(parcel));
  const [deactivate, setDeactivate] = useState(false);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const diff = useMemo(() => diffLand(parcel, values), [parcel, values]);
  const changed = diff.summary.length > 0 || deactivate;

  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  function set<K extends keyof LandFormValues>(key: K, value: LandFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }
  const back = `/ipit/dashboard/lahan/${encodeURIComponent(parcel.id)}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: FieldErrors = { ...validateLandBasics({ ...values, farmerId: values.farmerId || parcel.farmerId }), ...validateLandLocation(values) };
    if (changed) { const r = validateChangeReason(reason); if (r) errs.reason = r; }
    setErrors(errs);
    if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
    if (!changed) return setError({ message: "Belum ada perubahan untuk disimpan." });
    setBusy(true);
    const changes = { ...diff.input, ...(deactivate ? { status: "tidak-aktif" as const } : {}) };
    const res = await landService.update(parcel.id, { changes, reason: reason.trim(), expectedVersion: parcel.version });
    setBusy(false);
    if (res.kind === "ok") { toast.push(res.persisted ? "Data lahan disimpan." : "Mode demo: perubahan hanya ada di memori halaman ini dan hilang saat dimuat ulang."); router.push(back); }
    else if (res.kind === "rejected") setError({ message: res.message, conflict: res.code === "VERSION_CONFLICT" });
    else if (res.kind === "invalid") { setError({ message: res.message }); if (res.fieldErrors) setErrors(res.fieldErrors); }
    else if (res.kind === "unauthenticated") setError({ message: "Sesi Anda telah berakhir. Silakan login kembali." });
    else if (res.kind === "forbidden") setError({ message: "Akun Anda tidak berwenang mengubah data lahan ini." });
    else setError({ message: res.message });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Ubah lahan: ${parcel.name}`} description="Informasi lahan. Batas dan luas hanya berubah lewat pengukuran GPS agar riwayat revisi geometri terjaga." />
      <form ref={formRef} noValidate onSubmit={submit} className="space-y-8 rounded-xl border border-mist bg-white p-5 sm:p-8">
        <section aria-labelledby="e-b"><h2 id="e-b" className="mb-4 font-display text-lg font-bold text-forest">Informasi lahan</h2>
          <p className="mb-4 rounded-lg bg-paper p-3 text-sm">Petani: <strong>{parcel.farmerName}</strong>. Petani pemilik lahan tidak dapat diubah dari formulir ini.</p>
          <LandBasicsFields values={values} errors={errors} set={set} /></section>
        <section aria-labelledby="e-l"><h2 id="e-l" className="mb-4 font-display text-lg font-bold text-forest">Lokasi dan penguasaan</h2>
          <LandLocationFields values={values} errors={errors} set={set} /></section>
        {parcel.status !== "tidak-aktif" && (
          <section aria-labelledby="e-d" className="rounded-xl border border-mist p-4">
            <h2 id="e-d" className="font-display text-base font-bold text-forest">Status lahan</h2>
            <label htmlFor="deactivate" className="mt-2 flex cursor-pointer items-start gap-3 text-[0.95rem]">
              <input id="deactivate" type="checkbox" className="mt-1 size-5 accent-[#176B45]" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} />
              <span>Tandai lahan tidak aktif (tidak lagi digunakan atau dikelola petani). Riwayat tetap tersimpan.</span>
            </label>
          </section>
        )}
        <section aria-labelledby="e-c" className="space-y-4 border-t border-mist pt-6">
          <h2 id="e-c" className="font-display text-lg font-bold text-forest">Ringkasan perubahan</h2>
          {!changed ? <p className="text-sm text-muted">Belum ada perubahan.</p> : (
            <ul className="space-y-1.5 text-sm">
              {diff.summary.map((c) => <li key={c.field}><strong>{c.field}</strong>: <span className="text-muted">{c.previous}</span> → {c.next}</li>)}
              {deactivate && <li><strong>Status lahan</strong>: <span className="text-muted">Aktif</span> → Tidak Aktif</li>}
            </ul>
          )}
          <Field id="reason" label="Alasan perubahan" required={changed} error={errors.reason} hint="Dicatat di audit bersama pelaksana dan waktu.">
            {(p) => <textarea {...p} className={cn(inputClass, "min-h-24")} rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setErrors((x) => { const { reason: _r, ...rest } = x; void _r; return rest; }); }} />}
          </Field>
        </section>
        {error && <div role="alert"><FieldError>{error.message}</FieldError>{error.conflict && <button type="button" onClick={onReload} className="mt-2 text-sm font-semibold text-leaf hover:underline">Muat ulang data terbaru</button>}</div>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <button type="button" onClick={() => router.push(back)} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#7d8d82] px-6 text-[0.95rem] font-semibold hover:border-leaf hover:text-leaf">Batal</button>
          <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-leaf px-7 text-[0.95rem] font-semibold text-white hover:bg-forest disabled:opacity-70">
            {busy ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Menyimpan…</> : "Simpan perubahan"}
          </button>
        </div>
      </form>
    </div>
  );
}
