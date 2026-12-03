import { Info } from "lucide-react";
import { isMockMode } from "@/services/ipit/api-client";

/** Tampil hanya saat backend IPIT belum dikonfigurasi. Menjaga kejujuran soal data tersimpan. */
export function DemoBanner({ children }: { children: React.ReactNode }) {
  if (!isMockMode) return null;
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-xl border border-[#d9c978] bg-[#f6f0d3] px-4 py-3 text-sm leading-relaxed text-[#5c4d0e]"
    >
      <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>
        <strong className="font-bold">Mode demo.</strong> {children}
      </p>
    </div>
  );
}
