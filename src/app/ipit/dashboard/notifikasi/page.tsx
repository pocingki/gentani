import type { Metadata } from "next";
import { NotificationsView } from "@/components/dashboard/account/NotificationsView";

export const metadata: Metadata = { title: "Notifikasi — Dashboard IPIT" };

export default function Page() {
  return <NotificationsView />;
}
