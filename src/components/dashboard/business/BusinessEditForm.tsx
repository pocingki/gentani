"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { isImportantChange } from "@/features/ipit/business/rules";
import { diffUnit, formFromUnit } from "@/features/ipit/business/payload";
import type { BusinessFormValues, BusinessUnit } from "@/features/ipit/business/types";
import { validateUnitBasics, validateUnitInfra, validateUnitLocation } from "@/features/ipit/business/validation";
import { validateChangeReason } from "@/features/ipit/farmers/validation";
import type { FieldErrors } from "@/features/ipit/types";
import { businessService } from "@/services/ipit/business";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { UnitBasicsFields, UnitInfraFields, UnitLocationFields } from "./BusinessFormFields";
import { CommodityManager, LandLinksManager } from "./UnitManagers";

const base = "/ipit/dashboard/unit-usaha";

export function BusinessEditForm({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => businessService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat unit usaha…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Unit usaha" />;
  return <Page initial={result.data} onReload={reload} />;
}

function Page({ initial, onReload }: { initial: BusinessUnit; onReload: () => void }) {
  const [unit, setUnit] = useState(initial);
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<BusinessFormValues>(() => formFromUnit(initial));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const diff = useMemo(() => diffUnit(unit, values), [unit, values]);
  const changed = diff.summary.length > 0;
  const important = changed && isImportantChange(unit, diff.input);
  const back = `${base}/${encodeURIComponent(unit.id)}`;

  useEffect(() => { if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [focusTick]);
  function set<K extends keyof BusinessFormValues>(key: K, value: BusinessFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => { if (!e[key as string]) return e; const { [key as string]: _r, ...rest } = e; void _r; return rest; });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const errs: FieldErrors = { ...validateUnitBasics(values), ...validateUnitLocation(values), ...validateUnitInfra(values) };
    if (changed) { const r = validateChangeReason(reason); if (r) errs.reason = r; }
    setErrors(errs);
    if (Object.keys(errs).length) return setFocusTick((t) => t + 1);
    if (!changed) return setError({ message: "Belum ada perubahan untuk disimpan." });
    if (important) return setConfirm(true);
    void save();
  }
  async function save() {
    setConfirm(false); setBusy(true);
    const res = await businessService.update(unit.id, { changes: diff.input, reason: reason.trim(), expectedVersion: unit.version });
    setBusy(false);
    if (res.kind === "ok") { toast.push("Unit usaha disimpan."); router.push(back); }
    else if (res.kind === "rejected") setError({ message: res.message, conflict: res.code === "VERSION_CONFLICT" });
    else if (res.kind === "invalid") { setError({ message: res.message }); if (res.fieldErrors) setErrors(res.fieldErrors); }
    else if (res.kind === "unauthenticated") setError({ message: "Sesi Anda telah berakhir. Silakan login kembali." });
    else if (res.kind === "forbidden") setError({ message: "Akun Anda tidak berwenang mengubah unit usaha ini." });
    else setError({ message: res.message });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Ubah unit usaha: ${unit.name}`} description="Perubahan profil dicatat bersama alasan. Siklus produksi tidak terhapus saat profil diubah." />
      <form ref={formRef} noValidate onSubmit={submit} className="space-y-8 rounded-xl border border-mist bg-white p-5 sm:p-8">
        <section aria-labelledby="e-a"><h2 id="e-a" className="mb-4 font-display text-lg font-bold text-forest">Profil unit usaha</h2>
          <p className="mb-4 rounded-lg bg-paper p-3 text-sm">Petani: <strong>{unit.farmerName}</strong>. Petani pemilik tidak dapat diubah dari formulir ini.</p>
          <UnitBasicsFields values={values} errors={errors} set={set} /></section>
        <section aria-labelledby="e-b"><h2 id="e-b" className="mb-4 font-display text-lg font-bold text-forest">Lokasi usaha</h2><UnitLocationFields values={values} errors={errors} set={set} /></section>
        <section aria-labelledby="e-c"><h2 id="e-c" className="mb-4 font-display text-lg font-bold text-forest">Sarana dan kapasitas</h2><UnitInfraFields values={values} errors={errors} set={set} /></section>
        <section aria-labelledby="e-s" className="space-y-4 border-t border-mist pt-6">
          <h2 id="e-s" className="font-display text-lg font-bold text-forest">Ringkasan perubahan</h2>
          {!changed ? <p className="text-sm text-muted">Belum ada perubahan.</p> : (
            <ul className="space-y-1.5 text-sm">{diff.summary.map((c) => <li key={c.field}><strong>{c.field}</strong>: <span className="text-muted">{c.previous}</span> → {c.next}</li>)}</ul>
          )}
          <Field id="reason" label="Alasan perubahan" required={changed} error={errors.reason} hint="Dicatat di riwayat bersama pelaksana dan waktu.">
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

      <section aria-labelledby="m-l" className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 id="m-l" className="font-display text-lg font-bold text-forest">Lahan terhubung</h2>
        <p className="mb-3 text-sm text-muted">Menghubungkan atau melepas lahan disimpan langsung, terpisah dari tombol Simpan perubahan di atas.</p>
        <LandLinksManager unit={unit} onChange={setUnit} />
      </section>
      <section aria-labelledby="m-c" className="rounded-xl border border-mist bg-white p-5 sm:p-8">
        <h2 id="m-c" className="font-display text-lg font-bold text-forest">Komoditas</h2>
        <p className="mb-3 text-sm text-muted">Perubahan komoditas disimpan langsung. Siklus produksi dikelola di halaman detail dan tidak ikut terhapus.</p>
        <CommodityManager unit={unit} onChange={setUnit} />
        <p className="mt-3 text-sm"><Link href={back} className="font-semibold text-leaf hover:underline">Kembali ke detail untuk mengelola siklus produksi</Link></p>
      </section>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Konfirmasi perubahan penting" description="Anda mengubah sektor atau status operasional unit usaha.">
        <ul className="mb-4 space-y-1 text-sm">{diff.summary.filter((c) => c.field === "Sektor" || c.field === "Status operasional").map((c) => <li key={c.field}><strong>{c.field}</strong>: {c.previous} → {c.next}</li>)}</ul>
        <p className="text-sm text-muted">Riwayat siklus produksi tidak berubah. Perubahan dicatat dengan alasan Anda.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(false)} className="rounded-full border border-[#7d8d82] px-5 py-2.5 text-sm font-semibold">Periksa lagi</button>
          <button type="button" onClick={() => void save()} className="rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Ya, simpan perubahan</button>
        </div>
      </Dialog>
    </div>
  );
}
