import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/dashboard/shell/ModulePlaceholder";
import { DASHBOARD_BASE } from "@/content/dashboard-nav";

export const metadata: Metadata = { title: "Insentif dan Penarikan — Dashboard IPIT" };

export default function Page() {
  return <ModulePlaceholder href={`${DASHBOARD_BASE}/insentif`} />;
}
