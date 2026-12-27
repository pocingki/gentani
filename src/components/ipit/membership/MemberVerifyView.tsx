"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BadgeCheck, CircleAlert, CircleX } from "lucide-react";
import { membershipService } from "@/services/ipit/account/membership.service";
import type { MemberVerification } from "@/features/ipit/account/membership";
import { STATUS_LABEL, joinedDate } from "@/features/ipit/account/membership";
import type { ReviewResult } from "@/features/ipit/review/types";

/** Hasil pindai QR KTA. Hanya menampilkan data yang tercetak di kartu (tanpa email/foto). */
export function MemberVerifyView() {
  const token = useSearchParams().get("t") ?? "";
  const [got, setGot] = useState<{ token: string; r: ReviewResult<MemberVerification> } | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    membershipService.verify(token).then((r) => { if (live) setGot({ token, r }); });
    return () => { live = false; };
  }, [token]);
  const r: ReviewResult<MemberVerification> | null = !token ? { kind: "rejected", code: "NOT_FOUND", message: "" } : got?.token === token ? got.r : null;

  if (!r) return <p role="status" className="text-muted">Memeriksa kartu…</p>;
  if (r.kind === "ok") {
    const m = r.data; const ok = m.status === "aktif";
    return (
      <section aria-live="polite" className="rounded-2xl border border-mist bg-white p-6 sm:p-8">
        <p className={`flex items-center gap-2 font-display text-xl font-bold ${ok ? "text-leaf" : "text-[#8a5a00]"}`}>
          {ok ? <BadgeCheck aria-hidden className="size-7" /> : <CircleAlert aria-hidden className="size-7" />}
          {ok ? "Kartu sah — anggota aktif GENTANI" : `Kartu terdaftar — status ${STATUS_LABEL[m.status].toLowerCase()}`}
        </p>
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold text-muted">Nama</dt><dd className="mt-0.5 text-base font-bold text-ink">{m.name}</dd></div>
          <div><dt className="font-semibold text-muted">Nomor anggota</dt><dd className="mt-0.5 font-mono text-base text-ink">{m.memberNumber}</dd></div>
          <div><dt className="font-semibold text-muted">Peran</dt><dd className="mt-0.5">{m.roleLabel}</dd></div>
          <div><dt className="font-semibold text-muted">Provinsi</dt><dd className="mt-0.5">{m.province || "Nasional"}</dd></div>
          <div><dt className="font-semibold text-muted">Anggota sejak</dt><dd className="mt-0.5">{joinedDate(m.joinedAt)}</dd></div>
          <div><dt className="font-semibold text-muted">Status</dt><dd className="mt-0.5">{STATUS_LABEL[m.status]}</dd></div>
        </dl>
        <p className="mt-6 text-xs text-muted">Cocokkan nama dan nomor di atas dengan yang tercetak di kartu.</p>
      </section>
    );
  }
  const notFound = r.kind === "rejected" && r.code === "NOT_FOUND";
  return (
    <section role="alert" className="rounded-2xl border border-[#f0c9c1] bg-white p-6 sm:p-8">
      <p className="flex items-center gap-2 font-display text-xl font-bold text-[#8a2a1c]"><CircleX aria-hidden className="size-7" />{notFound ? "Kartu tidak dikenali" : "Kartu belum dapat diperiksa"}</p>
      <p className="mt-3 text-sm text-muted">
        {notFound ? "Kode QR ini tidak cocok dengan anggota GENTANI mana pun. Kartu mungkin palsu atau kodenya rusak."
          : r.kind === "unconfigured" ? "Server IPIT belum dikonfigurasi pada deployment ini." : r.kind === "rejected" || r.kind === "error" ? r.message : "Coba lagi beberapa saat lagi."}
      </p>
    </section>
  );
}
