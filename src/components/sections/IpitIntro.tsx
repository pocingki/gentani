import { ipit } from "@/content/landing";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { IpitMockup } from "./IpitMockup";

export function IpitIntro() {
  return (
    <section
      id="ipit"
      aria-labelledby="ipit-title"
      className="on-dark relative overflow-hidden bg-forest py-24 text-white sm:py-32"
    >
      <div aria-hidden className="pattern-rows absolute inset-0" />
      <Container className="relative">
        <div className="grid items-center gap-14 lg:grid-cols-12 lg:gap-12">
          <Reveal className="lg:col-span-5">
            <h2
              id="ipit-title"
              className="text-[clamp(2rem,3.9vw,3.2rem)] font-extrabold leading-[1.07]"
            >
              {ipit.headline}
            </h2>
            <p className="mt-6 max-w-lg text-[1.05rem] leading-relaxed text-white/85">
              {ipit.description}
            </p>

            <ul className="mt-8 flex flex-wrap gap-2.5">
              {ipit.features.map(({ label, icon: Icon }) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/5 px-4 py-2 text-sm font-medium"
                >
                  <Icon aria-hidden className="size-4 text-sprout" />
                  {label}
                </li>
              ))}
            </ul>

            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Button href={links.ipit} variant="light">
                Kenali IPIT
              </Button>
              <Button href={links.ipitDaftar} variant="outline-light" arrow={false}>
                Daftar sebagai Pemuda
              </Button>
            </div>
          </Reveal>

          <Reveal delay={100} className="lg:col-span-7">
            <IpitMockup />
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
