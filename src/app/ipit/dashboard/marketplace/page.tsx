import type { Metadata } from "next";
import { MarketplaceView } from "@/components/dashboard/account/MarketplaceView";

export const metadata: Metadata = { title: "Marketplace TaniPasar — Dashboard IPIT" };

export default function Page() {
  return <MarketplaceView />;
}
