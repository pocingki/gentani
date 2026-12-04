import { collaboration } from "@/content/landing";
import { images } from "@/content/images";
import { contactHref } from "@/lib/site";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Reveal } from "@/components/ui/Reveal";

export function Collaboration() {
  return (
    <section
      id="kolaborasi"
      aria-labelledby="kolaborasi-title"
      className="bg-white py-24 sm:py-32"
    >
      <Container>
        <div className="grid items-center gap-14 lg:grid-cols-12 lg:gap-12">
          <Reveal className="lg:col-span-6">
            <PhotoSlot
              slot={images.kolaborasi}
              tone="light"
              className="aspect-[5/4] w-full rounded-3xl rounded-tr-[6rem]"
            />
          </Reveal>

          <Reveal delay={80} className="lg:col-span-6 lg:pl-6">
            <h2
              id="kolaborasi-title"
              className="text-[clamp(2rem,3.9vw,3.2rem)] font-extrabold leading-[1.07] text-forest"
            >
              {collaboration.headline}
            </h2>
            <div className="mt-6 max-w-xl space-y-4 text-[1.04rem] leading-relaxed text-muted">
              {collaboration.description.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>

            <ul className="mt-8 flex flex-wrap gap-2">
              {collaboration.parties.map((p) => (
                <li
                  key={p}
                  className="rounded-full bg-moss px-4 py-1.5 text-sm font-medium text-forest"
                >
                  {p}
                </li>
              ))}
            </ul>

            {contactHref && (
              <div className="mt-10">
                <Button href={contactHref}>Bangun Kolaborasi Bersama Kami</Button>
              </div>
            )}
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
