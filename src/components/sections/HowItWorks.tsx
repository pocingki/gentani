import { howItWorks } from "@/content/landing";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function HowItWorks() {
  const steps = howItWorks.steps;
  return (
    <section
      id="alur"
      aria-labelledby="alur-title"
      className="bg-moss py-24 sm:py-32"
    >
      <Container>
        <Reveal>
          <h2
            id="alur-title"
            className="max-w-3xl text-[clamp(2rem,4vw,3.3rem)] font-extrabold leading-[1.07] text-forest"
          >
            {howItWorks.headline}
          </h2>
        </Reveal>

        <ol className="relative mt-16 grid gap-10 lg:grid-cols-5 lg:gap-6">
          {/* Garis perjalanan (desktop) */}
          <span
            aria-hidden
            className="absolute left-0 right-0 top-[1.6rem] hidden h-px bg-leaf/30 lg:block"
          />
          {/* Garis perjalanan (mobile) */}
          <span
            aria-hidden
            className="absolute bottom-4 left-[1.6rem] top-4 w-px bg-leaf/30 lg:hidden"
          />
          {steps.map((s, i) => (
            <li key={s.title} className="relative">
              <Reveal delay={i * 70}>
                <div className="grid grid-cols-[3.2rem_1fr] gap-5 lg:grid-cols-1 lg:gap-0">
                  <span
                    className={
                      "relative z-10 flex size-[3.2rem] items-center justify-center rounded-full font-display text-base font-extrabold " +
                      (i === steps.length - 1
                        ? "bg-forest text-white"
                        : "border-2 border-leaf bg-moss text-leaf")
                    }
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="lg:mt-6 lg:pr-2">
                    <h3 className="text-xl font-bold leading-snug text-forest">
                      {s.title}
                    </h3>
                    <p className="mt-2 text-[0.96rem] leading-relaxed text-ink/75">
                      {s.text}
                    </p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
