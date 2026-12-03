import { ipitAbout } from "@/content/ipit";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function IpitAbout() {
  return (
    <section aria-labelledby="ipit-about-title" className="bg-paper py-20 sm:py-28">
      <Container>
        <Reveal>
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
            <h2
              id="ipit-about-title"
              className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold leading-[1.1] text-forest lg:col-span-7"
            >
              {ipitAbout.headline}
            </h2>
            <div className="lg:col-span-5">
              <p className="text-[1.08rem] leading-relaxed text-ink">{ipitAbout.description}</p>
              <p className="mt-6 border-l-4 border-sprout pl-5 text-[0.98rem] leading-relaxed text-muted">
                {ipitAbout.note}
              </p>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
