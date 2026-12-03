import { ipitCta } from "@/content/ipit";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";

export function IpitFinalCta() {
  return (
    <section
      aria-labelledby="ipit-cta-title"
      className="on-dark relative overflow-hidden bg-leaf py-20 text-white sm:py-28"
    >
      <div aria-hidden className="pattern-rows absolute inset-0" />
      <Container className="relative">
        <h2
          id="ipit-cta-title"
          className="max-w-3xl text-[clamp(2rem,4.2vw,3.5rem)] font-extrabold leading-[1.07]"
        >
          {ipitCta.headline}
        </h2>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <Button href={links.ipitDaftar} variant="light">
            Daftar sebagai Pemuda
          </Button>
          <Button href={links.ipitLogin} variant="outline-light" arrow={false}>
            Login Pemuda
          </Button>
        </div>
      </Container>
    </section>
  );
}
