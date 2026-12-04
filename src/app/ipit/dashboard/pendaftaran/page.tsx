import type { Metadata } from "next";
import { RegistrationsAdmin } from "@/components/dashboard/admin/RegistrationsAdmin";

export const metadata: Metadata = { title: "Pendaftaran Pemuda — Dashboard IPIT" };

export default function Page() {
  return <RegistrationsAdmin />;
}
