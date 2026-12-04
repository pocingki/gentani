import type { Metadata } from "next";
import { LedgerView } from "@/components/dashboard/review/LedgerView";

export const metadata: Metadata = { title: "Ledger Reward — Dashboard IPIT" };

export default function Page() {
  return <LedgerView />;
}
