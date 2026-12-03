import type { Metadata } from "next";
import { LandMap } from "@/components/dashboard/land/LandMap";

export const metadata: Metadata = { title: "Peta Lahan — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LandMap id={id} />;
}
