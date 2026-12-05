import type { Metadata } from "next";
import { FieldDashboard } from "@/components/dashboard/home/FieldDashboard";

export const metadata: Metadata = { title: "Beranda Lapangan — Dashboard IPIT" };

export default function Page() {
  return <FieldDashboard />;
}
