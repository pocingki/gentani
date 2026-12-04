"use client";

import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, Notice, useReview } from "../review/shared";
import { inputClass } from "@/components/ui/form";
import { governanceService } from "@/services/ipit/governance/governance.service";
import { isOtp, isSafeQrDataUri } from "@/features/ipit/governance/types";
import type { MfaEnrollment, MfaStatus } from "@/features/ipit/governance/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { ActionResult, btn, when } from "./shared";

/**
 * Pendaftaran & pengelolaan MFA (TOTP). Rahasia ditampilkan SEKALI saat pendaftaran (untuk dimasukkan ke aplikasi autentikator),
 * hanya di state komponen, disembunyikan secara bawaan, dan dibuang setelah aktivasi. Server tidak pernah mengembalikannya lagi.
 */
export function MfaSettings() {
  const { result, reload } = useReview(() => governanceService.mfaStatus(), []);
  return (
    <div className="space-y-6">
      <PageHeader title="Keamanan Akun (MFA)" description="Autentikasi dua faktor dengan aplikasi autentikator (TOTP, mis. Google Authenticator, Microsoft Authenticator, Aegis). Wajib untuk approver keputusan pemilik program." />
      <Gate result={result} subject="Status MFA" onRetry={reload}>{(s) => <Body s={s} reload={reload} />}</Gate>
    </div>
  );
}

function Body({ s, reload }: { s: MfaStatus; reload: () => void }) {
  return (
    <div className="space-y-6">
      {s.isApprover && !s.enrolled && <Notice>Akun Anda ditunjuk sebagai approver governance. Persetujuan keputusan pemilik program tidak dapat dilakukan sebelum MFA aktif.</Notice>}
      {s.holdUntil && <Notice>MFA baru dipulihkan/direset. Tindakan governance ditahan sampai {when(s.holdUntil)} demi keamanan.</Notice>}
      {s.lockedUntil && <Notice>Terlalu banyak kode salah. Verifikasi MFA terkunci sampai {when(s.lockedUntil)}.</Notice>}
      {s.enrolled ? <Enrolled s={s} reload={reload} /> : <Enroll reload={reload} />}
    </div>
  );
}

function Enroll({ reload }: { reload: () => void }) {
  const [pw, setPw] = useState(""); const [secret, setSecret] = useState<MfaEnrollment | null>(null); const [reveal, setReveal] = useState(false);
  const [code, setCode] = useState(""); const [codes, setCodes] = useState<string[] | null>(null); const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const start = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const res = await governanceService.mfaEnroll(pw); setBusy(false); setPw(""); setR(res); if (res.kind === "ok") setSecret(res.data); };
  const activate = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); const res = await governanceService.mfaActivate(code); setBusy(false); setCode(""); setR(res);
    if (res.kind === "ok") { setSecret(null); setReveal(false); setCodes(res.data.recoveryCodes); }
  };
  if (codes) return (
    <Card title="Simpan kode pemulihan" id="kode">
      <p className="text-sm">MFA aktif. Kode di bawah hanya ditampilkan <strong>sekali</strong>. Simpan di tempat aman yang terpisah dari ponsel Anda. Setiap kode sekali pakai; memakainya MENGHAPUS MFA (wajib daftar ulang) dan menahan tindakan governance sementara.</p>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5" aria-label="Kode pemulihan">{codes.map((c) => <li key={c} className="rounded bg-paper px-2 py-1 text-center">{c}</li>)}</ul>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4" /> Saya sudah menyimpan kode pemulihan.</label>
      <button type="button" className={btn.primary} disabled={!saved} onClick={() => { setCodes(null); reload(); }}>Selesai</button>
    </Card>
  );
  if (secret) return (
    <Card title="Langkah 2 — tambahkan ke aplikasi autentikator" id="langkah2">
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Di ponsel, buka aplikasi autentikator → tambah akun → <em>pindai kode QR</em> di bawah.</li>
        <li>Tidak bisa memindai? Pilih <em>masukkan kunci penyiapan</em>, atau ketuk tautan berikut dari ponsel: <a className="font-semibold text-leaf underline" href={secret.otpauthUri}>buka di aplikasi autentikator</a>.</li>
        <li>Nama akun: <strong>GENTANI IPIT</strong>; jenis: berbasis waktu; 6 digit.</li>
      </ol>
      {isSafeQrDataUri(secret.qrCodeDataUri) && (
        <figure className="w-fit rounded-lg border border-mist bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- data URI SVG sekali tampil; tidak boleh lewat optimizer/cache gambar */}
          <img src={secret.qrCodeDataUri} alt="Kode QR pendaftaran autentikator (rahasia — jangan difoto atau dibagikan)" width={240} height={240} className="block size-60" data-testid="mfa-qr" />
          <figcaption className="mt-2 max-w-60 text-xs text-muted">Kode QR ini memuat kunci rahasia. Hanya tampil sekali{secret.expiresAt ? ` sampai ${when(secret.expiresAt)}` : ""}; hilang setelah MFA aktif atau dibatalkan.</figcaption>
        </figure>
      )}
      <div className="rounded-lg border border-mist p-3">
        <p className="text-sm font-semibold">Kunci penyiapan (rahasia — jangan dibagikan, jangan difoto)</p>
        <p className="mt-1 break-all font-mono text-base tracking-wider" aria-live="polite">{reveal ? secret.secret.replace(/(.{4})/g, "$1 ").trim() : "•••• •••• •••• •••• •••• •••• •••• ••••"}</p>
        <button type="button" className="mt-2 text-sm font-semibold text-leaf underline" onClick={() => setReveal((v) => !v)}>{reveal ? "Sembunyikan" : "Tampilkan kunci"}</button>
      </div>
      <form onSubmit={activate} className="space-y-3">
        <label htmlFor="act-code" className="block text-sm font-semibold">Kode 6 digit dari aplikasi</label>
        <input id="act-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className={`${inputClass} max-w-48 font-mono tracking-[0.3em]`} />
        <ActionResult r={r} />
        <div className="flex flex-wrap gap-2"><button type="submit" className={btn.primary} disabled={busy || !isOtp(code)}>{busy ? "Memeriksa…" : "Aktifkan MFA"}</button>
          <button type="button" className={btn.outline} onClick={() => { setSecret(null); setReveal(false); setR(null); }}>Batal</button></div>
        <p className="text-xs text-muted">Pendaftaran kedaluwarsa 15 menit. Pastikan jam ponsel otomatis.</p>
      </form>
    </Card>
  );
  return (
    <Card title="Langkah 1 — konfirmasi kata sandi" id="langkah1">
      <p className="text-sm text-muted">MFA belum aktif. Masukkan kata sandi untuk membuat kunci autentikator baru.</p>
      <form onSubmit={start} className="space-y-3">
        <label htmlFor="enr-pw" className="block text-sm font-semibold">Kata sandi akun</label>
        <input id="enr-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className={`${inputClass} max-w-sm`} />
        <ActionResult r={r} />
        <button type="submit" className={btn.primary} disabled={busy || !pw}>{busy ? "Memproses…" : "Mulai pendaftaran MFA"}</button>
      </form>
    </Card>
  );
}

