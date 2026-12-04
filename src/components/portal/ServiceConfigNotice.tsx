import { TriangleAlert } from "lucide-react";
import { isApiConfigured, UNCONFIGURED_MESSAGE } from "@/services/ipit/api-client";

/**
 * Tampil HANYA bila deployment tidak memiliki alamat server IPIT (kesalahan konfigurasi).
 * Tidak ada mode pengganti: formulir tetap ditampilkan, tetapi setiap pengiriman gagal dengan galat yang sama.
 */
export function ServiceConfigNotice() {
  if (isApiConfigured) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-[#e3b3ab] bg-[#fbeeeb] px-4 py-3 text-sm leading-relaxed text-[#7d2217]">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>{UNCONFIGURED_MESSAGE}</p>
    </div>
  );
}
