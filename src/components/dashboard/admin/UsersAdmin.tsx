"use client";

import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { Card, Gate, useReview } from "../review/shared";
import { ActionResult, btn } from "../governance/shared";
import { Badge } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/form";
import type { ReviewResult } from "@/features/ipit/review/types";
import { adminService, type AdminUser } from "@/services/ipit/admin/admin.service";

const ROLES: { v: AdminUser["role"]; label: string }[] = [
  { v: "youth_companion", label: "Pemuda Pendamping" }, { v: "reviewer", label: "Peninjau" },
  { v: "provincial_admin", label: "Admin Provinsi" }, { v: "super_admin", label: "Super Admin" },
];
const roleLabel = (r: string) => ROLES.find((x) => x.v === r)?.label ?? r;

/** Manajemen akun oleh Super Admin. Semua perubahan diotorisasi & diaudit server; perubahan peran/provinsi/nonaktif mencabut sesi pengguna. */
export function UsersAdmin() {
  const { result, reload } = useReview(() => adminService.users(), []);
  const [q, setQ] = useState("");
  return (
    <div className="space-y-6">
      <PageHeader title="Pengguna" description="Akun IPIT dari server. Pembuatan, perubahan peran/provinsi, penonaktifan, dan pengaturan ulang kata sandi tercatat di jejak audit." />
      <CreateUser onDone={reload} />
      <div className="md:max-w-sm"><label htmlFor="u-q" className="mb-1 block text-sm font-semibold">Cari nama atau email</label><input id="u-q" className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Gate result={result} subject="Daftar pengguna" onRetry={reload}>
        {(users) => {
          const shown = users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(q.trim().toLowerCase()));
          return shown.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">{users.length === 0 ? "Belum ada pengguna." : "Tidak ada pengguna yang cocok."}</p> : (
            <ul className="space-y-3" data-testid="user-list">{shown.map((u) => <UserRow key={u.id} u={u} onChange={reload} />)}</ul>
          );
        }}
      </Gate>
    </div>
  );
}

function UserRow({ u, onChange }: { u: AdminUser; onChange: () => void }) {
  const me = useSession().user;
  const self = me.email === u.email;
  const [open, setOpen] = useState<null | "edit" | "reset">(null);
  const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true); const res = await adminService.updateUser(u.id, { active: !u.active }); setBusy(false); setR(res); if (res.kind === "ok") onChange();
  }
  return (
    <li className="rounded-xl border border-mist bg-white p-4 text-sm" data-testid="user-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold">{u.name} <span className="font-normal text-muted">· {u.email}</span></p>
          <p className="text-muted">{roleLabel(u.role)} · {u.province ?? "semua provinsi"}{u.reviewLimitIdr !== null ? ` · batas tinjau Rp${u.reviewLimitIdr.toLocaleString("id-ID")}` : ""}</p></div>
        <Badge tone={u.active ? "success" : "neutral"}>{u.active ? "Aktif" : "Nonaktif"}</Badge>
      </div>
      {!self && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btn.outline} onClick={() => setOpen(open === "edit" ? null : "edit")}>Ubah peran/provinsi</button>
          <button type="button" className={btn.outline} onClick={() => setOpen(open === "reset" ? null : "reset")}>Atur ulang kata sandi</button>
          <button type="button" className={u.active ? btn.danger : btn.outline} disabled={busy} onClick={toggle}>{u.active ? "Nonaktifkan" : "Aktifkan"}</button>
        </div>
      )}
      {self && <p className="mt-2 text-xs text-muted">Akun Anda sendiri: ubah kata sandi lewat Profil dan Pengaturan.</p>}
      <div className="mt-3"><ActionResult r={r} ok="Perubahan disimpan." /></div>
      {open === "edit" && <EditUser u={u} onDone={() => { setOpen(null); onChange(); }} />}
      {open === "reset" && <ResetPassword u={u} onDone={() => setOpen(null)} />}
    </li>
  );
}

