import type { Metadata } from "next";
import { ReviewQueue } from "@/components/dashboard/review/ReviewQueue";

export const metadata: Metadata = { title: "Antrean Tinjauan — Dashboard IPIT" };

export default function Page() {
  return <ReviewQueue />;
}
