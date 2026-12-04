import type { Metadata } from "next";
import { ActivityEditForm } from "@/components/dashboard/activity/ActivityEditForm";

export const metadata: Metadata = { title: "Ubah atau Koreksi Laporan — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ActivityEditForm id={id} />;
}
