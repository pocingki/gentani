"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ClipboardList, Contact, MapPinned, ScanSearch, Sprout, TriangleAlert, UserPlus, Users } from "lucide-react";
import { dashboardService } from "@/services/ipit/dashboard";
import { formatNumber } from "@/features/ipit/dashboard/format";
import { useSession } from "../shell/SessionContext";
import { PageHeader } from "../shell/PageHeader";
import { EmptyState, Section } from "../overview/Section";
import { CompanionTable } from "./CompanionTable";
import { Breakdown, Generated, LABELS, LoadFailed, Loading, StatGrid, useServerData } from "./shared";

const B = "/ipit/dashboard";

/**
 * Dashboard Provinsi. Admin Provinsi: provinsi akunnya (server mengabaikan/menolak provinsi lain → 403).
 * Super Admin: membuka provinsi pilihan dari Dashboard Nasional (?province=).
 */
export function ProvinceDashboard() {
  const { user } = useSession();
  const requested = useSearchParams().get("province") ?? undefined;
  const isSa = user.ipitRole === "super_admin";
  // Admin Provinsi tidak mengirim parameter: wilayah ditentukan server dari sesi.
  const province = isSa ? requested : undefined;
  if (isSa && !province) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Provinsi" />
        <EmptyState title="Pilih provinsi">Buka provinsi dari tabel <Link href={`${B}/nasional`} className="font-semibold text-leaf hover:underline">Dashboard Nasional</Link>.</EmptyState>
      </div>
    );
  }
  return <ProvinceBody key={province ?? ""} province={province} isSa={isSa} />;
}

function ProvinceBody({ province, isSa }: { province?: string; isSa: boolean }) {
  const { result, retry } = useServerData(() => dashboardService.getProvince(province));
  if (result === null) return <Loading what="dasbor provinsi" />;
  if (result.kind !== "ok") return <LoadFailed result={result} onRetry={retry} what="Dasbor provinsi" />;
  const { province: name, stats: s, companions, generatedAt } = result.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Dashboard Provinsi ${name}`}
        description="Statistik, pemuda pendamping, verifikasi, dan rekap laporan untuk provinsi ini saja."
        actions={isSa ? <Link href={`${B}/nasional`} className="text-sm font-semibold text-leaf hover:underline">← Dashboard Nasional</Link> : undefined}
      />
      <Generated at={generatedAt} />
      <StatGrid label={`Ringkasan provinsi ${name}`} items={[
        { label: "Petani", value: s.farmers, note: `${formatNumber(s.farmersWithoutCompanion)} tanpa pendamping aktif`, icon: Users, href: `${B}/petani` },
        { label: "Pemuda Pendamping aktif", value: s.companions.active, note: `${formatNumber(s.companions.inactive)} nonaktif`, icon: Contact, href: `${B}/pendamping` },
        { label: "Lahan", value: s.lands, note: `${formatNumber(s.landsWithoutPolygon)} belum berpolygon`, icon: MapPinned, href: `${B}/lahan` },
        { label: "Unit Usaha", value: s.businessUnits, icon: Sprout, href: `${B}/unit-usaha` },
        { label: "Laporan masuk", value: s.reports, icon: ClipboardList, href: `${B}/laporan` },
        { label: "Menunggu tinjauan", value: s.reportsAwaitingReview, icon: ScanSearch, href: `${B}/tinjauan`, tone: "warn" },
        { label: "Perlu koreksi", value: s.reportsNeedingCorrection, icon: TriangleAlert, href: `${B}/tinjauan`, tone: "warn" },
        { label: "Pendaftaran menunggu", value: s.registrationsPending, icon: UserPlus, href: `${B}/pendaftaran`, tone: "warn" },
      ]} />

      <Section id="prov-comp" title="Pemuda pendamping" action={<Link href={`${B}/pendamping`} className="text-sm font-semibold text-leaf hover:underline">Semua pendamping</Link>}>
        <CompanionTable rows={companions} />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-4">
        <Section id="prov-ver" title="Verifikasi petani"><Breakdown counts={s.farmersByVerification} labels={LABELS.farmer} /></Section>
        <Section id="prov-land" title="Status lahan"><Breakdown counts={s.landsByStatus} labels={LABELS.land} /></Section>
        <Section id="prov-rev" title="Status tinjauan laporan"><Breakdown counts={s.reportsByReview} labels={LABELS.review} /></Section>
        <Section id="prov-rew" title="Reward provinsi"><Breakdown counts={s.rewards} labels={LABELS.reward} empty="Belum ada catatan reward." /></Section>
      </div>
    </div>
  );
}
