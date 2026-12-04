import type { Metadata } from "next";
import { RegistrationDetail } from "@/components/dashboard/admin/RegistrationDetail";

export const metadata: Metadata = { title: "Detail Pendaftaran — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RegistrationDetail id={decodeURIComponent(id)} />;
}
