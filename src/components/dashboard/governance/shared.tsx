"use client";

import Link from "next/link";
import { useState } from "react";
import { Copy, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/form";
import { errorText, shortHash, statusInfo } from "@/features/ipit/governance/types";
import type { ReviewResult } from "@/features/ipit/review/types";

export const StatusBadge = ({ s }: { s: string }) => { const i = statusInfo(s); return <Badge tone={i.tone}>{i.label}</Badge>; };

/** Hash lengkap dapat dipilih/disalin; tampilan disingkat di layar sempit. */
export function Hash({ value, label }: { value: string | null | undefined; label: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 align-middle">
      <code title={value} aria-label={`${label}: ${value}`} className="break-all rounded bg-paper px-1.5 py-0.5 font-mono text-xs">
        <span className="sm:hidden">{shortHash(value)}</span><span className="hidden sm:inline">{value}</span>
      </code>
      <button type="button" aria-label={`Salin ${label}`} onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-leaf hover:bg-mist"><Copy aria-hidden className="size-4" /></button>
      {copied && <span role="status" className="text-xs text-leaf">Disalin</span>}
    </span>
  );
}

/**
 * Verifikasi bertahap (step-up): kata sandi + kode TOTP 6 digit. Nilai hanya disimpan di state komponen selama dialog terbuka
 * dan dikirim ke server dalam badan permintaan; tidak pernah ke storage, URL, atau log.
 */
export function StepUpFields({ password, otp, onPassword, onOtp, idPrefix }: { password: string; otp: string; onPassword: (v: string) => void; onOtp: (v: string) => void; idPrefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor={`${idPrefix}-pw`} className="mb-1.5 block text-sm font-semibold">Kata sandi akun</label>
        <input id={`${idPrefix}-pw`} type="password" autoComplete="current-password" required value={password} onChange={(e) => onPassword(e.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-otp`} className="mb-1.5 block text-sm font-semibold">Kode MFA (6 digit)</label>
        <input id={`${idPrefix}-otp`} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={7} required value={otp}
          onChange={(e) => onOtp(e.target.value.replace(/[^\d]/g, "").slice(0, 6))} className={`${inputClass} font-mono tracking-[0.3em]`} aria-describedby={`${idPrefix}-otp-hint`} />
        <p id={`${idPrefix}-otp-hint`} className="mt-1 text-xs text-muted">Dari aplikasi autentikator. Setiap kode hanya berlaku sekali.</p>
      </div>
    </div>
  );
}

/** Pesan hasil aksi. Sesi berakhir diarahkan ke login; kode galat diterjemahkan, tidak ditampilkan mentah. */
export function ActionResult({ r, ok }: { r: ReviewResult<unknown> | null; ok?: string }) {
  if (!r) return null;
  if (r.kind === "ok") return ok ? <p role="status" className="flex items-center gap-2 rounded-lg bg-moss px-4 py-3 text-sm font-semibold text-forest"><ShieldCheck aria-hidden className="size-4" />{ok}</p> : null;
  if (r.kind === "unauthenticated") return <p role="alert" className="rounded-lg bg-[#f6dcd7] px-4 py-3 text-sm text-[#8a2a1c]">Sesi Anda telah berakhir. <Link href="/ipit/login" className="font-semibold underline">Login kembali</Link>, lalu ulangi dari awal.</p>;
  const msg = r.kind === "rejected" ? errorText(r.code, r.message) : r.kind === "forbidden" ? r.message || "Akun Anda tidak berhak melakukan tindakan ini." : r.kind === "unconfigured" ? "Backend IPIT belum dikonfigurasi." : r.message;
  return <p role="alert" className="rounded-lg bg-[#f6dcd7] px-4 py-3 text-sm text-[#8a2a1c]">{msg}</p>;
}

export const btn = {
  primary: "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest disabled:cursor-not-allowed disabled:opacity-50",
  outline: "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
  danger: "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#8a2a1c] px-5 text-sm font-semibold text-[#8a2a1c] hover:bg-[#8a2a1c] hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
};
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }) + " WIB" : "—");
