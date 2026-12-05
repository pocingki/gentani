import type { Metadata } from "next";
import { NationalDashboard } from "@/components/dashboard/home/NationalDashboard";

export const metadata: Metadata = { title: "Dashboard Nasional — Dashboard IPIT" };

export default function Page() {
  return <NationalDashboard />;
}
