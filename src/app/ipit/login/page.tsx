import type { Metadata } from "next";
import { LoginForm } from "@/components/ipit/login/LoginForm";

export const metadata: Metadata = {
  title: "Login Pemuda — IPIT | GENTANI",
  description: "Masuk ke IPIT untuk melanjutkan aktivitas pendampingan dan pengembangan usaha petani.",
  robots: { index: false, follow: true },
};

export default function LoginPage() {
  return (
    <section aria-labelledby="login-title" className="grid min-h-[calc(100svh-4.25rem-5.5rem)] lg:grid-cols-2">
      <div className="on-dark relative hidden overflow-hidden bg-forest text-white lg:block">
        <div aria-hidden className="pattern-rows absolute inset-0" />
        <div aria-hidden className="absolute -bottom-40 -left-24 size-[28rem] rounded-full bg-leaf/50 blur-3xl" />
        <div className="relative flex h-full flex-col justify-end p-14 xl:p-20">
          <p className="max-w-md font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
            Mendampingi petani dimulai dari data yang tertata.
          </p>
          <p className="mt-5 max-w-md text-white/80">
            IPIT mendukung pemuda pendamping dalam pendataan, pendampingan, dan pengembangan usaha petani.
          </p>
        </div>
      </div>

      <div className="flex items-center bg-paper px-5 py-12 sm:px-10 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <h1 id="login-title" className="text-[clamp(2rem,3.6vw,2.7rem)] font-extrabold leading-[1.08] text-forest">
            Selamat Datang Kembali.
          </h1>
          <p className="mb-9 mt-3 text-[1.02rem] text-muted">
            Masuk ke IPIT untuk melanjutkan aktivitas pendampingan dan pengembangan usaha petani.
          </p>
          <LoginForm />
        </div>
      </div>
    </section>
  );
}
