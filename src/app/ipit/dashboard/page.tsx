import type { Metadata } from "next";
import { RoleHomeRedirect } from "@/components/dashboard/home/RoleHomeRedirect";

export const metadata: Metadata = { title: "Dashboard IPIT" };

/** Tidak ada dashboard generik: setiap peran diarahkan ke dashboard-nya sendiri. */
export default function DashboardPage() {
  return <RoleHomeRedirect />;
}
