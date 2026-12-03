import type { Metadata } from "next";
import { FarmerWizard } from "@/components/dashboard/farmers/FarmerWizard";

export const metadata: Metadata = { title: "Tambah Petani — Dashboard IPIT" };

export default function Page() {
  return <FarmerWizard />;
}
