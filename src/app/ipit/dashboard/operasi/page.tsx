import type { Metadata } from "next";
import { OpsDashboard } from "@/components/dashboard/review/OpsDashboard";

export const metadata: Metadata = { title: "Dasbor Operasi — Dashboard IPIT" };

export default function Page() {
  return <OpsDashboard />;
}
