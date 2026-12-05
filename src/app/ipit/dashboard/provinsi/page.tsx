import type { Metadata } from "next";
import { Suspense } from "react";
import { ProvinceDashboard } from "@/components/dashboard/home/ProvinceDashboard";

export const metadata: Metadata = { title: "Dashboard Provinsi — Dashboard IPIT" };

export default function Page() {
  return <Suspense fallback={null}><ProvinceDashboard /></Suspense>;
}
