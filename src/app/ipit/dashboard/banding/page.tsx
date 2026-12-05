import type { Metadata } from "next";
import { AppealsView } from "@/components/dashboard/review/AppealsView";

export const metadata: Metadata = { title: "Banding — Dashboard IPIT" };

export default function Page() {
  return <AppealsView />;
}
