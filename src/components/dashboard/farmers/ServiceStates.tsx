import Link from "next/link";
import { TriangleAlert, LoaderCircle } from "lucide-react";
import type { ServiceResult } from "@/features/ipit/dashboard/types";
import { links } from "@/lib/site";

export function LoadingNote({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-3 text-muted">
      <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /> {children}
    </p>
  );
}

/** Tampilan galat standar untuk hasil layanan yang bukan "ok". */
export function ServiceError({ result, onRetry, subject }: { result: Exclude<ServiceResult<unknown>, { kind: "ok" }>; onRetry?: () => void; subject: string }) {
  const auth = result.kind === "unauthenticated" || result.kind === "forbidden";
  const message =
    result.kind === "unauthenticated" ? "Sesi Anda telah berakhir. Silakan login kembali."
    : result.kind === "forbidden" ? "Akun Anda tidak berhak mengakses data ini."
    : result.message;
  return (
    <section role="alert" className="rounded-xl border border-[#e3b3ab] bg-[#fbeeeb] p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#7d2217]">
        <TriangleAlert aria-hidden className="size-5" /> {subject} tidak dapat ditampilkan
      </h2>
      <p className="mt-2 text-[0.95rem] text-[#5c1d14]">{message}</p>
      <div className="mt-4">
        {auth ? (
          result.kind === "unauthenticated" && (
            <Link href={links.ipitLogin} className="inline-flex rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Login Pemuda</Link>
          )
        ) : onRetry ? (
          <button type="button" onClick={onRetry} className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Coba lagi</button>
        ) : null}
      </div>
    </section>
  );
}
