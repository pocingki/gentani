"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, inputClass } from "@/components/ui/form";
import { links } from "@/lib/site";
import { registrationStatusService } from "@/services/ipit/registration-status.service";

/**
 * Aktivasi akun oleh pendaftar yang disetujui: membuat kata sandi sendiri (sekali). Admin tidak pernah melihat kata sandi ini.
 * Server memverifikasi ulang nomor pendaftaran + tanggal lahir dan membatasi percobaan.
 */
export function ActivationForm({ registrationNumber, birthDate, email, onDone }: { registrationNumber: string; birthDate: string; email?: string; onDone: () => void }) {
  const [pw, setPw] = useState(""); const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setFormError(null);
    const fe: Record<string, string> = {};
    if (pw.length < 10) fe.password = "Kata sandi minimal 10 karakter.";
    else if (pw.length > 200) fe.password = "Kata sandi terlalu panjang.";
    if (confirm !== pw) fe.confirm = "Konfirmasi tidak sama dengan kata sandi.";
    setErrors(fe); if (Object.keys(fe).length) return;
    setBusy(true);
    const r = await registrationStatusService.activate(registrationNumber, birthDate, pw);
    setBusy(false); setPw(""); setConfirm("");
    if (r.kind === "ok") { setDoneEmail(r.email); return; }
    if (r.kind === "invalid") { setErrors(r.fieldErrors); setFormError(r.message); return; }
    setFormError(r.message);
    if (r.kind === "rejected") onDone();
  }

  if (doneEmail) {
    return (
      <section role="status" aria-labelledby="act-done" className="rounded-3xl border-2 border-leaf bg-white p-6 sm:p-8">
        <h2 id="act-done" className="font-display text-xl font-extrabold text-forest">Akun Anda aktif</h2>
        <p className="mt-2 text-[0.98rem]">Masuk ke IPIT dengan email <span className="font-semibold break-all">{doneEmail}</span> dan kata sandi yang baru Anda buat.</p>
        <Link href={links.ipitLogin} className="mt-5 inline-flex items-center justify-center rounded-full bg-leaf px-6 py-3.5 text-[0.95rem] font-semibold text-white hover:bg-forest">Masuk ke IPIT</Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="act-title" className="rounded-3xl border border-mist bg-white p-6 sm:p-8">
      <h2 id="act-title" className="font-display text-xl font-extrabold text-forest">Aktifkan akun Anda</h2>
      <p className="mt-1 text-sm text-muted">
        Buat kata sandi untuk akun pendamping Anda{email ? <> (<span className="font-semibold text-ink break-all">{email}</span>)</> : null}. Hanya Anda yang mengetahui kata sandi ini — admin GENTANI tidak akan pernah memintanya.
      </p>
      <form onSubmit={submit} noValidate className="mt-6 max-w-md space-y-4">
        <Field id="act-pw" label="Kata sandi baru" required error={errors.password} hint="Minimal 10 karakter. Gunakan kombinasi kata yang mudah Anda ingat.">
          {(p) => <input {...p} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputClass} />}
        </Field>
        <Field id="act-confirm" label="Ulangi kata sandi" required error={errors.confirm}>
          {(p) => <input {...p} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />}
        </Field>
        {formError && <p role="alert" className="rounded-xl bg-[#f6dcd7] px-4 py-3 text-sm font-medium text-[#8a2a1c]">{formError}</p>}
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center rounded-full bg-leaf px-6 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-forest disabled:opacity-60">{busy ? "Mengaktifkan…" : "Aktifkan Akun"}</button>
      </form>
    </section>
  );
}
