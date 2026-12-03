import type { Metadata } from "next";
import { LandList } from "@/components/dashboard/land/LandList";

export const metadata: Metadata = { title: "Pemetaan Lahan — Dashboard IPIT" };

export default function Page() {
  return <LandList />;
}
