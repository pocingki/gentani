import { finalCta } from "@/content/landing";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";

export function FinalCta() {
  return (
    <section
      id="bergabung"
      aria-labelledby="bergabung-title"
      className="on-dark relative overflow-hidden bg-leaf py-24 text-white sm:py-32"
    >
      <div aria-hidden className="pattern-rows absolute inset-0" />
      <div
        aria-hidden
        className="absolute -bottom-48 -left-32 size-[32rem] rounded-full bg-forest/60 blur-3xl"
      />
      <Container className="relative">
        <Reveal>
          <h2
            id="bergabung-title"
            className="max-w-4xl text-[clamp(2.1rem,5vw,4.2rem)] font-extrabold leading-[1.05]"
          >
            {finalCta.headline}
          </h2>
          <div className="mt-8 max-w-2xl space-y-4 text-[1.08rem] leading-relaxed text-white/90">
            {finalCta.description.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Button href={links.ipitDaftar} variant="light">
              Bergabung sebagai Pemuda
            </Button>
            <Button href={links.tentang} variant="outline-light" arrow={false}>
              Kenali GENTANI
            </Button>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
