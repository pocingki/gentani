"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, ClipboardList, ClipboardPlus, CloudOff, MapPinned, Sprout, TriangleAlert, UserPlus, Users } from "lucide-react";
import { dashboardService } from "@/services/ipit/dashboard";
import { formatNumber, formatShortDate } from "@/features/ipit/dashboard/format";
import { createLocalStore as createLandLocalStore } from "@/features/ipit/land/offline/draft-store";
import { getActivityLocal } from "../activity/localStore";
import { useSession } from "../shell/SessionContext";
import { PageHeader } from "../shell/PageHeader";
import { EmptyState, Section } from "../overview/Section";
import { Breakdown, Generated, LABELS, LoadFailed, Loading, StatGrid, useServerData } from "./shared";

const B = "/ipit/dashboard";

/** Draf yang hanya ada di perangkat ini (IndexedDB) dan belum diterima server. Dibaca lokal; tidak dikirim ke mana pun. */
function useOfflineDrafts() {
  const [state, setState] = useState<{ reports: number; surveys: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const reports = (await getActivityLocal().store.list()).filter((d) => d.sync.state !== "synced").length;
        const surveys = (await createLandLocalStore().store.listQueue()).length;
        if (!cancelled) setState({ reports, surveys });
      } catch { if (!cancelled) setState(null); }
    })();
    return () => { cancelled = true; };
  }, []);
  return state;
}

/** Beranda Lapangan — HANYA Pemuda Pendamping (server: dashboard:field; penugasan aktif miliknya). */
export function FieldDashboard() {
  const { user } = useSession();
  const { result, retry } = useServerData(() => dashboardService.getField());
  const offline = useOfflineDrafts();
  if (result === null) return <Loading what="beranda lapangan" />;
  if (result.kind !== "ok") return <LoadFailed result={result} onRetry={retry} what="Beranda lapangan" />;
  const f = result.data;
  const pendingSync = (offline?.reports ?? 0) + (offline?.surveys ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader title={`Halo, ${user.name}`} description="Pekerjaan lapangan Anda: petani dampingan, survei lahan & GPS, unit usaha, laporan aktivitas, dan koreksi." />
      <Generated at={f.generatedAt} />

      <section aria-label="Aksi cepat" className="flex flex-wrap gap-3">
        {[
          { href: `${B}/laporan/tambah`, label: "Buat Laporan", icon: ClipboardPlus },
          { href: `${B}/petani/tambah`, label: "Tambah Petani", icon: UserPlus },
          { href: `${B}/lahan`, label: "Survei Lahan", icon: MapPinned },
        ].map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-4 py-2 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">
            <Icon aria-hidden className="size-4" />{label}
          </Link>
        ))}
      </section>

      <StatGrid label="Ringkasan lapangan" items={[
        { label: "Petani dampingan", value: f.farmers, icon: Users, href: `${B}/petani` },
        { label: "Lahan", value: f.lands, note: `${formatNumber(f.landsWithoutPolygon)} belum diukur GPS`, icon: MapPinned, href: `${B}/lahan` },
        { label: "Unit usaha", value: f.businessUnits, note: `${formatNumber(f.commodities)} komoditas`, icon: Sprout, href: `${B}/unit-usaha` },
        { label: "Perlu koreksi", value: f.corrections.length, icon: TriangleAlert, href: `${B}/laporan`, tone: "warn" },
        { label: "Notifikasi belum dibaca", value: f.unreadNotifications, icon: Bell, href: `${B}/notifikasi` },
        { label: "Belum tersinkron (perangkat ini)", value: pendingSync, note: offline ? `${formatNumber(offline.reports)} laporan · ${formatNumber(offline.surveys)} survei` : "Penyimpanan lokal tidak tersedia", icon: CloudOff, href: `${B}/laporan`, tone: "warn" },
      ]} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="fd-corr" title="Laporan yang perlu dikoreksi">
          {f.corrections.length === 0 ? <EmptyState title="Tidak ada permintaan koreksi" /> : (
            <ul className="divide-y divide-mist">
              {f.corrections.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0"><Link href={`${B}/laporan/${encodeURIComponent(c.id)}`} className="font-semibold text-leaf hover:underline">{c.title}</Link><span className="block text-xs text-muted">{c.farmerName}</span></span>
                  <span className="shrink-0 text-xs text-muted">{formatShortDate(c.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section id="fd-survey" title="Lahan yang perlu disurvei / diukur GPS">
          {f.landsToSurvey.length === 0 ? <EmptyState title="Semua lahan sudah diukur" /> : (
            <ul className="divide-y divide-mist">
              {f.landsToSurvey.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0"><Link href={`${B}/lahan/${encodeURIComponent(l.id)}`} className="font-semibold text-leaf hover:underline">{l.name}</Link><span className="block text-xs text-muted">{l.farmerName}</span></span>
                  <span className="shrink-0 text-xs text-muted">{LABELS.land[l.status] ?? l.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section id="fd-farm" title="Status pendataan petani"><Breakdown counts={f.farmersByVerification} labels={LABELS.farmer} /></Section>
        <Section id="fd-rep" title="Status laporan saya" action={<ClipboardList aria-hidden className="size-4 text-leaf" />}><Breakdown counts={f.reportsByStatus} labels={LABELS.report} /></Section>
        <Section id="fd-rev" title="Status verifikasi laporan"><Breakdown counts={f.reportsByReview} labels={LABELS.review} /></Section>
      </div>
    </div>
  );
}
