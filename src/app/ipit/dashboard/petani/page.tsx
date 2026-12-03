import type { Metadata } from "next";
import { FarmerList } from "@/components/dashboard/farmers/FarmerList";

export const metadata: Metadata = { title: "Data Petani — Dashboard IPIT" };

export default function Page() {
  return <FarmerList />;
}
