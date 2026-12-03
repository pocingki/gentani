import type { Metadata } from "next";
import { OverviewView } from "@/components/dashboard/overview/OverviewView";

export const metadata: Metadata = { title: "Dashboard IPIT" };

export default function DashboardPage() {
  return <OverviewView />;
}
