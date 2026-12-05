"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Check, Circle, Pencil } from "lucide-react";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { completenessItems, completenessPercent } from "@/features/ipit/farmers/completeness";
import { GENDER_LABEL, METHOD_LABEL, SECTOR_LABEL, SOURCE_LABEL, VERIFICATION_LABEL } from "@/features/ipit/farmers/labels";
import { validateEvidenceFile } from "@/features/ipit/farmers/validation";
import type { Farmer } from "@/features/ipit/farmers/types";
import { farmerService } from "@/services/ipit/farmers";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "../shell/PageHeader";
import { CompletenessMeter, FarmerIdText, RegistrationBadge, SectorChips } from "./badges";
import { FarmerLandPanel } from "../land/FarmerLandPanel";
import { FarmerActivityPanel } from "../activity/FarmerActivityPanel";
import { FarmerBusinessPanel } from "../business/FarmerBusinessPanel";
import { NikField } from "./NikField";
import { LoadingNote, ServiceError } from "./ServiceStates";
import { useAsyncResult } from "./useAsync";
import { consentEvidence } from "@/config/farmers";
import { FarmerAiPanel } from "./FarmerAiPanel";
import { ContributionPhotoManager } from "../rewards/CameraPhotos";
import { useSession } from "../shell/SessionContext";
import { AssignCompanionForm, CONSENT_STATUS_LABEL, ConsentChangeForm, FarmerVerificationPanel } from "./FarmerAdminActions";

const TABS = [
  ["ringkasan", "Ringkasan"], ["identitas", "Identitas dan alamat"], ["sektor", "Sektor usaha"], ["lahan", "Data lahan"],
  ["aktivitas", "Riwayat aktivitas"], ["pendamping", "Riwayat pendamping"], ["dokumen", "Dokumen dan persetujuan"], ["audit", "Riwayat audit"],
] as const;
type TabId = (typeof TABS)[number][0];

