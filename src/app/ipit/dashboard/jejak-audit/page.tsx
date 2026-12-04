import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditView } from "@/components/dashboard/review/AuditView";

export const metadata: Metadata = { title: "Jejak Audit — Dashboard IPIT" };

export default function Page() {
  return <Suspense fallback={null}><AuditView /></Suspense>;
}
