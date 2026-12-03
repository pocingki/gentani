import { PortalChrome } from "@/components/dashboard/shell/PortalChrome";

export default function IpitLayout({ children }: { children: React.ReactNode }) {
  return <PortalChrome>{children}</PortalChrome>;
}
