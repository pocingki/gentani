import type { Metadata } from "next";
import { CompanionsView } from "@/components/dashboard/home/CompanionsView";

export const metadata: Metadata = { title: "Pemuda Pendamping — Dashboard IPIT" };

export default function Page() {
  return <CompanionsView />;
}
