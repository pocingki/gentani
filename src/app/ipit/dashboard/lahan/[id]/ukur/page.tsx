import type { Metadata } from "next";
import { SurveyView } from "@/components/dashboard/land/SurveyView";

export const metadata: Metadata = { title: "Ukur Lahan GPS — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SurveyView id={id} />;
}
