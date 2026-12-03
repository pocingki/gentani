import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { RegisterWizard } from "@/components/ipit/register/RegisterWizard";

export const metadata: Metadata = {
  title: "Daftar sebagai Pemuda — IPIT | GENTANI",
  description: "Daftarkan diri Anda sebagai pemuda pendamping petani melalui IPIT GENTANI.",
  alternates: { canonical: "/ipit/register" },
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ perbaikan?: string }>;
}) {
  const { perbaikan } = await searchParams;
  return (
    <section aria-labelledby="register-title" className="bg-paper py-12 sm:py-16">
      <Container className="max-w-3xl">
        <header className="mb-9">
          <h1
            id="register-title"
            className="text-[clamp(2rem,4vw,3rem)] font-extrabold leading-[1.08] text-forest"
          >
            Daftar sebagai Pemuda
          </h1>
          <p className="mt-3 max-w-xl text-[1.02rem] text-muted">
            Lengkapi data Anda dalam lima langkah singkat. Isian Anda belum tersimpan sampai pendaftaran
            dikirim.
          </p>
        </header>
        <RegisterWizard revision={perbaikan === "1"} />
      </Container>
    </section>
  );
}
