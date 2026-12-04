import type { Metadata } from "next";
import { MfaSettings } from "@/components/dashboard/governance/MfaSettings";

export const metadata: Metadata = { title: "Keamanan Akun (MFA) — Dashboard IPIT" };

export default function Page() {
  return <MfaSettings />;
}
