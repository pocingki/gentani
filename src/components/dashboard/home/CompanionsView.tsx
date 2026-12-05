"use client";

import { dashboardService } from "@/services/ipit/dashboard";
import { useSession } from "../shell/SessionContext";
import { PageHeader } from "../shell/PageHeader";
import { Section } from "../overview/Section";
import { CompanionTable } from "./CompanionTable";
import { LoadFailed, Loading, useServerData } from "./shared";

/** Daftar pemuda pendamping (baca). Super Admin: seluruh provinsi; Admin Provinsi: provinsinya (ditentukan server dari sesi). */
export function CompanionsView() {
  const { user } = useSession();
  const isSa = user.ipitRole === "super_admin";
  const { result, retry } = useServerData(() => dashboardService.listCompanions());
  return (
    <div className="space-y-6">
      <PageHeader
        title="Pemuda Pendamping"
        description={isSa ? "Seluruh pemuda pendamping di semua provinsi. Pengelolaan akun di menu Manajemen Akun." : `Pemuda pendamping di provinsi ${user.province ?? "Anda"}. Penugasan petani diatur dari halaman detail petani.`}
      />
      {result === null ? <Loading what="daftar pendamping" /> : result.kind !== "ok" ? <LoadFailed result={result} onRetry={retry} what="Daftar pendamping" /> : (
        <Section id="comp-list" title={`${result.data.length} pendamping`}>
          <CompanionTable rows={result.data} showProvince={isSa} />
        </Section>
      )}
    </div>
  );
}
