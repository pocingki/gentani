import type { Metadata } from "next";
import { ActivityDetail } from "@/components/dashboard/activity/ActivityDetail";

export const metadata: Metadata = { title: "Detail Laporan Aktivitas — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ActivityDetail id={id} />;
}
