import type { Metadata } from "next";
import { LandWizard } from "@/components/dashboard/land/LandWizard";

export const metadata: Metadata = { title: "Tambah Lahan — Dashboard IPIT" };

export default async function Page({ searchParams }: { searchParams: Promise<{ farmerId?: string }> }) {
  const { farmerId } = await searchParams;
  return <LandWizard farmerId={farmerId} />;
}
