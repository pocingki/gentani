import { programs, programsHeadline } from "@/content/landing";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function Programs() {
  return (
    <section
      id="program"
      aria-labelledby="program-title"
      className="bg-white py-24 sm:py-32"
    >
      <Container>
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <h2
                id="program-title"
                className="text-[clamp(2rem,3.6vw,2.9rem)] font-extrabold leading-[1.08] text-forest"
              >
                {programsHeadline}
              </h2>
            </div>
          </Reveal>

          <ul className="lg:col-span-7">
            {programs.map(({ title, text, icon: Icon }, i) => (
              <li key={title} className="border-t border-mist last:border-b">
                <Reveal delay={i * 40}>
                  <article className="group grid gap-5 py-9 sm:grid-cols-[4rem_1fr] sm:gap-8">
                    <span className="flex size-14 items-center justify-center rounded-2xl bg-moss text-leaf transition-colors duration-300 group-hover:bg-leaf group-hover:text-white">
                      <Icon aria-hidden className="size-6" strokeWidth={1.8} />
                    </span>
                    <div>
                      <h3 className="text-2xl font-bold text-ink">{title}</h3>
                      <p className="mt-3 max-w-2xl text-[1.02rem] leading-relaxed text-muted">
                        {text}
                      </p>
                    </div>
                  </article>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
