"use client";

import { useRef, useState } from "react";
import { Field, inputClass } from "@/components/ui/form";
import { documentRequirements, educationOptions, mimeLabels, occupationOptions } from "@/config/ipit";
import { REVISABLE_GROUPS } from "@/features/ipit/registration-review";
import { newRequestKey, registrationStatusService } from "@/services/ipit/registration-status.service";
import { validateFile } from "@/features/ipit/validation";
import { blockingMessage, prepareImage } from "@/features/ipit/image-client";

/**
 * Formulir perbaikan pendaftaran: hanya isian/dokumen yang diminta admin. Isian lain tidak dikirim dan tidak berubah.
 * Server memvalidasi ulang data gabungan dengan aturan formulir pendaftaran yang sama.
 */
export function RevisionForm({ registrationNumber, birthDate, fields, onDone }: { registrationNumber: string; birthDate: string; fields: string[]; onDone: (newBirthDate: string) => void }) {
  const defs = REVISABLE_GROUPS.flatMap((g) => g.fields).filter((f) => fields.includes(f.id));
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Satu kunci per formulir perbaikan: kirim ulang setelah timeout/putus koneksi tidak membuat perbaikan atau pemeriksaan ganda.
  const requestKey = useRef<string | null>(null);

  async function pickFile(id: string, original: File | null) {
    const req = documentRequirements.find((d) => d.id === id); const key = `file.${id}`;
    const clear = () => setErrors((e) => { const { [key]: _r, ...rest } = e; void _r; return rest; });
    if (!original || !req) { setFiles((x) => ({ ...x, [id]: null })); clear(); return; }
    const typeMsg = req.accept.includes(original.type) ? null : validateFile(original, req);
    const { file, issues } = typeMsg ? { file: original, issues: [] } : await prepareImage(original, id);
    const msg = typeMsg ?? validateFile(file, req) ?? blockingMessage(issues);
    if (msg) { setFiles((x) => ({ ...x, [id]: null })); setErrors((e) => ({ ...e, [key]: msg })); return; }
    setFiles((x) => ({ ...x, [id]: file })); clear();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setFormError(null);
    const fe: Record<string, string> = {};
    for (const f of defs) {
      if (f.kind === "document") { if (!files[f.id]) fe[`file.${f.id}`] = "Unggah berkas pengganti."; }
      else if (!(values[f.id] ?? "").trim() && f.id !== "postalCode") fe[`value.${f.id}`] = "Isian ini wajib diisi.";
    }
    setErrors(fe); if (Object.keys(fe).length) return;
    setBusy(true);
    const textValues = Object.fromEntries(defs.filter((f) => f.kind !== "document").map((f) => [f.id, values[f.id] ?? ""]));
    requestKey.current ??= newRequestKey();
    let r: Awaited<ReturnType<typeof registrationStatusService.resubmit>>;
    try {
      r = await registrationStatusService.resubmit(registrationNumber, birthDate, textValues, files, { requestKey: requestKey.current });
    } catch {
      r = { kind: "error", message: "Terjadi kesalahan saat mengirim perbaikan. Coba lagi." };
    } finally {
      setBusy(false); // formulir tidak pernah terkunci
    }
    if (r.kind === "ok") { onDone(fields.includes("birthDate") ? textValues.birthDate ?? birthDate : birthDate); return; }
    if (r.kind === "invalid") { setErrors(r.fieldErrors); setFormError(r.message); return; }
    setFormError(r.message);
  }

  return (
    <section aria-labelledby="rev-title" className="rounded-3xl border border-mist bg-white p-6 sm:p-8">
      <h2 id="rev-title" className="font-display text-xl font-extrabold text-forest">Perbaiki pendaftaran</h2>
      <p className="mt-1 text-sm text-muted">Isi ulang hanya bagian yang diminta admin. Setelah dikirim, pendaftaran Anda kembali diperiksa.</p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-5">
        {defs.map((f) => {
          const key = f.kind === "document" ? `file.${f.id}` : `value.${f.id}`;
          const set = (v: string) => setValues((x) => ({ ...x, [f.id]: v }));
          const req = documentRequirements.find((d) => d.id === f.id);
          return (
            <Field key={f.id} id={`rev-${f.id}`} label={f.label} required={f.id !== "postalCode"} error={errors[key]}
              hint={req ? `${req.accept.map((m) => mimeLabels[m] ?? m).join(", ")} · maks. ${req.maxSizeMB} MB` : undefined}>
              {(p) => {
                switch (f.kind) {
                  case "document": return <input {...p} type="file" accept={req?.accept.join(",")} onChange={(e) => void pickFile(f.id, e.target.files?.[0] ?? null)} className="block w-full text-sm" />;
                  case "date": return <input {...p} type="date" value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass} />;
                  case "gender": return <select {...p} value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass}><option value="">Pilih</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select>;
                  case "education": return <select {...p} value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass}><option value="">Pilih</option>{educationOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
                  case "occupation": return <select {...p} value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass}><option value="">Pilih</option>{occupationOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
                  case "longtext": return <textarea {...p} rows={4} value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass} />;
                  default: return <input {...p} type={f.id === "email" ? "email" : f.id === "whatsapp" ? "tel" : "text"} value={values[f.id] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass} />;
                }
              }}
            </Field>
          );
        })}
        {errors.documents && <p role="alert" className="text-sm text-[#a1301f]">{errors.documents}</p>}
        {formError && <p role="alert" className="rounded-xl bg-[#f6dcd7] px-4 py-3 text-sm font-medium text-[#8a2a1c]">{formError}</p>}
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center rounded-full bg-leaf px-6 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-forest disabled:opacity-60">{busy ? "Mengirim…" : "Kirim Perbaikan"}</button>
      </form>
    </section>
  );
}
