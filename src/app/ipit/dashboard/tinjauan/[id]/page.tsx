import type { Metadata } from "next";
import { ReviewDetailView } from "@/components/dashboard/review/ReviewDetail";

export const metadata: Metadata = { title: "Detail Tinjauan — Dashboard IPIT" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReviewDetailView id={id} />;
}
