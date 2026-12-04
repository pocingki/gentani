import type { Metadata } from "next";
import { BusinessList } from "@/components/dashboard/business/BusinessList";

export const metadata: Metadata = { title: "Unit Usaha — Dashboard IPIT" };

export default function Page() {
  return <BusinessList />;
}
