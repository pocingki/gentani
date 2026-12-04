import type { Metadata } from "next";
import { DecisionDetailView } from "@/components/dashboard/governance/DecisionDetail";

export const metadata: Metadata = { title: "Detail Keputusan Pemilik — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DecisionDetailView id={decodeURIComponent(id)} />;
}