function EditUser({ u, onDone }: { u: AdminUser; onDone: () => void }) {
  const [role, setRole] = useState(u.role); const [province, setProvince] = useState(u.province ?? ""); const [limit, setLimit] = useState(u.reviewLimitIdr === null ? "" : String(u.reviewLimitIdr));
  const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const lim = limit.trim() === "" ? null : Number(limit);
    setBusy(true); const res = await adminService.updateUser(u.id, { role, province: province.trim() || null, reviewLimitIdr: lim }); setBusy(false); setR(res);
    if (res.kind === "ok") onDone();
  }
  return (
    <form onSubmit={save} className="mt-3 grid gap-3 rounded-lg bg-paper p-3 sm:grid-cols-3">
      <div><label htmlFor={`r-${u.id}`} className="mb-1 block text-xs font-semibold">Peran</label><select id={`r-${u.id}`} className={inputClass} value={role} onChange={(e) => setRole(e.target.value as AdminUser["role"])}>{ROLES.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select></div>
      <div><label htmlFor={`p-${u.id}`} className="mb-1 block text-xs font-semibold">Provinsi</label><input id={`p-${u.id}`} className={inputClass} value={province} onChange={(e) => setProvince(e.target.value)} /></div>
      <div><label htmlFor={`l-${u.id}`} className="mb-1 block text-xs font-semibold">Batas nominal tinjau (Rp, opsional)</label><input id={`l-${u.id}`} inputMode="numeric" className={inputClass} value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} /></div>
      <div className="sm:col-span-3"><p className="mb-2 text-xs text-muted">Perubahan peran atau provinsi mencabut seluruh sesi pengguna ini.</p><button type="submit" disabled={busy} className={btn.primary}>Simpan</button></div>
      <div className="sm:col-span-3"><ActionResult r={r} /></div>
    </form>
  );
}

function ResetPassword({ u, onDone }: { u: AdminUser; onDone: () => void }) {
  const [pw, setPw] = useState(""); const [reason, setReason] = useState("");
  const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); const res = await adminService.resetPassword(u.id, pw, reason); setBusy(false); setR(res); setPw("");
    if (res.kind === "ok") setTimeout(onDone, 1500);
  }
  return (
    <form onSubmit={save} className="mt-3 grid gap-3 rounded-lg bg-paper p-3 sm:grid-cols-2">
      <div><label htmlFor={`pw-${u.id}`} className="mb-1 block text-xs font-semibold">Kata sandi sementara (min. 10)</label><input id={`pw-${u.id}`} type="password" autoComplete="new-password" className={inputClass} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div><label htmlFor={`rs-${u.id}`} className="mb-1 block text-xs font-semibold">Alasan / rujukan verifikasi identitas</label><input id={`rs-${u.id}`} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <div className="sm:col-span-2"><p className="mb-2 text-xs text-muted">Serahkan kata sandi sementara lewat kanal aman. Seluruh sesi pengguna dicabut; minta pengguna menggantinya di Profil setelah masuk.</p><button type="submit" disabled={busy} className={btn.primary}>Atur ulang</button></div>
      <div className="sm:col-span-2"><ActionResult r={r} ok="Kata sandi diatur ulang dan sesi pengguna dicabut." /></div>
    </form>
  );
}

function CreateUser({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ email: "", name: "", role: "youth_companion" as AdminUser["role"], province: "", password: "" });
  const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const res = await adminService.createUser({ ...v, province: v.province.trim() || null, reviewLimitIdr: null });
    setBusy(false); setR(res);
    if (res.kind === "ok") { setV({ email: "", name: "", role: "youth_companion", province: "", password: "" }); onDone(); } else setV((x) => ({ ...x, password: "" }));
  }
  if (!open) return <button type="button" className={btn.primary} onClick={() => setOpen(true)}>Tambah pengguna</button>;
  return (
    <Card title="Tambah pengguna">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="nu-name" className="mb-1 block text-sm font-semibold">Nama</label><input id="nu-name" className={inputClass} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
        <div><label htmlFor="nu-email" className="mb-1 block text-sm font-semibold">Email</label><input id="nu-email" type="email" className={inputClass} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></div>
        <div><label htmlFor="nu-role" className="mb-1 block text-sm font-semibold">Peran</label><select id="nu-role" className={inputClass} value={v.role} onChange={(e) => setV({ ...v, role: e.target.value as AdminUser["role"] })}>{ROLES.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select></div>
        <div><label htmlFor="nu-prov" className="mb-1 block text-sm font-semibold">Provinsi {v.role === "super_admin" ? "(opsional)" : "(wajib)"}</label><input id="nu-prov" className={inputClass} value={v.province} onChange={(e) => setV({ ...v, province: e.target.value })} /></div>
        <div><label htmlFor="nu-pw" className="mb-1 block text-sm font-semibold">Kata sandi awal (min. 10)</label><input id="nu-pw" type="password" autoComplete="new-password" className={inputClass} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></div>
        <div className="flex items-end gap-2 sm:col-span-2"><button type="submit" disabled={busy} className={btn.primary}>Simpan pengguna</button><button type="button" className={btn.outline} onClick={() => { setOpen(false); setR(null); }}>Tutup</button></div>
        <div className="sm:col-span-2"><ActionResult r={r} ok="Pengguna dibuat." /></div>
      </form>
    </Card>
  );
}
