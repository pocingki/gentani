import type { Metadata } from "next";
import { UsersAdmin } from "@/components/dashboard/admin/UsersAdmin";

export const metadata: Metadata = { title: "Pengguna — Dashboard IPIT" };

export default function Page() {
  return <UsersAdmin />;
}
