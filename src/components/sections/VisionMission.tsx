import { visionMission } from "@/content/landing";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function VisionMission() {
  return (
    <section
      id="visi-misi"
      aria-labelledby="visi-title"
      className="on-dark relative overflow-hidden bg-leaf py-24 text-white sm:py-32"
    >
      <div aria-hidden className="pattern-rows absolute inset-0" />
      <Container className="relative">
        <Reveal>
          <h2
            id="visi-title"
            className="max-w-3xl text-[clamp(2rem,4.2vw,3.4rem)] font-extrabold leading-[1.06]"
          >
            {visionMission.headline}
          </h2>
        </Reveal>

        <div className="mt-14 grid gap-14 lg:mt-20 lg:grid-cols-12 lg:gap-12">
          {/* Visi */}
          <Reveal className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <h3 className="font-display text-lg font-semibold text-white/80">Visi</h3>
              <p className="mt-4 border-t border-white/30 pt-6 font-display text-[clamp(1.4rem,2.3vw,1.9rem)] font-semibold leading-snug tracking-[-0.015em]">
                {visionMission.vision}
              </p>
            </div>
          </Reveal>

          {/* Misi */}
          <div className="lg:col-span-7">
            <h3 className="font-display text-lg font-semibold text-white/80">Misi</h3>
            <ol className="mt-4 border-t border-white/30">
              {visionMission.missions.map((m, i) => (
                <li key={m.title} className="border-b border-white/20">
                  <Reveal delay={i * 40}>
                    <div className="grid gap-2 py-6 sm:grid-cols-[3rem_1fr] sm:gap-x-4 md:grid-cols-[3rem_14rem_1fr] md:gap-x-6">
                      <span
                        aria-hidden
                        className="font-display text-sm font-bold text-[#cfe6c6] sm:pt-1.5"
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <h4 className="font-display text-xl font-bold leading-snug">
                        {m.title}
                      </h4>
                      <p className="text-[0.98rem] leading-relaxed text-white/85 sm:col-start-2 md:col-start-auto">
                        {m.text}
                      </p>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Container>
    </section>
  );
}
