import { about } from "@/content/landing";
import { images } from "@/content/images";
import { Container } from "@/components/ui/Container";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Reveal } from "@/components/ui/Reveal";

export function About() {
  return (
    <section id="tentang" aria-labelledby="tentang-title" className="bg-paper py-24 sm:py-32">
      <Container>
        <div className="grid gap-14 lg:grid-cols-12 lg:gap-10">
          {/* Foto bertingkat */}
          <Reveal className="relative order-2 lg:order-1 lg:col-span-5">
            <PhotoSlot
              slot={images.about}
              tone="light"
              className="aspect-[3/4] w-[78%] rounded-t-[6rem] rounded-b-lg"
            />
            <PhotoSlot
              slot={images.aboutWide}
              className="absolute -bottom-10 right-0 aspect-[4/3] w-[62%] rounded-2xl border-[6px] border-paper"
            />
          </Reveal>

          <div className="order-1 lg:order-2 lg:col-span-7 lg:pl-6">
            <Reveal>
              <h2
                id="tentang-title"
                className="text-[clamp(2rem,4.4vw,3.6rem)] font-extrabold leading-[1.06] text-forest"
              >
                {about.headline}
              </h2>
              <p className="mt-8 max-w-2xl text-xl leading-relaxed text-ink">
                {about.lead}
              </p>
            </Reveal>

            <Reveal delay={80}>
              <blockquote className="my-10 max-w-2xl border-l-4 border-sprout pl-6 font-display text-2xl font-semibold leading-snug tracking-[-0.015em] text-leaf">
                Kami percaya bahwa masa depan pertanian Indonesia tidak hanya
                ditentukan oleh sumber daya alam, tetapi juga oleh kualitas
                sumber daya manusia, kreativitas, inovasi, dan kolaborasi
                antargenerasi.
              </blockquote>
              <div className="max-w-2xl space-y-4 text-[1.05rem] text-muted">
                {about.body.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </Reveal>
          </div>
        </div>
      </Container>
    </section>
  );
}
