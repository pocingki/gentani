"use client";

import Link from "next/link";
import { useState } from "react";
import { ClipboardCheck, ClipboardList, Contact, History, KeyRound, MapPinned, ScanSearch, Sprout, TriangleAlert, UserPlus, Users, UsersRound } from "lucide-react";
import { dashboardService } from "@/services/ipit/dashboard";
import { formatNumber } from "@/features/ipit/dashboard/format";
import { PageHeader } from "../shell/PageHeader";
import { EmptyState, Section } from "../overview/Section";
import { NationalLandMap } from "./NationalLandMap";
import { Breakdown, Generated, LABELS, LoadFailed, Loading, StatGrid, useServerData } from "./shared";

const B = "/ipit/dashboard";

/** Dashboard Nasional — HANYA Super Admin (server: dashboard:national). Seluruh provinsi, akun, verifikasi, reward, kesiapan. */
export function NationalDashboard() {
  const { result, retry } = useServerData(() => dashboardService.getNational());
  const [focus, setFocus] = useState<string | null>(null);
  if (result === null) return <Loading what="dasbor nasional" />;
  if (result.kind !== "ok") return <LoadFailed result={result} onRetry={retry} what="Dasbor nasional" />;
  const { totals: t, byProvince, accounts, provincesWithoutAdmin, generatedAt } = result.data;
  const accountLabels = Object.fromEntries(Object.keys(accounts).map((k) => {
    const [role, flag] = k.split(":");
    return [k, `${LABELS.account[role!] ?? role}${flag ? " (nonaktif)" : ""}`];
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard Nasional" description="Pemantauan seluruh provinsi: petani, lahan, pemuda pendamping, laporan, verifikasi, reward, dan akun." />
      <Generated at={generatedAt} />
      <StatGrid label="Ringkasan nasional" items={[
        { label: "Petani", value: t.farmers, note: `${formatNumber(t.farmersWithoutCompanion)} tanpa pendamping aktif`, icon: Users, href: `${B}/petani` },
        { label: "Pemuda Pendamping aktif", value: t.companions.active, note: `${formatNumber(t.companions.inactive)} nonaktif`, icon: Contact, href: `${B}/pendamping` },
        { label: "Lahan", value: t.lands, note: `${formatNumber(t.landsWithoutPolygon)} belum berpolygon`, icon: MapPinned, href: `${B}/lahan` },
        { label: "Unit Usaha", value: t.businessUnits, icon: Sprout, href: `${B}/unit-usaha` },
        { label: "Laporan masuk", value: t.reports, icon: ClipboardList, href: `${B}/laporan` },
        { label: "Menunggu tinjauan", value: t.reportsAwaitingReview, icon: ScanSearch, href: `${B}/tinjauan`, tone: "warn" },
        { label: "Perlu koreksi", value: t.reportsNeedingCorrection, icon: TriangleAlert, href: `${B}/tinjauan`, tone: "warn" },
        { label: "Pendaftaran menunggu", value: t.registrationsPending, icon: UserPlus, href: `${B}/pendaftaran`, tone: "warn" },
      ]} />

      <NationalLandMap focus={focus} onClearFocus={() => setFocus(null)} />

      <Section id="nat-prov" title="Rincian per provinsi">
        <p className="mb-2 text-sm text-muted">Klik nama provinsi untuk menampilkan poligon lahan terverifikasinya di peta.</p>
        {byProvince.length === 0 ? <EmptyState title="Belum ada data provinsi">Provinsi muncul setelah ada petani, akun, atau pendaftaran di provinsi tersebut.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-3">Provinsi</th>
                  <th scope="col" className="py-2 pr-3 text-right">Admin</th>
                  <th scope="col" className="py-2 pr-3 text-right">Pendamping</th>
                  <th scope="col" className="py-2 pr-3 text-right">Petani</th>
                  <th scope="col" className="py-2 pr-3 text-right">Lahan</th>
                  <th scope="col" className="py-2 pr-3 text-right">Laporan</th>
                  <th scope="col" className="py-2 pr-3 text-right">Menunggu tinjauan</th>
                  <th scope="col" className="py-2 pr-3 text-right">Perlu koreksi</th>
                  <th scope="col" className="py-2 text-right">Pendaftaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-mist">
                {byProvince.map((p) => (
                  <tr key={p.province} className={focus === p.province ? "bg-[#fff4e5]" : undefined}>
                    <td className="py-2 pr-3">
                      <button type="button" aria-pressed={focus === p.province} data-testid="province-focus"
                        onClick={() => { setFocus(p.province); document.getElementById("nat-map")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                        className="text-left font-semibold text-leaf hover:underline">{p.province}<span className="sr-only"> — tampilkan di peta</span></button>
                      <Link href={`${B}/provinsi?province=${encodeURIComponent(p.province)}`} className="ml-2 text-xs text-muted hover:text-leaf hover:underline">Dasbor<span className="sr-only"> provinsi {p.province}</span></Link>
                    </td>
                    <td className={`py-2 pr-3 text-right ${p.provincialAdmins === 0 ? "font-semibold text-[#a3471c]" : ""}`}>{formatNumber(p.provincialAdmins)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.companionsActive)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.farmers)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.lands)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.reports)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.awaitingReview)}</td>
                    <td className="py-2 pr-3 text-right">{formatNumber(p.needsCorrection)}</td>
                    <td className="py-2 text-right">{formatNumber(p.registrationsPending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {provincesWithoutAdmin.length > 0 && <p className="mt-3 text-sm text-[#a3471c]">Provinsi tanpa Admin Provinsi aktif: {provincesWithoutAdmin.join(", ")}.</p>}
      </Section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section id="nat-ver" title="Verifikasi petani"><Breakdown counts={t.farmersByVerification} labels={LABELS.farmer} /></Section>
        <Section id="nat-rev" title="Status tinjauan laporan"><Breakdown counts={t.reportsByReview} labels={LABELS.review} /></Section>
        <Section id="nat-rew" title="Monitoring reward" action={<Link href={`${B}/ledger-reward`} className="text-sm font-semibold text-leaf hover:underline">Ledger</Link>}>
          <Breakdown counts={t.rewards} labels={LABELS.reward} empty="Belum ada catatan reward." />
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section id="nat-land" title="Status lahan"><Breakdown counts={t.landsByStatus} labels={LABELS.land} /></Section>
        <Section id="nat-acc" title="Akun per peran" action={<Link href={`${B}/pengguna`} className="text-sm font-semibold text-leaf hover:underline">Kelola</Link>}>
          <Breakdown counts={accounts} labels={accountLabels} />
        </Section>
        <Section id="nat-ops" title="Keamanan & kesiapan">
          <ul className="space-y-2 text-sm">
            {[
              { href: `${B}/pengguna`, label: "Manajemen akun Admin Provinsi & Pendamping", icon: UsersRound },
              { href: `${B}/jejak-audit`, label: "Jejak audit", icon: History },
              { href: `${B}/keamanan`, label: "MFA akun Anda", icon: KeyRound },
              { href: `${B}/pilot`, label: "Pilot Terkendali, staging, evidence & sign-off", icon: ClipboardCheck },
            ].map(({ href, label, icon: Icon }) => (
              <li key={href}><Link href={href} className="flex items-center gap-2 font-semibold text-leaf hover:underline"><Icon aria-hidden className="size-4" />{label}</Link></li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Backup, restore, dan emergency stop dijalankan operator lewat CLI server (deploy/scripts), bukan dari antarmuka web.</p>
        </Section>
      </div>
    </div>
  );
}
