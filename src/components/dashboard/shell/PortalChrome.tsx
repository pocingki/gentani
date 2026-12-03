"use client";

import { usePathname } from "next/navigation";
import { PortalHeader } from "@/components/portal/PortalHeader";
import { PortalFooter } from "@/components/portal/PortalFooter";
import { DASHBOARD_BASE } from "@/content/dashboard-nav";

/**
 * Pembungkus halaman portal publik IPIT (header + footer).
 * Rute dashboard memiliki shell sendiri, sehingga tidak dibungkus header/footer portal.
 */
export function PortalChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const isDashboard = pathname === DASHBOARD_BASE || pathname.startsWith(DASHBOARD_BASE + "/");
  if (isDashboard) return <>{children}</>;
  return (
    <>
      <PortalHeader />
      <main id="konten">{children}</main>
      <PortalFooter />
    </>
  );
}
