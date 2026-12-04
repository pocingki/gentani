import type { Metadata } from "next";
import { PilotWorkflow } from "@/components/dashboard/pilot/PilotWorkflow";

export const metadata: Metadata = { title: "Pilot Terkendali — Dashboard IPIT" };

export default function Page() {
  return <PilotWorkflow />;
}
