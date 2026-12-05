import type { Metadata } from "next";
import { RewardSettingsView } from "@/components/dashboard/review/RewardSettingsView";

export const metadata: Metadata = { title: "Pengaturan Reward — Dashboard IPIT" };

export default function Page() {
  return <RewardSettingsView />;
}
