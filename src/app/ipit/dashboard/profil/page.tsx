import type { Metadata } from "next";
import { ProfileView } from "@/components/dashboard/account/ProfileView";

export const metadata: Metadata = { title: "Profil dan Pengaturan — Dashboard IPIT" };

export default function Page() {
  return <ProfileView />;
}
