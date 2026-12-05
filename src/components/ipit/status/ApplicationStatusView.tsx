"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, CircleX, Clock3, LoaderCircle, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { contactHref, links } from "@/lib/site";
import { ContactAdmin } from "@/components/portal/ContactAdmin";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/portal/StatusBadge";
import { ServiceConfigNotice } from "@/components/portal/ServiceConfigNotice";
import { STATUS_META, buildTimeline } from "@/features/ipit/status";
import { STATUS_POLL_DELAYS_MS } from "@/features/ipit/status-poll";
import type { ApplicationRecord, ApplicationStatus } from "@/features/ipit/types";
import { getMyApplication, type ApplicationLookup } from "@/services/ipit/application.service";
import { registrationStatusService } from "@/services/ipit/registration-status.service";
import { revisableLabel } from "@/features/ipit/registration-review";
import { Field, inputClass } from "@/components/ui/form";
import { RevisionForm } from "./RevisionForm";
import { ActivationForm } from "./ActivationForm";

function formatDate(iso: string | null) {
  if (!iso) return "Belum dikirim";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function Timeline({ status }: { status: ApplicationStatus }) {
  const steps = buildTimeline(status);
  return (
    <ol aria-label="Timeline proses pendaftaran" className="relative">
      <span aria-hidden className="absolute bottom-4 left-[0.95rem] top-4 w-px bg-leaf/25" />
      {steps.map((s) => (
        <li key={s.key} aria-current={s.state === "current" || s.state === "problem" ? "step" : undefined}
          className="relative flex items-center gap-4 py-2.5">
          <span
            className={cn(
              "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full",
              s.state === "done" && "bg-leaf text-white",
              s.state === "current" && "border-2 border-leaf bg-white text-leaf",
              s.state === "problem" && "bg-[#a1301f] text-white",
              s.state === "upcoming" && "border border-[#7d8d82] bg-white text-muted",
            )}
          >
            {s.state === "done" && <Check aria-hidden className="size-4" strokeWidth={3} />}
            {s.state === "current" && <Clock3 aria-hidden className="size-4" />}
            {s.state === "problem" &&
              (s.key === "ditolak" ? <CircleX aria-hidden className="size-4" /> : <TriangleAlert aria-hidden className="size-4" />)}
          </span>
          <span
            className={cn(
              "text-[0.98rem]",
              s.state === "upcoming" ? "text-muted" : "font-semibold text-ink",
            )}
          >
            {s.label}
            <span className="sr-only">
              {s.state === "done" ? " — selesai" : s.state === "current" || s.state === "problem" ? " — tahap saat ini" : " — belum"}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function RecordView({ record }: { record: ApplicationRecord }) {
  const meta = STATUS_META[record.status];
  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section aria-labelledby="ringkasan-title" className="rounded-3xl border border-mist bg-white p-6 sm:p-8 lg:col-span-7">
        <h2 id="ringkasan-title" className="sr-only">Ringkasan pendaftaran</h2>
        <StatusBadge status={record.status} />
        <p className="mt-4 text-[1.05rem] leading-relaxed text-ink" data-testid="status-desc">{meta.description}</p>

        <dl className="mt-7 divide-y divide-mist border-y border-mist text-[0.97rem]">
          <div className="grid gap-0.5 py-3 sm:grid-cols-[11rem_1fr]">
            <dt className="text-muted">Nomor registrasi</dt>
            <dd className="font-display font-bold tracking-wide">{record.registrationNumber}</dd>
          </div>
          <div className="grid gap-0.5 py-3 sm:grid-cols-[11rem_1fr]">
            <dt className="text-muted">Nama pendaftar</dt>
            <dd className="font-medium">{record.applicantName}</dd>
          </div>
          <div className="grid gap-0.5 py-3 sm:grid-cols-[11rem_1fr]">
            <dt className="text-muted">Tanggal pendaftaran</dt>
            <dd className="font-medium">{formatDate(record.submittedAt)}</dd>
          </div>
        </dl>

        {record.checkInProgress && (
          <div role="status" data-testid="check-in-progress" className="mt-6 flex gap-3 rounded-2xl border border-mist bg-paper p-5">
            <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin text-leaf motion-reduce:animate-none" />
            <div>
              <p className="text-sm font-bold text-forest">Pemeriksaan otomatis sedang berjalan</p>
              <p className="mt-1 text-[0.95rem]">Data Anda sudah tersimpan. Hasil pemeriksaan belum final dan akan tampil di halaman ini. Anda boleh menutup halaman lalu mengecek lagi dengan nomor pendaftaran dan tanggal lahir.</p>
            </div>
          </div>
        )}

        {record.status === "perlu-perbaikan" && record.revisionFields && record.revisionFields.length > 0 && (
          <div className="mt-6 rounded-2xl border border-[#f0c9a8] bg-[#fdf3ea] p-5">
            <p className="text-sm font-bold text-[#7a3a0b]">Bagian yang perlu diperbaiki</p>
            <p className="mt-1.5 text-[0.98rem]">{record.revisionFields.map(revisableLabel).join(", ")}</p>
          </div>
        )}

        {record.publicNote && (
          <div className="mt-6 rounded-2xl bg-paper p-5">
            <p className="text-sm font-bold text-forest">Catatan dari admin</p>
            <p className="mt-1.5 text-[0.98rem] leading-relaxed whitespace-pre-line">{record.publicNote}</p>
          </div>
        )}

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          {record.status === "aktif" && <Button href={links.ipitLogin}>Login ke IPIT</Button>}
          {record.status === "menunggu-pengiriman" && <Button href={links.ipitDaftar}>Lanjutkan Pendaftaran</Button>}
          {record.status === "draft" && <Button href={links.ipitDaftar}>Lanjutkan Pendaftaran</Button>}
          {record.status === "ditolak" && contactHref && (
            <Button href={contactHref} variant="outline" arrow={false}>Hubungi Admin GENTANI</Button>
          )}
        </div>
      </section>

      <section aria-labelledby="timeline-title" className="rounded-3xl border border-mist bg-white p-6 sm:p-8 lg:col-span-5">
        <h2 id="timeline-title" className="mb-3 font-display text-lg font-bold text-forest">Proses pendaftaran</h2>
        <Timeline status={record.status} />
      </section>
    </div>
  );
}

/**
 * Cek status tanpa akun: nomor pendaftaran + tanggal lahir (POST /ipit/registrations/status). Bila diminta perbaikan,
 * formulir perbaikan tampil di bawah ringkasan. Server membatasi percobaan per IP dan per nomor.
 */
function LookupByNumber() {
  const [number, setNumber] = useState(""); const [birth, setBirth] = useState("");
  const [creds, setCreds] = useState<{ number: string; birth: string } | null>(null);
  const [record, setRecord] = useState<ApplicationRecord | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  const [pollNote, setPollNote] = useState<string | null>(null); const [pollRound, setPollRound] = useState(0);

  async function load(n: string, b: string) {
    setBusy(true); setError(null); setPollNote(null);
    try {
      const r = await registrationStatusService.lookup(n, b);
      if (r.kind === "found") { setRecord(r.record); setCreds({ number: n, birth: b }); } else { setRecord(null); setCreds(null); setError(r.message); }
    } finally { setBusy(false); }
  }

  // Pemeriksaan otomatis masih berjalan → pantau hasilnya dari server dengan jadwal berbatas & melambat (bukan polling tanpa akhir).
  const checking = !!record?.checkInProgress;
  useEffect(() => {
    if (!checking || !creds) return;
    let cancelled = false; let attempt = 0; let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await registrationStatusService.lookup(creds.number, creds.birth);
      if (cancelled) return;
      if (r.kind === "found") { setRecord(r.record); if (!r.record.checkInProgress) return; }
      else { setPollNote(`Hasil pemeriksaan belum dapat dimuat: ${r.message}`); return; }
      attempt += 1;
      if (attempt >= STATUS_POLL_DELAYS_MS.length) { setPollNote("Pemeriksaan masih berjalan. Perbarui status beberapa menit lagi."); return; }
      timer = setTimeout(tick, STATUS_POLL_DELAYS_MS[attempt]);
    };
    timer = setTimeout(tick, STATUS_POLL_DELAYS_MS[0]);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [checking, creds, pollRound]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSent(false);
    if (!number.trim() || !birth) { setError("Isi nomor pendaftaran dan tanggal lahir."); return; }
    await load(number, birth);
  }

  return (
    <div className="space-y-6">
      {!record && (
        <section aria-labelledby="cek-title" className="rounded-3xl border border-mist bg-white p-6 sm:p-8">
          <h2 id="cek-title" className="text-2xl font-extrabold text-forest">Cek status pendaftaran</h2>
          <p className="mt-2 max-w-xl text-muted">Masukkan nomor pendaftaran (REG-…) yang Anda terima setelah mendaftar dan tanggal lahir sesuai formulir.</p>
          <form onSubmit={submit} noValidate className="mt-6 grid max-w-xl gap-4 sm:grid-cols-2">
            <Field id="cek-number" label="Nomor pendaftaran" required>
              {(p) => <input {...p} value={number} onChange={(e) => setNumber(e.target.value)} autoComplete="off" placeholder="REG-2026-…" className={inputClass} />}
            </Field>
            <Field id="cek-birth" label="Tanggal lahir" required>
              {(p) => <input {...p} type="date" value={birth} onChange={(e) => setBirth(e.target.value)} className={inputClass} />}
            </Field>
            {error && <p role="alert" className="rounded-xl bg-[#f6dcd7] px-4 py-3 text-sm font-medium text-[#8a2a1c] sm:col-span-2">{error}</p>}
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className="inline-flex items-center justify-center rounded-full bg-leaf px-6 py-3.5 text-[0.95rem] font-semibold text-white transition-colors hover:bg-forest disabled:opacity-60">{busy ? "Memeriksa…" : "Cek Status"}</button>
            </div>
          </form>
          <p className="mt-6 text-sm text-muted">Sudah punya akun pendamping? <Link href={links.ipitLogin} className="font-semibold text-leaf underline">Login ke IPIT</Link>.</p>
        </section>
      )}
      {sent && <p role="status" data-testid="revision-sent" className="rounded-xl bg-moss px-4 py-3 text-sm font-semibold text-forest">Perbaikan tersimpan. Pendaftaran Anda diperiksa ulang; status di bawah dibaca langsung dari server.</p>}
      {record && <RecordView record={record} />}
      {record && creds && pollNote && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm">
          <span>{pollNote}</span>
          <button type="button" disabled={busy} onClick={() => { void load(creds.number, creds.birth).then(() => setPollRound((x) => x + 1)); }} className="font-semibold text-leaf underline disabled:opacity-60">{busy ? "Memuat…" : "Perbarui status"}</button>
        </div>
      )}
      {record && creds && record.status === "perlu-perbaikan" && (
        <RevisionForm key={record.revisionCount ?? 0} registrationNumber={creds.number} birthDate={creds.birth} fields={record.revisionFields ?? []}
          onDone={(b) => { setSent(true); setCreds({ number: creds.number, birth: b }); void load(creds.number, b); }} />
      )}
      {record && creds && record.status === "disetujui" && record.accountActivation === "pending" && (
        <ActivationForm registrationNumber={creds.number} birthDate={creds.birth} email={record.loginEmail} onDone={() => void load(creds.number, creds.birth)} />
      )}
      {record && record.status === "disetujui" && record.accountActivation === "inactive" && (
        <p role="status" className="rounded-xl bg-paper px-4 py-3 text-sm">Akun Anda sedang dinonaktifkan. Hubungi admin GENTANI.</p>
      )}
      {record && <button type="button" onClick={() => { setRecord(null); setCreds(null); setSent(false); setPollNote(null); }} className="text-sm font-semibold text-leaf underline">Cek nomor pendaftaran lain</button>}
    </div>
  );
}

export function ApplicationStatusView() {
  const [lookup, setLookup] = useState<ApplicationLookup | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyApplication().then((r) => !cancelled && setLookup(r));
    return () => {
      cancelled = true;
    };
  }, []);

  const base = lookup?.kind === "found" ? lookup.record : null;
  const shown: ApplicationRecord | null = base;

  return (
    <div className="space-y-6">
      <ServiceConfigNotice />

      {!lookup && (
        <p role="status" className="flex items-center gap-2 text-muted">
          <LoaderCircle aria-hidden className="size-4 animate-spin" /> Memuat status pendaftaran…
        </p>
      )}

      {lookup?.kind === "unauthenticated" && <LookupByNumber />}

      {lookup?.kind === "error" && (
        <p role="alert" className="rounded-xl bg-[#f6dcd7] px-4 py-3 text-sm font-medium text-[#8a2a1c]">{lookup.message}</p>
      )}

      {lookup?.kind === "none" && !shown && (
        <div className="rounded-3xl border border-mist bg-white p-8">
          <h2 className="text-2xl font-extrabold text-forest">Belum ada pendaftaran</h2>
          <p className="mt-2 max-w-md text-muted">
            Kami belum menemukan pendaftaran untuk Anda. Mulai pendaftaran sebagai pemuda pendamping.
          </p>
          <div className="mt-6"><Button href={links.ipitDaftar}>Daftar sebagai Pemuda</Button></div>
        </div>
      )}

      {shown && <RecordView record={shown} />}


      <p className="text-sm text-muted">
        Butuh bantuan? Hubungi <ContactAdmin className="font-semibold text-leaf underline" />.
      </p>
    </div>
  );
}
