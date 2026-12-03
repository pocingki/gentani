import { hero } from "@/content/landing";
import { images } from "@/content/images";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { PhotoSlot } from "@/components/ui/PhotoSlot";

export function Hero() {
  return (
    <section
      id="beranda"
      aria-labelledby="hero-title"
      className="on-dark relative isolate overflow-hidden bg-forest text-white"
    >
      <div aria-hidden className="pattern-rows absolute inset-0 -z-10" />
      <div
        aria-hidden
        className="absolute -right-40 -top-40 -z-10 size-[34rem] rounded-full bg-leaf/50 blur-3xl"
      />

      <Container className="pb-20 pt-32 sm:pt-36 lg:pb-28 lg:pt-40">
        <div className="grid items-start gap-14 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-7 lg:pr-6">
            <h1
              id="hero-title"
              className="hero-rise text-[clamp(2.3rem,4.5vw,4.2rem)] font-extrabold leading-[1.04]"
            >
              {hero.headline}
            </h1>

            <div
              className="hero-rise mt-8 max-w-xl space-y-4 text-[1.05rem] leading-relaxed text-white/85"
              style={{ ["--rise-delay" as string]: "150ms" }}
            >
              {hero.description.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>

            <div
              className="hero-rise mt-10 flex flex-col gap-3 sm:flex-row"
              style={{ ["--rise-delay" as string]: "280ms" }}
            >
              <Button href={links.bergabung} variant="light">
                Bergabung Bersama GENTANI
              </Button>
              <Button href={links.program} variant="outline-light" arrow={false}>
                Pelajari Program Kami
              </Button>
            </div>
          </div>

          <div
            className="hero-rise relative lg:col-span-5 lg:mt-2"
            style={{ ["--rise-delay" as string]: "220ms" }}
          >
            <PhotoSlot
              slot={images.hero}
              priority
              captionTop
              className="aspect-[4/5] w-full rounded-tl-[5rem] rounded-br-[2rem] rounded-tr-lg rounded-bl-lg sm:rounded-tl-[7rem]"
            />
            <PhotoSlot
              slot={images.heroInset}
              priority
              className="absolute -bottom-8 -left-3 aspect-square w-[38%] rounded-2xl border-[6px] border-forest sm:-left-8"
            />
          </div>
        </div>

        <ul
          aria-label="Bidang yang digerakkan GENTANI"
          className="mt-20 grid grid-cols-2 border-t border-white/20 sm:grid-cols-4 lg:mt-24"
        >
          {hero.sectors.map((s) => (
            <li
              key={s}
              className="border-b border-white/10 py-4 pr-4 font-display text-base font-semibold text-white/90 sm:border-b-0 sm:border-r sm:border-white/15 sm:py-5 sm:pl-5 sm:first:pl-0 sm:last:border-r-0"
            >
              {s}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
