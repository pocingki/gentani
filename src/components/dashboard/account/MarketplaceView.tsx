"use client";

import { useState } from "react";
import { ExternalLink, ShieldCheck, Store, Tractor, Wheat } from "lucide-react";
import { marketplaceService } from "@/services/ipit/account/marketplace.service";
import { PageHeader } from "../shell/PageHeader";

/**
 * Pintu masuk TaniPasar. TaniPasar adalah layanan terpisah (merek, server, dan basis data sendiri);
 * anggota masuk tanpa kata sandi baru lewat token singkat dari GENTANI.
 */
export function MarketplaceView() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function open() {
    setBusy(true); setMsg(null);
    const r = await marketplaceService.open();
    if (r.kind === "ok") { window.location.assign(r.data.url); return; }
    setBusy(false);
    setMsg(r.kind === "unconfigured" ? "Server IPIT belum dikonfigurasi."
      : r.kind === "unauthenticated" ? "Sesi Anda berakhir. Silakan login kembali."
      : "message" in r ? r.message : "Tidak bisa membuka TaniPasar. Coba lagi nanti.");
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Marketplace" description="TaniPasar: pesan jasa dan sarana tani untuk petani dampingan Anda." />
      <section className="overflow-hidden rounded-xl border border-mist bg-white">
        <div className="flex flex-wrap items-center gap-4 p-6" style={{ background: "#ee5a24", color: "#fff" }}>
          <span className="grid size-12 place-items-center rounded-xl bg-white" style={{ color: "#ee5a24" }}><Store aria-hidden className="size-7" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl font-bold">TaniPasar</h2>
            <p className="text-sm opacity-90">Layanan terpisah dari GENTANI. Anda masuk memakai akun GENTANI ini, tanpa kata sandi baru.</p>
          </div>
        </div>
        <div className="grid gap-4 p-6 text-sm sm:grid-cols-3">
          <p className="flex gap-2"><Tractor aria-hidden className="size-5 shrink-0 text-leaf" /> Jasa drone, bajak, dan panen di lahan petani dampingan.</p>
          <p className="flex gap-2"><Wheat aria-hidden className="size-5 shrink-0 text-leaf" /> Pupuk nonsubsidi dan benih, diantar langsung oleh mitra.</p>
          <p className="flex gap-2"><ShieldCheck aria-hidden className="size-5 shrink-0 text-leaf" /> Dana ditahan sampai Anda mengonfirmasi pekerjaan selesai.</p>
        </div>
        <div className="border-t border-mist p-6">
          <button type="button" onClick={open} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-5 font-semibold text-white disabled:opacity-60" style={{ background: "#ee5a24" }}>
            {busy ? "Membuka…" : "Buka TaniPasar"} <ExternalLink aria-hidden className="size-4" />
          </button>
          {msg && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{msg}</p>}
          <p className="mt-4 text-xs text-muted">Yang dibawa ke TaniPasar: nomor anggota, nama, peran, provinsi, serta nama petani dampingan dan lahannya (luas dan kabupaten). NIK, telepon, alamat, dan foto tidak dibawa.</p>
        </div>
      </section>
    </div>
  );
}
