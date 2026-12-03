import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { ApplicationStatusView } from "@/components/ipit/status/ApplicationStatusView";

export const metadata: Metadata = {
  title: "Status Pendaftaran — IPIT | GENTANI",
  description: "Pantau perkembangan pendaftaran Anda sebagai pemuda pendamping IPIT.",
  robots: { index: false, follow: true },
};

export default function ApplicationStatusPage() {
  return (
    <section aria-labelledby="status-title" className="bg-paper py-12 sm:py-16">
      <Container className="max-w-5xl">
        <h1 id="status-title" className="mb-8 text-[clamp(2rem,4vw,3rem)] font-extrabold leading-[1.08] text-forest">
          Status Pendaftaran
        </h1>
        <ApplicationStatusView />
      </Container>
    </section>
  );
}