function Enrolled({ s, reload }: { s: MfaStatus; reload: () => void }) {
  const [mode, setMode] = useState<null | "recover" | "disable">(null);
  const [pw, setPw] = useState(""); const [val, setVal] = useState(""); const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const reset = () => { setPw(""); setVal(""); setR(null); };
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const res = mode === "recover" ? await governanceService.mfaRecover(pw, val) : await governanceService.mfaDisable(pw, val);
    setBusy(false); setPw(""); setVal(""); setR(res); if (res.kind === "ok") { setMode(null); reload(); }
  };
  return (
    <>
      <Card title="MFA aktif" id="aktif">
        <dl className="grid gap-2 sm:grid-cols-[14rem_1fr]">
          <dt className="text-muted">Aktif sejak</dt><dd>{when(s.activatedAt)}</dd>
          <dt className="text-muted">Sisa kode pemulihan</dt><dd>{s.recoveryCodesRemaining}</dd>
          <dt className="text-muted">Wajib untuk governance</dt><dd>{s.requiredForGovernance ? "Ya" : "Tidak (hanya lingkungan non-produksi)"}</dd>
        </dl>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.outline} onClick={() => { reset(); setMode("recover"); }}>Ponsel hilang? Gunakan kode pemulihan</button>
          {!s.isApprover && <button type="button" className={btn.danger} onClick={() => { reset(); setMode("disable"); }}>Nonaktifkan MFA</button>}
        </div>
        {s.isApprover && <p className="text-sm text-muted">Approver governance tidak dapat menonaktifkan MFA.</p>}
      </Card>
      {mode && (
        <Card title={mode === "recover" ? "Pemulihan MFA" : "Nonaktifkan MFA"} id="kelola">
          {mode === "recover" && <Notice>Pemulihan menghapus faktor MFA saat ini dan semua kode pemulihan, mencabut sesi di perangkat lain, dan menahan tindakan governance sementara. Anda wajib mendaftar ulang.</Notice>}
          <form onSubmit={go} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="m-pw" className="mb-1.5 block text-sm font-semibold">Kata sandi akun</label><input id="m-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputClass} /></div>
              <div><label htmlFor="m-val" className="mb-1.5 block text-sm font-semibold">{mode === "recover" ? "Kode pemulihan (XXXXX-XXXXX)" : "Kode MFA (6 digit)"}</label>
                <input id="m-val" autoComplete="off" value={val} onChange={(e) => setVal(mode === "recover" ? e.target.value.toUpperCase().slice(0, 11) : e.target.value.replace(/\D/g, "").slice(0, 6))} className={`${inputClass} font-mono`} /></div>
            </div>
            <ActionResult r={r} />
            <div className="flex flex-wrap gap-2"><button type="submit" className={mode === "recover" ? btn.primary : btn.danger} disabled={busy || !pw || (mode === "recover" ? val.length < 11 : !isOtp(val))}>{busy ? "Memproses…" : mode === "recover" ? "Pulihkan" : "Nonaktifkan"}</button>
              <button type="button" className={btn.outline} onClick={() => { setMode(null); reset(); }}>Batal</button></div>
          </form>
        </Card>
      )}
      {r?.kind === "ok" && !mode && <ActionResult r={r} ok="Berhasil." />}
    </>
  );
}
