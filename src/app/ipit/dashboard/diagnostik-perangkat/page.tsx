import type { Metadata } from "next";
import { DeviceDiagnostics } from "@/components/dashboard/diagnostics/DeviceDiagnostics";

export const metadata: Metadata = { title: "Diagnostik Perangkat — Dashboard IPIT" };

export default function Page() {
  return <DeviceDiagnostics />;
}
