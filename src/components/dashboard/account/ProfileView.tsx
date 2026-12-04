"use client";

import { useState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Field, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { sessionService } from "@/services/ipit/dashboard";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";

const ROLE_LABEL: Record<string, string> = { super_admin: "Super Admin", provincial_admin: "Admin Provinsi", reviewer: "Peninjau", youth_companion: "Pemuda Pendamping" };

/** Profil dari sesi server (GET /ipit/auth/session) + ganti kata sandi (POST /ipit/auth/password). Perubahan nama/email/peran dilakukan Super Admin. */
export function ProfileView() {
  const { user } = useSession();
  return (
    <div className="space-y-6">
      <PageHeader title="Profil dan Pengaturan" description="Data akun Anda sebagaimana tercatat di server IPIT." />
      <section aria-labelledby="pf-h" className="rounded-xl border border-mist bg-white p-6">
        <h2 id="pf-h" className="font-display text-lg font-bold text-forest">Data akun</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold text-muted">Nama</dt><dd className="mt-0.5" data-testid="profile-name">{user.name}</dd></div>
          <div><dt className="font-semibold text-muted">Email</dt><dd className="mt-0.5" data-testid="profile-email">{user.email ?? "—"}</dd></div>
          <div><dt className="font-semibold text-muted">Peran</dt><dd className="mt-0.5" data-testid="profile-role">{ROLE_LABEL[user.ipitRole ?? "youth_companion"]}</dd></div>
          <div><dt className="font-semibold text-muted">Provinsi</dt><dd className="mt-0.5">{user.province || "Semua provinsi / tidak dibatasi"}</dd></div>
          {user.governanceApprover && <div><dt className="font-semibold text-muted">Penunjukan</dt><dd className="mt-0.5">Approver keputusan pemilik program</dd></div>}
        </dl>
        <p className="mt-4 text-xs text-muted">Perubahan nama, email, peran, atau provinsi dilakukan oleh Super Admin dan tercatat di jejak audit.</p>
      </section>
      <PasswordForm />
      <section className="rounded-xl border border-mist bg-white p-6 text-sm">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-forest"><KeyRound aria-hidden className="size-5" /> Autentikasi dua faktor</h2>
        <p className="mt-2 text-muted">Atur aplikasi autentikator (TOTP) dan kode pemulihan di halaman Keamanan Akun.</p>
        <Link href="/ipit/dashboard/keamanan" className="mt-3 inline-block font-semibold text-leaf hover:underline">Buka Keamanan Akun (MFA)</Link>
      </section>
    </div>
  );
}

/** Formulir ganti kata sandi. `onDone` dipanggil setelah berhasil (dipakai gerbang kata sandi sementara). */
export function PasswordForm({ onDone, title = "Ganti kata sandi" }: { onDone?: () => void; title?: string } = {}) {
  const toast = useToast();
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({}); const [formError, setFormError] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (!current) fe.currentPassword = "Kata sandi saat ini wajib diisi.";
    if (next.length < 10) fe.newPassword = "Kata sandi baru minimal 10 karakter.";
    if (confirm !== next) fe.confirm = "Konfirmasi tidak sama dengan kata sandi baru.";
    setErrors(fe); setFormError(null);
    if (Object.keys(fe).length) return;
    setBusy(true);
    const r = await sessionService.changePassword({ currentPassword: current, newPassword: next });
    setBusy(false);
    if (r.kind === "ok") { setCurrent(""); setNext(""); setConfirm(""); toast.push("Kata sandi diganti. Sesi di perangkat lain telah dikeluarkan."); onDone?.(); return; }
    setCurrent("");
    if (r.kind === "invalid") { setFormError(r.message); setErrors(r.fieldErrors ?? {}); }
    else if (r.kind === "unauthenticated") setFormError("Sesi Anda telah berakhir. Silakan login kembali.");
    else setFormError(r.message);
  }

  return (
    <section aria-labelledby="pw-h" className="rounded-xl border border-mist bg-white p-6">
      <h2 id="pw-h" className="font-display text-lg font-bold text-forest">{title}</h2>
      <form onSubmit={submit} noValidate className="mt-4 max-w-md space-y-4">
        <Field id="pw-current" label="Kata sandi saat ini" required error={errors.currentPassword}>
          {(p) => <input {...p} type="password" autoComplete="current-password" className={inputClass} value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
        <Field id="pw-new" label="Kata sandi baru" required error={errors.newPassword} hint="Minimal 10 karakter.">
          {(p) => <input {...p} type="password" autoComplete="new-password" className={inputClass} value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <Field id="pw-confirm" label="Ulangi kata sandi baru" required error={errors.confirm}>
          {(p) => <input {...p} type="password" autoComplete="new-password" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        {formError && <p role="alert" className="text-sm font-medium text-[#a1301f]">{formError}</p>}
        <button type="submit" disabled={busy} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Menyimpan…" : "Ganti kata sandi"}</button>
      </form>
    </section>
  );
}
