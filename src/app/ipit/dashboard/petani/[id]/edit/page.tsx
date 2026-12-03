import type { Metadata } from "next";
import { FarmerEditForm } from "@/components/dashboard/farmers/FarmerEditForm";

export const metadata: Metadata = { title: "Ubah Data Petani — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FarmerEditForm id={id} />;
}
