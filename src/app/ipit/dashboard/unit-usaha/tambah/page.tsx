import type { Metadata } from "next";
import { BusinessWizard } from "@/components/dashboard/business/BusinessWizard";

export const metadata: Metadata = { title: "Tambah Unit Usaha — Dashboard IPIT" };

export default async function Page({ searchParams }: { searchParams: Promise<{ farmerId?: string }> }) {
  const { farmerId } = await searchParams;
  return <BusinessWizard farmerId={farmerId} />;
}
