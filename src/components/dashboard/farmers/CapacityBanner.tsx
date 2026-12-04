"use client";

import { Users } from "lucide-react";
import { hasCapacity } from "@/features/ipit/farmers/assignment";
import { farmerService } from "@/services/ipit/farmers";
import { cn } from "@/lib/cn";
import { useAsyncResult } from "./useAsync";

/**
 * Info kapasitas pendampingan dari server (GET /ipit/companions/me/capacity). Batas ditegakkan server.
 * Pengajuan tambahan kapasitas belum memiliki alur persetujuan di backend, sehingga TIDAK ada tombol pengajuan;
 * pengguna diarahkan menghubungi admin secara langsung.
 */
export function CapacityBanner() {
  const { result } = useAsyncResult(() => farmerService.getMyCapacity(), []);
  if (!result || result.kind === "forbidden" || result.kind === "unauthenticated") return null;
  if (result.kind === "error")
    return <p role="alert" className="text-sm text-[#a1301f]">Kapasitas pendampingan tidak dapat dimuat: {result.message}</p>;
  const c = result.data;
  if (!c) return null; // batas kapasitas belum ditetapkan pemilik program → tidak ada yang ditegakkan/ditampilkan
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
      {c.pendingIncreaseRequest
        ? <span className="font-semibold">Permintaan tambahan kapasitas menunggu keputusan</span>
        : full && <span className="text-xs">Untuk tambahan kapasitas, hubungi Admin Provinsi Anda.</span>}
    </div>
  );
}
