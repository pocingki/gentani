import type { Metadata } from "next";
import { GovernanceRegister } from "@/components/dashboard/governance/GovernanceRegister";

export const metadata: Metadata = { title: "Keputusan Pemilik Program — Dashboard IPIT" };

export default function Page() {
  return <GovernanceRegister />;
}
