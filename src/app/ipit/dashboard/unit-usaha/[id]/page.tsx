import type { Metadata } from "next";
import { BusinessDetail } from "@/components/dashboard/business/BusinessDetail";

export const metadata: Metadata = { title: "Detail Unit Usaha — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BusinessDetail id={id} />;
}
