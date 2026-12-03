import { joinSteps } from "@/content/ipit";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function JoinProcess() {
  const steps = joinSteps.steps;
  return (
    <section aria-labelledby="join-title" className="bg-paper py-20 sm:py-28">
      <Container>
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-4">
            <div className="lg:sticky lg:top-28">
              <h2
                id="join-title"
                className="text-[clamp(1.9rem,3.4vw,2.8rem)] font-extrabold leading-[1.1] text-forest"
              >
                {joinSteps.headline}
              </h2>
            </div>
          </Reveal>

          <ol className="relative lg:col-span-8">
            <span
              aria-hidden
              className="absolute bottom-6 left-[1.45rem] top-6 w-px bg-leaf/30"
            />
            {steps.map((s, i) => (
              <li key={s.title} className="relative pb-9 last:pb-0">
                <div className="grid grid-cols-[2.9rem_1fr] gap-5">
                  <span
                    className={
                      "relative z-10 flex size-[2.9rem] items-center justify-center rounded-full font-display text-sm font-extrabold " +
                      (i === steps.length - 1
                        ? "bg-forest text-white"
                        : "border-2 border-leaf bg-paper text-leaf")
                    }
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="pt-1.5">
                    <h3 className="text-xl font-bold leading-snug text-forest">{s.title}</h3>
                    <p className="mt-1.5 max-w-xl text-[0.98rem] text-muted">{s.text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  );
}
