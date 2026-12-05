import type { Metadata } from "next";
import { AiSettingsView } from "@/components/dashboard/review/AiSettingsView";

export const metadata: Metadata = { title: "Pengaturan AI — Dashboard IPIT" };

export default function Page() {
  return <AiSettingsView />;
}
