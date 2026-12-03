import { facilities } from "@/content/ipit";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";
import { FeatureVisual } from "./FeatureVisual";

export function Facilities() {
  return (
    <section aria-labelledby="fasilitas-title" className="bg-moss py-20 sm:py-28">
      <Container>
        <Reveal>
          <h2
            id="fasilitas-title"
            className="max-w-2xl text-[clamp(1.9rem,3.6vw,3rem)] font-extrabold leading-[1.1] text-forest"
          >
            Fasilitas IPIT untuk Mendukung Pendampingan.
          </h2>
        </Reveal>

        <ul className="mt-14 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {facilities.map(({ title, text, icon: Icon, visual }) => (
            <li key={title}>
              <article>
                <FeatureVisual kind={visual} />
                <div className="mt-5 flex items-start gap-3">
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-leaf text-white">
                    <Icon aria-hidden className="size-[1.15rem]" strokeWidth={1.9} />
                  </span>
                  <div>
                    <h3 className="text-lg font-bold leading-snug text-forest">{title}</h3>
                    <p className="mt-1.5 text-[0.96rem] leading-relaxed text-ink/75">{text}</p>
                  </div>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
