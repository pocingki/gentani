import { Check } from "lucide-react";
import { agri } from "@/content/landing";
import { links } from "@/lib/site";
import { cn } from "@/lib/cn";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";

export function AgriMarketIntro() {
  return (
    <section
      id="agri-market"
      aria-labelledby="agri-title"
      className="bg-paper py-24 sm:py-32"
    >
      <Container>
        <Reveal>
          <div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-12">
            <h2
              id="agri-title"
              className="text-[clamp(2rem,4vw,3.3rem)] font-extrabold leading-[1.07] text-forest lg:col-span-7"
            >
              {agri.headline}
            </h2>
            <p className="max-w-xl text-[1.05rem] leading-relaxed text-muted lg:col-span-5">
              {agri.description}
            </p>
          </div>
        </Reveal>

        <div className="mt-14 grid gap-5 md:grid-cols-2">
          {agri.segments.map((seg, i) => {
            const filled = i === 1;
            return (
              <Reveal key={seg.id} delay={i * 80}>
                <article
                  className={cn(
                    "flex h-full flex-col rounded-3xl p-8 sm:p-10",
                    filled
                      ? "on-dark bg-leaf text-white"
                      : "border border-mist bg-white text-ink",
                  )}
                >
                  <h3 className="text-3xl font-extrabold">{seg.title}</h3>
                  <ul className="mt-8 space-y-4">
                    {seg.points.map((p) => (
                      <li key={p} className="flex gap-3.5 text-[1.02rem]">
                        <span
                          className={cn(
                            "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                            filled ? "bg-white/20 text-white" : "bg-moss text-leaf",
                          )}
                        >
                          <Check aria-hidden className="size-3.5" strokeWidth={3} />
                        </span>
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-10">
                    {filled ? (
                      <Button href={links.agriMitra} variant="light">
                        Daftar sebagai Mitra Usaha
                      </Button>
                    ) : (
                      <Button href={links.agriMarket}>Jelajahi AGRI Market</Button>
                    )}
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </Container>
    </section>
  );
}
