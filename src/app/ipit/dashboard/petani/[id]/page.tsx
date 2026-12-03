import type { Metadata } from "next";
import { FarmerDetail } from "@/components/dashboard/farmers/FarmerDetail";

export const metadata: Metadata = { title: "Detail Petani — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FarmerDetail id={id} />;
}