export function FarmerDetail({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => farmerService.get(id), [id]);
  const [tab, setTab] = useState<TabId>("ringkasan");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (result === null) return <LoadingNote>Memuat data petani…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data petani" />;
  const f = result.data;

  function onKey(e: React.KeyboardEvent, i: number) {
    const move = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (move === null) return;
    e.preventDefault();
    const n = (move + TABS.length) % TABS.length;
    setTab(TABS[n][0]);
    refs.current[TABS[n][0]]?.focus();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={f.fullName}
        description={undefined}
        actions={
          <Link href={`/ipit/dashboard/petani/${encodeURIComponent(f.id)}/edit`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">
            <Pencil aria-hidden className="size-4" /> Ubah data
          </Link>
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span>ID Petani: <FarmerIdText id={f.nationalFarmerId} /></span>
        <RegistrationBadge status={f.registrationStatus} />
        <span className="text-muted">Verifikasi data: {VERIFICATION_LABEL[f.verificationStatus]}</span>
      </div>
      <FarmerVerificationPanel f={f} onChanged={reload} />

      <div role="tablist" aria-label="Bagian data petani" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map(([tid, label], i) => (
          <button key={tid} ref={(el) => { refs.current[tid] = el; }} type="button" role="tab" id={`tab-${tid}`} aria-selected={tab === tid} aria-controls={`panel-${tid}`}
            tabIndex={tab === tid ? 0 : -1} onClick={() => setTab(tid)} onKeyDown={(e) => onKey(e, i)}
            className={cn("min-h-11 shrink-0 rounded-lg px-4 text-sm font-semibold", tab === tid ? "bg-forest text-white" : "text-ink/80 hover:bg-mist")}>
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={0} className="rounded-xl border border-mist bg-white p-5 sm:p-6">
        {tab === "ringkasan" && <Overview f={f} />}
        {tab === "identitas" && <IdentityTab f={f} />}
        {tab === "sektor" && <SectorsTab f={f} />}
        {tab === "lahan" && <FarmerLandPanel farmerId={f.id} />}
        {tab === "aktivitas" && <div className="space-y-6"><FarmerAiPanel farmerId={f.id} kind="progress" /><FarmerActivityPanel farmerId={f.id} /></div>}
        {tab === "pendamping" && <AssignmentsTab f={f} onChanged={reload} />}
        {tab === "dokumen" && <ConsentTab f={f} onChanged={reload} />}
        {tab === "audit" && <AuditTab id={f.id} />}
      </div>
    </div>
  );
}

function Dl({ children }: { children: React.ReactNode }) {
  return <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[11rem_1fr]">{children}</dl>;
}
const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (<><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{children}</dd></>);
const Blank = () => <span className="text-muted">Belum diisi</span>;

function Overview({ f }: { f: Farmer }) {
  const items = completenessItems(f);
  return (
    <div className="space-y-6">
      <Dl>
        <Row k="Sektor usaha"><SectorChips sectors={f.sectors} main={f.mainSector} /></Row>
        <Row k="Domisili">{f.address.regencyName}, {f.address.provinceName}</Row>
        <Row k="Pendamping aktif">{f.activeCompanion?.name ?? <span className="text-muted">Belum ditugaskan</span>}</Row>
        <Row k="Terdaftar">{formatShortDate(f.registeredAt)} · {SOURCE_LABEL[f.registrationSource]}</Row>
        <Row k="Terakhir diperbarui">{formatShortDate(f.updatedAt)}</Row>
        <Row k="Kelengkapan data"><CompletenessMeter value={completenessPercent(f)} /></Row>
      </Dl>
      <section aria-labelledby="chk-title">
        <h2 id="chk-title" className="mb-2 font-display text-base font-bold text-forest">Kelengkapan data</h2>
        <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-2">
              {i.filled ? <Check aria-hidden className="size-4 text-leaf" /> : <Circle aria-hidden className="size-4 text-muted" />}
              <span>{i.label}{!i.required && " (opsional)"}</span>
              <span className="sr-only">{i.filled ? ": lengkap" : ": belum lengkap"}</span>
            </li>
          ))}
        </ul>
      </section>
      <ContributionPhotoManager target="farmers" id={f.id} canAdd={useSession().user.ipitRole === "youth_companion"} what="pendataan petani" />
      <FarmerAiPanel farmerId={f.id} kind="data" />
    </div>
  );
}

function IdentityTab({ f }: { f: Farmer }) {
  const a = f.address;
  return (
    <div className="space-y-6">
      <Dl>
        <Row k="Nama lengkap">{f.fullName}</Row>
        <Row k="NIK"><NikField farmerId={f.id} masked={f.nikMasked} /></Row>
        <Row k="Tanggal lahir">{formatShortDate(f.birthDate)}</Row>
        <Row k="Jenis kelamin">{GENDER_LABEL[f.gender]}</Row>
        <Row k="Telepon">{f.phone}</Row>
        <Row k="Email">{f.email ?? <Blank />}</Row>
        <Row k="Pekerjaan">{f.occupation ?? <Blank />}</Row>
      </Dl>
      <section aria-labelledby="addr-title">
        <h2 id="addr-title" className="mb-3 font-display text-base font-bold text-forest">Alamat domisili</h2>
        <Dl>
          <Row k="Provinsi">{a.provinceName}</Row>
          <Row k="Kabupaten/kota">{a.regencyName}</Row>
          <Row k="Kecamatan">{a.districtName}</Row>
          <Row k="Desa/kelurahan">{a.villageName}</Row>
          <Row k="Alamat lengkap">{a.address}</Row>
          <Row k="Kode pos">{a.postalCode ? a.postalCode : <Blank />}</Row>
        </Dl>
        <p className="mt-3 text-xs text-muted">Ini adalah domisili petani, bukan batas wilayah data. Lahan dan unit usaha dapat berada di provinsi lain.</p>
      </section>
    </div>
  );
}

function SectorsTab({ f }: { f: Farmer }) {
  return (
    <div className="space-y-8">
      {f.sectors.length === 0 ? <p className="text-muted">Sektor usaha belum diisi.</p> : (
        <ul className="space-y-2 text-sm">
          {f.sectors.map((s) => (
            <li key={s} className="flex items-center gap-2"><Check aria-hidden className="size-4 text-leaf" /> {SECTOR_LABEL[s]}{f.mainSector === s && f.sectors.length > 1 && <span className="rounded-full bg-moss px-2 py-0.5 text-xs font-bold text-forest">Utama</span>}</li>
          ))}
        </ul>
      )}
      <FarmerBusinessPanel farmerId={f.id} />
    </div>
  );
}

function AssignmentsTab({ f, onChanged }: { f: Farmer; onChanged: () => void }) {
  const { result, reload } = useAsyncResult(() => farmerService.listAssignments(f.id), [f.id]);
  if (result === null) return <LoadingNote>Memuat riwayat pendamping…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Riwayat pendamping" />;
  const rows = result.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Satu petani hanya memiliki satu pendamping aktif. Riwayat penugasan tidak pernah dihapus; setiap perubahan mencatat pelaksana, waktu, dan alasan.</p>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-mist p-6 text-center text-sm text-muted">Belum ada riwayat penugasan.</p>
      ) : (
        <ol className="space-y-3">
          {rows.map((a) => (
            <li key={a.id} className="rounded-lg border border-mist p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{a.companion.name}</p>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", a.status === "aktif" ? "bg-moss text-forest" : "bg-mist text-ink")}>{a.status === "aktif" ? "Aktif" : "Berakhir"}</span>
              </div>
              <p className="mt-1 text-muted">Mulai {formatShortDate(a.startedAt)}{a.endedAt ? ` · berakhir ${formatShortDate(a.endedAt)}` : ""}</p>
              <p className="mt-1">Ditetapkan oleh {a.assignedBy}. Alasan: {a.reason}</p>
              {a.endedReason && <p className="text-muted">Alasan berakhir: {a.endedReason}</p>}
            </li>
          ))}
        </ol>
      )}
      <AssignCompanionForm f={f} onChanged={() => { reload(); onChanged(); }} />
      <p role="note" className="rounded-lg bg-paper p-3 text-xs text-muted">Penugasan pendamping ditetapkan oleh Super Admin atau Admin Provinsi, dengan pemeriksaan wilayah dan kapasitas di server.</p>
    </div>
  );
}

