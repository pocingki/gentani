"use client";

import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { Card, Gate, idr, Notice, ReasonAction, useReview, when } from "./shared";
import { ContributionAmountsSettings } from "../rewards/ContributionRewards";

const err = (x: { kind: string; message?: string }) => (x.kind === "forbidden" ? "Hanya Super Admin yang dapat mengubah nominal reward." : x.kind === "unauthenticated" ? "Sesi berakhir. Silakan masuk kembali." : x.message ?? "Gagal menyimpan.");

/** Pengaturan nominal reward seragam (Super Admin). Satu nominal untuk semua jenis laporan; berlaku untuk laporan yang disahkan setelah disimpan. */
export function RewardSettingsView() {
  const { result, reload } = useReview(() => reviewService.rewardSetting(), []);
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const n = Number(amount.replace(/[.\s]/g, ""));
    if (!Number.isInteger(n) || n < 1) return setMsg("Isi nominal dalam rupiah (angka bulat, minimal 1).");
    if (reference.trim().length < 3) return setMsg("Isi dasar keputusan (mis. nomor SK atau notulen rapat).");
    if (reason.trim().length < 5) return setMsg("Isi alasan perubahan (minimal 5 karakter).");
    setBusy(true); setMsg(null);
    const r = await reviewService.setRewardSetting({ amountIdr: n, reference: reference.trim(), reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") { toast.push(`Nominal reward ${idr(n)} disimpan dan berlaku.`); setAmount(""); setReference(""); setReason(""); reload(); }
    else setMsg(err(r));
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Pengaturan Reward" description="Nominal reward pemuda pendamping: laporan aktivitas petani, pendaftaran petani, pengukuran lahan, dan unit usaha. Hanya Super Admin yang dapat mengubahnya." />
      <h2 className="font-display text-xl font-bold text-forest">1. Laporan aktivitas petani</h2>
      <Gate result={result} subject="Pengaturan reward" onRetry={reload}>
        {(s) => (
          <div className="space-y-6">
            <Card title="Nominal laporan aktivitas yang berlaku">
              {s.current ? (
                <div className="space-y-1 text-sm">
                  <p className="font-display text-3xl font-extrabold text-forest">{idr(s.current.amountIdr)} <span className="text-base font-semibold text-muted">per laporan</span></p>
                  <p className="text-muted">Ditetapkan {s.current.setBy} · {when(s.current.setAt)} · dasar: {s.current.reference ?? "—"}</p>
                </div>
              ) : <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-[#8a5a00]">Belum ada nominal reward. Selama belum diatur, laporan yang disetujui <strong>tidak</strong> menghasilkan reward.</p>}
              <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">
                <li>Berlaku sama untuk semua jenis laporan aktivitas.</li>
                <li>Syarat: laporan disetujui reviewer dan memiliki minimal {s.conditions.minAttachments} foto/berkas bukti.</li>
                <li>Reward tercatat &quot;Menunggu&quot;, lalu disahkan manusia di menu Monitoring Reward. Tidak ada pembayaran di sistem ini.</li>
                <li>Tanpa batas jumlah laporan per bulan.</li>
                <li>Perubahan nominal berlaku untuk laporan yang disetujui setelah disimpan; reward yang sudah tercatat tidak berubah.</li>
              </ul>
            </Card>

            <Card title={s.current ? "Ubah nominal laporan aktivitas" : "Tetapkan nominal laporan aktivitas"}>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="block text-sm"><span className="mb-1 block font-semibold">Nominal per laporan (Rp)</span>
                  <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="mis. 50000" className={inputClass} /></label>
                <label className="block text-sm"><span className="mb-1 block font-semibold">Dasar keputusan</span>
                  <input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="Nomor SK / notulen rapat" className={inputClass} /></label>
                <label className="block text-sm"><span className="mb-1 block font-semibold">Alasan perubahan</span>
                  <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={inputClass} /></label>
              </div>
              {msg && <p role="alert" className="mt-2 text-sm font-medium text-[#a1301f]">{msg}</p>}
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" disabled={busy} onClick={() => void save()} className="min-h-11 rounded-full bg-leaf px-6 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan nominal"}</button>
                {s.current && <ReasonAction label="Hentikan reward" tone="danger" onSubmit={async (r) => { const x = await reviewService.disableRewardSetting(r); if (x.kind === "ok") { toast.push("Reward dihentikan."); reload(); return null; } return err(x); }} />}
              </div>
              <p className="mt-3 text-xs text-muted">Setiap perubahan tercatat di Jejak Audit (siapa, kapan, nominal lama → baru, dasar keputusan).</p>
            </Card>

            {s.otherActiveRules > 0 && <Notice>Masih ada {s.otherActiveRules} aturan reward lama yang aktif. Aturan itu dinonaktifkan otomatis saat nominal disimpan.</Notice>}

            <Card title="Riwayat nominal">
              {s.history.length === 0 ? <p className="text-sm text-muted">Belum ada riwayat.</p> : (
                <ul className="divide-y divide-mist text-sm">{s.history.map((h) => (
                  <li key={h.version} className="py-2">
                    <p className="font-semibold">{idr(h.amountIdr)} {h.active ? <span className="ml-2 rounded-full bg-moss px-2 py-0.5 text-xs text-forest">Berlaku</span> : <span className="ml-2 text-xs text-muted">berakhir {when(h.endedAt)}</span>}</p>
                    <p className="text-muted">{h.setBy} · {when(h.setAt)} · dasar {h.reference ?? "—"} · {h.reason}</p>
                  </li>))}</ul>)}
            </Card>
          </div>)}
      </Gate>
      <h2 className="pt-4 font-display text-xl font-bold text-forest">2. Pendaftaran petani, pengukuran lahan, dan unit usaha</h2>
      <p className="text-sm text-muted">Setiap jenis kontribusi memiliki nominal sendiri. Reward tercatat &quot;Menunggu&quot; setelah syaratnya terpenuhi (termasuk foto langsung dari kamera aplikasi), lalu disahkan manusia di Monitoring Reward.</p>
      <ContributionAmountsSettings />
    </div>
  );
}
