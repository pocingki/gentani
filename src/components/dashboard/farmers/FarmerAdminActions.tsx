"use client";

import { useState } from "react";
import type { ConsentMethod, Farmer } from "@/features/ipit/farmers/types";
import { CONSENT_TEXT_VERSION, consentMethodOptions } from "@/config/farmers";
import { todayIso } from "@/lib/field-date";
import { canAssignCompanion, canVerifyFarmer, verificationActions, verificationExplainer, type VerificationAction } from "@/features/ipit/farmers/verification";
import { farmerService } from "@/services/ipit/farmers";
import { dashboardService } from "@/services/ipit/dashboard";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "../shell/SessionContext";
import { useAsyncResult } from "./useAsync";

const errText = (r: { kind: string; message?: string }) =>
  r.kind === "forbidden" ? "Akun Anda tidak berwenang untuk tindakan ini." : r.kind === "unauthenticated" ? "Sesi berakhir. Silakan masuk kembali." : r.message ?? "Gagal menyimpan.";
const btnTone = { primary: "bg-leaf text-white hover:bg-forest", danger: "border border-[#a1301f] text-[#a1301f] hover:bg-[#a1301f] hover:text-white", neutral: "border border-leaf text-leaf hover:bg-leaf hover:text-white" };

/** Panel verifikasi pendaftaran petani: penjelasan status untuk semua peran + tombol keputusan untuk peran verifikator. */
export function FarmerVerificationPanel({ f, onChanged }: { f: Farmer; onChanged: () => void }) {
  const { user } = useSession();
  const toast = useToast();
  const [pick, setPick] = useState<VerificationAction | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const verifier = canVerifyFarmer(user.ipitRole);

  async function submit() {
    if (!pick) return;
    if (reason.trim().length < 5) return setErr("Alasan wajib diisi (minimal 5 karakter).");
    setBusy(true); setErr(null);
    const r = await farmerService.setVerification(f.id, { status: pick.status, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") { toast.push("Keputusan verifikasi disimpan."); setPick(null); setReason(""); onChanged(); }
    else setErr(errText(r));
  }

  return (
    <section aria-labelledby="verif-title" className={cn("rounded-xl border p-4 text-sm", f.registrationStatus === "diajukan" ? "border-amber-300 bg-amber-50" : "border-mist bg-white")}>
      <h2 id="verif-title" className="font-display text-base font-bold text-forest">Verifikasi pendaftaran</h2>
      <p className="mt-1">{verificationExplainer(f.registrationStatus)}</p>
      {verifier && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {verificationActions(f.registrationStatus).map((a) => (
              <button key={a.status} type="button" disabled={busy} onClick={() => { setPick(a); setErr(null); }}
                className={cn("inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold", btnTone[a.tone], pick?.status === a.status && "ring-2 ring-forest ring-offset-2")}>
                {a.label}
              </button>
            ))}
          </div>
          {pick && (
            <div className="space-y-2">
              <label htmlFor="verif-reason" className="block font-semibold">Alasan / catatan untuk “{pick.label}” (wajib, tercatat di audit)</label>
              <textarea id="verif-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg border border-mist p-2" />
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex min-h-11 items-center rounded-full bg-forest px-5 font-semibold text-white disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan keputusan"}</button>
                <button type="button" disabled={busy} onClick={() => { setPick(null); setReason(""); setErr(null); }} className="inline-flex min-h-11 items-center rounded-full px-5 font-semibold text-muted hover:bg-mist">Batal</button>
              </div>
            </div>
          )}
          {err && <p role="alert" className="font-medium text-[#a1301f]">{err}</p>}
        </div>
      )}
    </section>
  );
}

/** Penugasan / penggantian pendamping (Super Admin, Admin Provinsi). Daftar pendamping dari /ipit/companions (cakupan provinsi di server). */
export function AssignCompanionForm({ f, onChanged }: { f: Farmer; onChanged: () => void }) {
  const { user } = useSession();
  return canAssignCompanion(user.ipitRole) ? <AssignCompanionInner f={f} onChanged={onChanged} superAdmin={user.ipitRole === "super_admin"} /> : null;
}
function AssignCompanionInner({ f, onChanged, superAdmin }: { f: Farmer; onChanged: () => void; superAdmin: boolean }) {
  const toast = useToast();
  const { result } = useAsyncResult(() => dashboardService.listCompanions(superAdmin ? f.address.provinceName : undefined), [f.id, superAdmin]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const options = result?.kind === "ok" ? result.data.filter((c) => c.status === "aktif" && c.id !== f.activeCompanion?.id) : [];
  async function submit() {
    if (!to) return setErr("Pilih pendamping tujuan.");
    if (reason.trim().length < 5) return setErr("Alasan wajib diisi (minimal 5 karakter).");
    setBusy(true); setErr(null);
    const r = await farmerService.reassign(f.id, { toCompanionId: to, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") { toast.push("Pendamping ditetapkan."); setTo(""); setReason(""); onChanged(); }
    else setErr(errText(r));
  }

  return (
    <section aria-labelledby="assign-title" className="rounded-lg border border-mist p-4 text-sm">
      <h3 id="assign-title" className="font-semibold">{f.activeCompanion ? "Ganti pendamping" : "Tetapkan pendamping"}</h3>
      {!f.activeCompanion && <p className="mt-1 text-[#8a5a00]">Petani ini belum punya pendamping aktif, sehingga belum ada yang dapat membuat laporan aktivitas untuknya.</p>}
      {result === null ? <p className="mt-2 text-muted">Memuat daftar pendamping…</p>
        : result.kind !== "ok" ? <p role="alert" className="mt-2 text-[#a1301f]">Daftar pendamping gagal dimuat.</p>
        : options.length === 0 ? <p className="mt-2 text-muted">Tidak ada pemuda pendamping aktif lain di provinsi {f.address.provinceName}.</p>
        : (
          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="block">
              <span className="mb-1 block text-muted">Pendamping tujuan</span>
              <select value={to} onChange={(e) => setTo(e.target.value)} className="min-h-11 w-full rounded-lg border border-mist bg-white px-2">
                <option value="">— Pilih —</option>
                {options.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.activeFarmers} petani)</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-muted">Alasan (wajib)</span>
              <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className="min-h-11 w-full rounded-lg border border-mist px-2" />
            </label>
            <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex min-h-11 items-center justify-center rounded-full bg-leaf px-5 font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan"}</button>
          </div>
        )}
      {err && <p role="alert" className="mt-2 font-medium text-[#a1301f]">{err}</p>}
    </section>
  );
}

const CONSENT_EDITORS = ["super_admin", "provincial_admin", "youth_companion"];
export const CONSENT_STATUS_LABEL = { granted: "Berlaku", withdrawn: "Dicabut", refused: "Ditolak petani" } as const;

/**
 * Cabut / catat ulang persetujuan pengumpulan data (pendamping aktif petani, Admin Provinsi, Super Admin; ditegakkan server).
 * Selama persetujuan dicabut, server menolak penambahan data baru untuk petani ini.
 */
export function ConsentChangeForm({ f, onChanged }: { f: Farmer; onChanged: () => void }) {
  const { user } = useSession();
  const toast = useToast();
  const status = f.consent?.status ?? (f.consent?.given ? "granted" : "refused");
  const withdrawing = status === "granted";
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<ConsentMethod | "">("");
  const [note, setNote] = useState("");
  const [givenOn, setGivenOn] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!CONSENT_EDITORS.includes(user.ipitRole ?? "")) return null;
  const label = withdrawing ? "Cabut persetujuan" : "Catat persetujuan baru";
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={cn("inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-semibold", withdrawing ? btnTone.danger : btnTone.neutral)}>{label}</button>;

  async function submit() {
    if (!method) return setErr("Pilih cara persetujuan/pencabutan disampaikan.");
    if (method === "lainnya" && !note.trim()) return setErr("Jelaskan caranya.");
    if (withdrawing && reason.trim().length < 5) return setErr("Alasan pencabutan wajib (minimal 5 karakter).");
    if (!withdrawing && !givenOn) return setErr("Isi tanggal persetujuan diberikan.");
    setBusy(true); setErr(null);
    const r = await farmerService.recordConsent(f.id, { status: withdrawing ? "withdrawn" : "granted", method, methodNote: note.trim() || null, givenOn: withdrawing ? null : givenOn, reason: withdrawing ? reason.trim() : null });
    setBusy(false);
    if (r.kind === "ok") { toast.push(withdrawing ? "Persetujuan dicabut." : "Persetujuan baru dicatat."); setOpen(false); onChanged(); }
    else if (r.kind === "invalid") setErr([r.message, ...Object.values(r.fieldErrors ?? {})].join(" "));
    else setErr(errText(r));
  }
  return (
    <section aria-labelledby="consent-change" className="space-y-3 rounded-xl border border-mist bg-paper p-4 text-sm">
      <h3 id="consent-change" className="font-semibold">{label}</h3>
      {withdrawing && <p className="text-[#8a5a00]">Setelah dicabut, data baru (lahan, unit usaha, laporan) untuk petani ini tidak dapat ditambahkan sampai persetujuan dicatat lagi. Data lama tetap tersimpan sesuai kebijakan retensi.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="mb-1 block text-muted">Cara disampaikan</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as ConsentMethod | "")} className="min-h-11 w-full rounded-lg border border-mist bg-white px-2">
            <option value="">— Pilih —</option>{consentMethodOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></label>
        {method === "lainnya" && <label className="block"><span className="mb-1 block text-muted">Keterangan cara</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="min-h-11 w-full rounded-lg border border-mist px-2" /></label>}
        {withdrawing
          ? <label className="block sm:col-span-2"><span className="mb-1 block text-muted">Alasan pencabutan (wajib)</span><textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg border border-mist p-2" /></label>
          : <label className="block"><span className="mb-1 block text-muted">Tanggal persetujuan diberikan</span><input type="date" max={todayIso()} value={givenOn} onChange={(e) => setGivenOn(e.target.value)} className="min-h-11 w-full rounded-lg border border-mist px-2" /></label>}
      </div>
      {!withdrawing && <p className="text-muted">Pastikan petani sudah dibacakan teks persetujuan versi {CONSENT_TEXT_VERSION} dan menyatakan setuju.</p>}
      {err && <p role="alert" className="font-medium text-[#a1301f]">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex min-h-11 items-center rounded-full bg-forest px-5 font-semibold text-white disabled:opacity-60">{busy ? "Menyimpan…" : `Simpan: ${label}`}</button>
        <button type="button" onClick={() => { setOpen(false); setErr(null); }} className="inline-flex min-h-11 items-center rounded-full px-5 font-semibold text-muted hover:bg-mist">Batal</button>
      </div>
    </section>
  );
}
