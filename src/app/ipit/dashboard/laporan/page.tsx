import type { Metadata } from "next";
import { ActivityList } from "@/components/dashboard/activity/ActivityList";

export const metadata: Metadata = { title: "Laporan Aktivitas — Dashboard IPIT" };

export default function Page() {
  return <ActivityList />;
}