function ConsentTab({ f, onChanged }: { f: Farmer; onChanged: () => void }) {
  const c = f.consent;
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    const msg = validateEvidenceFile(file);
    if (msg) return setError(msg);
    setBusy(true); setError(null);
    const r = await farmerService.uploadConsentEvidence(f.id, file);
    setBusy(false);
    if (r.kind === "ok") {
      toast.push("Bukti persetujuan diunggah."); onChanged();
    } else setError(r.kind === "error" || r.kind === "invalid" || r.kind === "rejected" ? r.message : "Akun Anda tidak dapat mengunggah bukti ini.");
  }

  if (!c) return <p className="rounded-lg border border-dashed border-mist p-6 text-center text-sm text-muted">Belum ada persetujuan tercatat untuk petani ini.</p>;
  return (
    <div className="space-y-5">
      <Dl>
        <Row k="Status persetujuan"><span className={c.status && c.status !== "granted" ? "font-semibold text-[#a1301f]" : "font-semibold text-forest"}>{CONSENT_STATUS_LABEL[c.status ?? (c.given ? "granted" : "refused")]}</span></Row>
        <Row k="Diberi tahu">{c.informed ? "Ya" : "Belum"}</Row>
        <Row k="Menyetujui">{c.given ? "Ya" : "Belum"}</Row>
        <Row k="Tanggal">{formatShortDate(c.consentDate)}</Row>
        <Row k="Cara">{METHOD_LABEL[c.method]}{c.methodNote ? `: ${c.methodNote}` : ""}</Row>
        <Row k="Versi teks">{c.textVersion} (draf, belum ditinjau hukum)</Row>
        <Row k="Dicatat oleh">{c.recordedBy}, {formatShortDate(c.recordedAt)}</Row>
        <Row k="Bukti">{c.evidence ? `${c.evidence.fileName} (diunggah ${formatShortDate(c.evidence.uploadedAt)})` : <span className="text-muted">Belum ada bukti terlampir</span>}</Row>
      </Dl>
      <p className="text-xs text-muted">Berkas bukti disimpan privat di server dan tidak memiliki tautan unduhan publik.</p>
      <ConsentChangeForm f={f} onChanged={onChanged} />
      {!c.evidence && (
        <div>
          <label htmlFor="evidence-add" className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">
            {busy ? "Mengunggah…" : "Unggah bukti persetujuan"}
          </label>
          <input id="evidence-add" type="file" className="sr-only" accept={consentEvidence.accept.join(",")} disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void onFile(file); e.target.value = ""; }} />
          {error && <p role="alert" className="mt-2 text-sm font-medium text-[#a1301f]">{error}</p>}
        </div>
      )}
    </div>
  );
}

function AuditTab({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => farmerService.listAudit(id), [id]);
  if (result === null) return <LoadingNote>Memuat riwayat audit…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Riwayat audit" />;
  if (result.data.length === 0) return <p className="rounded-lg border border-dashed border-mist p-6 text-center text-sm text-muted">Belum ada catatan audit.</p>;
  return (
    <ol className="space-y-3">
      {result.data.map((a) => (
        <li key={a.id} className="rounded-lg border border-mist p-4 text-sm">
          <p className="font-semibold">{AUDIT_LABEL[a.action]} <span className="font-normal text-muted">· {a.actor} · {formatShortDate(a.at)}</span></p>
          {a.reason && <p className="mt-1">Alasan: {a.reason}</p>}
          {a.changes.length > 0 && (
            <ul className="mt-2 space-y-1">
              {a.changes.map((c, i) => <li key={i} className="text-muted"><span className="text-ink">{c.field}</span>: {c.previous ?? "—"} → {c.next ?? "—"}</li>)}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
const AUDIT_LABEL = { dibuat: "Data dibuat", diubah: "Data diubah", penugasan: "Perubahan pendamping", verifikasi: "Verifikasi", "tampil-nik": "NIK ditampilkan" } as const;
