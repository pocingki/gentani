import { Suspense } from "react";
import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { MemberVerifyView } from "@/components/ipit/membership/MemberVerifyView";

export const metadata: Metadata = {
  title: "Verifikasi Anggota — GENTANI",
  description: "Periksa keabsahan Kartu Tanda Anggota GENTANI dari kode QR.",
  robots: { index: false, follow: false },
};

export default function MemberVerifyPage() {
  return (
    <section aria-labelledby="verif-title" className="bg-paper py-12 sm:py-16">
      <Container className="max-w-2xl">
        <h1 id="verif-title" className="mb-8 text-[clamp(2rem,4vw,3rem)] font-extrabold leading-[1.08] text-forest">Verifikasi Anggota</h1>
        <Suspense fallback={<p className="text-muted">Memeriksa kartu…</p>}>
          <MemberVerifyView />
        </Suspense>
      </Container>
    </section>
  );
}
