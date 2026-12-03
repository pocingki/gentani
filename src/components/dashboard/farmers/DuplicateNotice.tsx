import { ShieldAlert, TriangleAlert } from "lucide-react";
import type { DuplicateCheckResult } from "@/features/ipit/farmers/types";
import { Checkbox, Field, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/cn";

/**
 * Peringatan duplikat. SENGAJA tidak menampilkan data pribadi petani lain; hanya jumlah/status.
 * Pemeriksaan ini hanya untuk kenyamanan; server yang berwenang.
 */
export function DuplicateNotice({
  result, isAdmin, ack, onAck, reason, onReason, reasonError,
}: {
  result: Exclude<DuplicateCheckResult, { status: "none" }>;
  isAdmin: boolean;
  ack: boolean;
  onAck: (v: boolean) => void;
  reason: string;
  onReason: (v: string) => void;
  reasonError?: string;
}) {
  if (result.status === "possible") {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-[#d9c978] bg-[#f6f0d3] p-4 text-[#5c4d0e]">
        <p className="flex items-start gap-2 text-sm"><TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span><strong>Kemungkinan duplikat.</strong> Ada {result.count} record dengan nama dan tanggal lahir yang sama. Detailnya tidak ditampilkan demi privasi. Periksa kembali sebelum melanjutkan.</span></p>
        <Checkbox id="dup-ack" checked={ack} onChange={onAck}>Saya sudah memeriksa dan petani ini bukan duplikat.</Checkbox>
      </div>
    );
  }
  return (
    <div role="alert" className={cn("space-y-3 rounded-xl border p-4", "border-[#e3b3ab] bg-[#fbeeeb] text-[#5c1d14]")}>
      <p className="flex items-start gap-2 text-sm"><ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span><strong>NIK ini sudah terdaftar{result.existingActive ? " pada record petani aktif" : ""}.</strong> Pendaftaran ganda tidak dapat dilanjutkan. Data petani tersebut tidak ditampilkan.</span></p>
      {result.canRequestReview && isAdmin ? (
        <div className="space-y-3 rounded-lg bg-white/70 p-3 text-ink">
          <p className="text-sm">Sebagai administrator, Anda dapat meneruskan ke peninjauan duplikat. Server akan memutuskan dan mencatatnya di audit.</p>
          <Field id="dup-reason" label="Alasan peninjauan" required error={reasonError}>
            {(p) => <textarea {...p} className={inputClass} rows={2} value={reason} onChange={(e) => onReason(e.target.value)} />}
          </Field>
          <Checkbox id="dup-ack" checked={ack} onChange={onAck}>Saya memahami bahwa ini adalah peninjauan duplikat terkontrol.</Checkbox>
        </div>
      ) : (
        <p className="text-sm">Hubungi admin GENTANI bila Anda yakin ini keliru.</p>
      )}
    </div>
  );
}
