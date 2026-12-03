import { youthRole } from "@/content/ipit";
import { images } from "@/content/images";
import { Container } from "@/components/ui/Container";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Reveal } from "@/components/ui/Reveal";

export function YouthRole() {
  return (
    <section aria-labelledby="peran-title" className="bg-white py-20 sm:py-28">
      <Container>
        <div className="grid items-start gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <h2
                id="peran-title"
                className="text-[clamp(1.9rem,3.4vw,2.8rem)] font-extrabold leading-[1.1] text-forest"
              >
                {youthRole.headline}
              </h2>
              <p className="mt-4 text-[1.02rem] text-muted">{youthRole.intro}</p>
              <PhotoSlot
                slot={images.ipitSide}
                tone="light"
                className="mt-8 hidden aspect-[4/3] w-full rounded-2xl rounded-br-[4rem] lg:block"
              />
            </div>
          </Reveal>

          <ul className="lg:col-span-7">
            {youthRole.items.map((item) => (
              <li
                key={item}
                className="flex items-baseline gap-5 border-t border-mist py-5 last:border-b"
              >
                <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-sprout" />
                <span className="font-display text-[clamp(1.1rem,1.8vw,1.35rem)] font-semibold leading-snug text-ink">
                  {item}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
