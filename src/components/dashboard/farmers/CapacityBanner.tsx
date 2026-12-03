"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import { validateCapacityRequest, hasCapacity } from "@/features/ipit/farmers/assignment";
import type { CompanionCapacity } from "@/features/ipit/farmers/types";
import { farmerService } from "@/services/ipit/farmers";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { useAsyncResult } from "./useAsync";

/** Info kapasitas pendampingan + permintaan tambahan. Batas kapasitas ditegakkan server, bukan di sini. */
export function CapacityBanner() {
  const { result, reload } = useAsyncResult(() => farmerService.getMyCapacity(), []);
  const [open, setOpen] = useState(false);
  if (!result || result.kind === "forbidden" || result.kind === "unauthenticated") return null;
  if (result.kind === "error")
    return <p className="text-sm text-muted">Kapasitas pendampingan tidak dapat dimuat saat ini.</p>;
  const c = result.data;
  const full = !hasCapacity(c);
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm", full ? "border-[#d9c978] bg-[#f6f0d3] text-[#5c4d0e]" : "border-mist bg-white")}>
      <p className="flex items-center gap-2">
        <Users aria-hidden className="size-4 shrink-0" />
        <span>
          Kapasitas pendampingan: <strong>{c.activeFarmers} dari {c.maxActiveFarmers}</strong> petani aktif.
          {full && " Kapasitas penuh; petani baru tidak dapat ditugaskan kepada Anda."}
        </span>
      </p>
      {c.pendingIncreaseRequest ? (
        <span className="font-semibold">Permintaan tambahan kapasitas menunggu keputusan</span>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-leaf px-4 py-2 font-semibold text-leaf hover:bg-leaf hover:text-white">
          Ajukan tambahan kapasitas
        </button>
      )}
      <CapacityDialog capacity={c} open={open} onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />
    </div>
  );
}

function CapacityDialog({ capacity, open, onClose, onDone }: { capacity: CompanionCapacity; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [max, setMax] = useState(String(capacity.maxActiveFarmers + 1));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input = { requestedMax: Number(max), reason };
    const v = validateCapacityRequest(capacity, input);
    if (!v.ok) return setError(v.message);
    setBusy(true); setError(null);
    const r = await farmerService.requestCapacityIncrease(input);
    setBusy(false);
    if (r.kind === "ok") {
      toast.push(r.demo ? "Permintaan dicatat sementara (mode demo, tidak dikirim ke admin)." : "Permintaan tambahan kapasitas dikirim dan menunggu keputusan.");
      onDone();
    } else setError(r.kind === "invalid" || r.kind === "rejected" || r.kind === "error" ? r.message : "Akun Anda tidak dapat mengajukan permintaan ini.");
  }

  return (
    <Dialog open={open} onClose={onClose} title="Ajukan tambahan kapasitas" description={`Batas saat ini ${capacity.maxActiveFarmers} petani aktif. Keputusan ada pada admin GENTANI.`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field id="cap-max" label="Batas petani aktif yang diminta" required>
          {(p) => <input {...p} className={inputClass} type="number" min={capacity.maxActiveFarmers + 1} value={max} onChange={(e) => setMax(e.target.value)} />}
        </Field>
        <Field id="cap-reason" label="Alasan" required hint="Jelaskan mengapa Anda membutuhkan kapasitas tambahan.">
          {(p) => <textarea {...p} className={cn(inputClass, "min-h-24")} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {error && <p role="alert" className="text-sm font-medium text-[#a1301f]">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="rounded-full px-5 py-3 text-sm font-semibold hover:bg-mist">Batal</button>
          <button type="submit" disabled={busy} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Mengirim…" : "Kirim permintaan"}</button>
        </div>
      </form>
    </Dialog>
  );
}
