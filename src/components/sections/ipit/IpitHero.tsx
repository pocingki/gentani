import { ipitHero } from "@/content/ipit";
import { images } from "@/content/images";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { PhotoSlot } from "@/components/ui/PhotoSlot";

export function IpitHero() {
  return (
    <section
      aria-labelledby="ipit-hero-title"
      className="on-dark relative isolate overflow-hidden bg-forest text-white"
    >
      <div aria-hidden className="pattern-rows absolute inset-0 -z-10" />
      <div aria-hidden className="absolute -left-40 -top-48 -z-10 size-[30rem] rounded-full bg-leaf/50 blur-3xl" />
      <Container className="py-16 sm:py-20 lg:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="hero-rise lg:col-span-7">
            <h1
              id="ipit-hero-title"
              className="text-[clamp(2.2rem,4.4vw,4rem)] font-extrabold leading-[1.05]"
            >
              {ipitHero.headline}
            </h1>
            <p className="mt-7 max-w-xl text-[1.08rem] leading-relaxed text-white/85">
              {ipitHero.description}
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button href={links.ipitDaftar} variant="light">
                Daftar sebagai Pemuda
              </Button>
              <Button href={links.ipitLogin} variant="outline-light" arrow={false}>
                Login Pemuda
              </Button>
            </div>
          </div>
          <div className="hero-rise lg:col-span-5" style={{ ["--rise-delay" as string]: "180ms" }}>
            <PhotoSlot
              slot={images.ipitHero}
              priority
              className="aspect-[5/4] w-full rounded-3xl rounded-tl-[4.5rem]"
            />
          </div>
        </div>
      </Container>
    </section>
  );
}
