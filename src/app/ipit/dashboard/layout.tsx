import type { Metadata } from "next";
import { DashboardRoot } from "@/components/dashboard/shell/DashboardRoot";

export const metadata: Metadata = {
  title: "Dashboard IPIT",
  robots: { index: false, follow: false },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <DashboardRoot>{children}</DashboardRoot>;
}
