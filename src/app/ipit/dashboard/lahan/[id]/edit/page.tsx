import type { Metadata } from "next";
import { LandEditForm } from "@/components/dashboard/land/LandEditForm";

export const metadata: Metadata = { title: "Ubah Lahan — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LandEditForm id={id} />;
}
