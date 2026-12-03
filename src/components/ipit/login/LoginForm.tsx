"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LoaderCircle, TriangleAlert } from "lucide-react";
import { Field, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { links } from "@/lib/site";
import { validateLogin } from "@/features/ipit/validation";
import { routeForAccount } from "@/features/ipit/status";
import type { AccountStatus, FieldErrors, LoginResult } from "@/features/ipit/types";
import { login } from "@/services/ipit/auth.service";
import { isMockMode } from "@/services/ipit/api-client";
import { DemoBanner } from "@/components/portal/DemoBanner";

export function LoginForm() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [suspended, setSuspended] = useState<{ note?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [focusTick, setFocusTick] = useState(0);

  useEffect(() => {
    if (focusTick === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  /** Mengarahkan sesuai status akun. Dipakai hasil login nyata maupun pratinjau demo. */
  function handleAccount(status: AccountStatus, note?: string) {
    const route = routeForAccount(status);
    if (route) router.push(route);
    else setSuspended({ note });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSuspended(null);
    const v = validateLogin(identifier, password);
    setErrors(v);
    if (Object.keys(v).length) {
      setFocusTick((t) => t + 1);
      return;
    }
    setLoading(true);
    const res: LoginResult = await login({ identifier, password, rememberMe: remember });
    setLoading(false);
    setPassword(""); // jangan menyimpan password lebih lama dari perlu
    if (res.ok) handleAccount(res.accountStatus, res.publicNote);
    else setFormError(res.message);
  }

  return (
    <div>
      <DemoBanner>Autentikasi belum terhubung ke server, sehingga login belum dapat memverifikasi akun.</DemoBanner>

      <form ref={formRef} onSubmit={onSubmit} noValidate className={cn("space-y-5", isMockMode && "mt-6")}>
        {formError && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-[#f6dcd7] px-4 py-3 text-sm font-medium text-[#8a2a1c]">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {suspended && (
          <div role="alert" className="rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-4 text-sm leading-relaxed text-[#5c4d0e]">
            <p className="font-bold">Akun Anda sedang ditangguhkan.</p>
            <p className="mt-1">
              Anda belum dapat masuk ke IPIT. {suspended.note ?? ""} Hubungi admin GENTANI melalui halaman{" "}
              <Link href={links.kontak} className="font-semibold underline">Kontak</Link> untuk tindak lanjut.
            </p>
          </div>
        )}

        <Field id="identifier" label="Email atau nomor telepon" required error={errors.identifier}>
          {(p) => (
            <input {...p} className={inputClass} type="text" autoComplete="username" inputMode="email"
              value={identifier} onChange={(e) => { setIdentifier(e.target.value); setErrors((x) => ({ ...x, identifier: "" })); }} />
          )}
        </Field>

        <Field id="password" label="Password" required error={errors.password}>
          {(p) => (
            <div className="relative">
              <input {...p} className={cn(inputClass, "pr-14")} type={showPassword ? "text" : "password"}
                autoComplete="current-password" value={password}
                onChange={(e) => { setPassword(e.target.value); setErrors((x) => ({ ...x, password: "" })); }} />
              <button type="button" onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:text-leaf">
                {showPassword ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
              </button>
            </div>
          )}
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-[0.95rem]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
              className="size-5 accent-[#176b45]" />
            Ingat saya
          </label>
          <button type="button" aria-expanded={showForgot} aria-controls="lupa-password"
            onClick={() => setShowForgot((s) => !s)}
            className="text-[0.95rem] font-semibold text-leaf underline-offset-4 hover:underline">
            Lupa password?
          </button>
        </div>

        {showForgot && (
          <p id="lupa-password" className="rounded-xl bg-paper px-4 py-3 text-sm text-muted">
            Pemulihan password akan tersedia setelah layanan autentikasi terhubung. Untuk sementara,
            hubungi admin GENTANI melalui halaman <Link href={links.kontak} className="font-semibold text-leaf underline">Kontak</Link>.
          </p>
        )}

        <button type="submit" disabled={loading}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-leaf px-7 py-3.5 text-base font-semibold text-white transition-colors hover:bg-forest disabled:opacity-70">
          {loading ? (<><LoaderCircle aria-hidden className="size-4 animate-spin" /> Memeriksa…</>) : "Masuk"}
        </button>

        <p className="text-center text-[0.95rem] text-muted">
          Belum punya akun?{" "}
          <Link href={links.ipitDaftar} className="font-semibold text-leaf underline-offset-4 hover:underline">
            Daftar sebagai Pemuda
          </Link>
        </p>
      </form>

      {isMockMode && (
        <div className="mt-8 rounded-2xl border border-dashed border-[#7d8d82] p-4">
          <p className="text-sm font-semibold text-ink">Pratinjau alur setelah login (mode demo)</p>
          <p className="mt-1 text-sm text-muted">
            Untuk menguji pengalihan halaman tanpa backend. Tidak memakai akun nyata.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ["aktif", "Akun aktif"],
                ["menunggu-verifikasi", "Menunggu verifikasi"],
                ["ditangguhkan", "Ditangguhkan"],
              ] as [AccountStatus, string][]
            ).map(([s, label]) => (
              <button key={s} type="button" onClick={() => handleAccount(s, "(Contoh catatan.)")}
                className="rounded-full border border-[#7d8d82] px-4 py-2 text-sm font-semibold hover:border-leaf hover:text-leaf">
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
