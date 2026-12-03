import type { Metadata } from "next";
import { LandDetail } from "@/components/dashboard/land/LandDetail";

export const metadata: Metadata = { title: "Detail Lahan — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LandDetail id={id} />;
}
