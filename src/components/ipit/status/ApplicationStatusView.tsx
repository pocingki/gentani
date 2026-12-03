"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, CircleX, Clock3, LoaderCircle, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { links } from "@/lib/site";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/portal/StatusBadge";
import { DemoBanner } from "@/components/portal/DemoBanner";
import { ALL_STATUSES, STATUS_META, buildTimeline } from "@/features/ipit/status";
import type { ApplicationRecord, ApplicationStatus } from "@/features/ipit/types";
import { getMyApplication, type ApplicationLookup } from "@/services/ipit/application.service";
import { isMockMode } from "@/services/ipit/api-client";
import { sampleApplication } from "@/services/ipit/mock/samples";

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

        {record.publicNote && (
          <div className="mt-6 rounded-2xl bg-paper p-5">
            <p className="text-sm font-bold text-forest">Catatan dari admin</p>
            <p className="mt-1.5 text-[0.98rem] leading-relaxed">{record.publicNote}</p>
          </div>
        )}

        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          {record.status === "perlu-perbaikan" && (
            <Button href={`${links.ipitDaftar}?perbaikan=1`}>Perbaiki Data</Button>
          )}
          {record.status === "aktif" && <Button href={links.ipitLogin}>Login ke IPIT</Button>}
          {record.status === "menunggu-pengiriman" && <Button href={links.ipitDaftar}>Lanjutkan Pendaftaran</Button>}
          {record.status === "draft" && <Button href={links.ipitDaftar}>Lanjutkan Pendaftaran</Button>}
          {record.status === "ditolak" && (
            <Button href={links.kontak} variant="outline" arrow={false}>Hubungi Admin GENTANI</Button>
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

export function ApplicationStatusView() {
  const [lookup, setLookup] = useState<ApplicationLookup | null>(null);
  const [preview, setPreview] = useState<ApplicationStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyApplication().then((r) => !cancelled && setLookup(r));
    return () => {
      cancelled = true;
    };
  }, []);

  const base = lookup?.kind === "found" ? lookup.record : null;
  const shown: ApplicationRecord | null = preview
    ? { ...sampleApplication(preview), ...(base ? { registrationNumber: base.registrationNumber, applicantName: base.applicantName } : {}) }
    : base;

  return (
    <div className="space-y-6">
      {isMockMode && (
        <DemoBanner>
          Status di bawah berasal dari data demo di browser ini, bukan dari server.
        </DemoBanner>
      )}

      {!lookup && (
        <p role="status" className="flex items-center gap-2 text-muted">
          <LoaderCircle aria-hidden className="size-4 animate-spin" /> Memuat status pendaftaran…
        </p>
      )}

      {lookup?.kind === "unauthenticated" && (
        <div className="rounded-3xl border border-mist bg-white p-8">
          <h2 className="text-2xl font-extrabold text-forest">Masuk untuk melihat status</h2>
          <p className="mt-2 text-muted">Silakan login untuk melihat status pendaftaran Anda.</p>
          <div className="mt-6"><Button href={links.ipitLogin}>Login Pemuda</Button></div>
        </div>
      )}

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

      {isMockMode && lookup && lookup.kind !== "unauthenticated" && (
        <div className="rounded-2xl border border-dashed border-[#7d8d82] p-5">
          <p className="text-sm font-semibold text-ink">Pratinjau tampilan setiap status (mode demo)</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ALL_STATUSES.map((s) => (
              <button key={s} type="button" aria-pressed={preview === s} onClick={() => setPreview(preview === s ? null : s)}
                className={cn(
                  "rounded-full border px-4 py-2 text-sm font-semibold",
                  preview === s ? "border-leaf bg-leaf text-white" : "border-[#7d8d82] hover:border-leaf hover:text-leaf",
                )}>
                {STATUS_META[s].label}
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="text-sm text-muted">
        Butuh bantuan? Hubungi admin GENTANI melalui halaman{" "}
        <Link href={links.kontak} className="font-semibold text-leaf underline">Kontak</Link>.
      </p>
    </div>
  );
}
