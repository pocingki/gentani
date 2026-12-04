"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { NIK_REVEAL_SECONDS } from "@/config/farmers";
import { farmerService } from "@/services/ipit/farmers";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/form";
import { useSession } from "../shell/SessionContext";

/**
 * NIK tersamar secara default. Tampilan lengkap hanya untuk pengguna berwenang, wajib alasan, dan tercatat di audit SERVER.
 * Nilai hanya ada di state komponen ini: tidak masuk URL, storage, atau log; hilang otomatis setelah beberapa detik.
 * Tombol disembunyikan untuk non-admin hanya sebagai UX; server tetap yang memutuskan.
 */
export function NikField({ farmerId, masked }: { farmerId: string; masked: string }) {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [left, setLeft] = useState(0);

  // Hitung mundur: setiap detik kurangi sisa waktu; saat habis, NIK disembunyikan lagi (setState hanya di callback timer).
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => { if (left <= 1) setRevealed(null); setLeft(left - 1); }, 1000);
    return () => clearTimeout(t);
  }, [revealed, left]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setError("Alasan wajib diisi (minimal 5 karakter).");
    setBusy(true); setError(null);
    const r = await farmerService.revealNik(farmerId, reason.trim());
    setBusy(false);
    if (r.kind === "ok") { setRevealed(r.data.nik); setLeft(NIK_REVEAL_SECONDS); setOpen(false); setReason(""); }
    else if (r.kind === "forbidden") setError("Akun Anda tidak berwenang menampilkan NIK lengkap.");
    else if (r.kind === "unauthenticated") setError("Sesi Anda telah berakhir. Silakan login kembali.");
    else if (r.kind === "rejected" || r.kind === "error" || r.kind === "invalid") setError(r.message);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-mono text-sm" aria-label={revealed ? "NIK lengkap" : "NIK tersamar"}>{revealed ?? masked}</span>
      {revealed ? (
        <button type="button" onClick={() => setRevealed(null)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-leaf hover:bg-mist">
          <EyeOff aria-hidden className="size-4" /> Sembunyikan ({left} dtk)
        </button>
      ) : user.role === "admin" ? (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-leaf hover:bg-mist">
          <Eye aria-hidden className="size-4" /> Tampilkan NIK
        </button>
      ) : (
        <span className="text-xs text-muted">NIK lengkap hanya dapat ditampilkan oleh administrator berwenang.</span>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Tampilkan NIK lengkap" description="Tindakan ini dicatat di audit. Tampilkan hanya bila diperlukan untuk keperluan operasional.">
        <form onSubmit={submit} noValidate className="space-y-4">
          <Field id="nik-reason" label="Alasan menampilkan NIK" required>
            {(p) => <textarea {...p} className={inputClass} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {error && <p role="alert" className="text-sm font-medium text-[#a1301f]">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setOpen(false)} className="rounded-full px-5 py-3 text-sm font-semibold hover:bg-mist">Batal</button>
            <button type="submit" disabled={busy} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Memeriksa…" : "Tampilkan"}</button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
