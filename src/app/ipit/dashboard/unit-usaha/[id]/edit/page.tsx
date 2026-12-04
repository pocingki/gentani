import type { Metadata } from "next";
import { BusinessEditForm } from "@/components/dashboard/business/BusinessEditForm";

export const metadata: Metadata = { title: "Ubah Unit Usaha — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BusinessEditForm id={id} />;
}
