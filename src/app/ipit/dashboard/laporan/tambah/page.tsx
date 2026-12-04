import type { Metadata } from "next";
import { ActivityWizard } from "@/components/dashboard/activity/ActivityWizard";

export const metadata: Metadata = { title: "Tambah Laporan Aktivitas — Dashboard IPIT" };

export default async function Page({ searchParams }: { searchParams: Promise<{ farmerId?: string; draft?: string }> }) {
  const { farmerId, draft } = await searchParams;
  return <ActivityWizard key={draft ?? farmerId ?? "baru"} farmerId={farmerId} draftId={draft} />;
}
