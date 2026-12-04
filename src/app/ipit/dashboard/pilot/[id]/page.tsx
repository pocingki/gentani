import type { Metadata } from "next";
import { PilotTestDetail } from "@/components/dashboard/pilot/PilotTestDetail";

export const metadata: Metadata = { title: "Uji Pilot — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PilotTestDetail id={decodeURIComponent(id)} />;
}
