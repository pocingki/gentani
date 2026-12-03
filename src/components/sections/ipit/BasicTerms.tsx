import { Info, ShieldCheck } from "lucide-react";
import { basicTerms } from "@/content/ipit";
import { additionalProgramTerms } from "@/config/ipit";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";

export function BasicTerms() {
  const items = [...basicTerms.items, ...additionalProgramTerms];
  return (
    <section aria-labelledby="ketentuan-title" className="bg-white py-20 sm:py-28">
      <Container>
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-4">
            <h2
              id="ketentuan-title"
              className="text-[clamp(1.9rem,3.4vw,2.8rem)] font-extrabold leading-[1.1] text-forest"
            >
              {basicTerms.headline}
            </h2>
          </Reveal>
          <div className="lg:col-span-8">
            <ul className="space-y-3">
              {items.map((t) => (
                <li
                  key={t}
                  className="flex items-start gap-4 rounded-2xl border border-mist bg-paper p-5"
                >
                  <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-leaf" />
                  <span className="text-[1.02rem] leading-relaxed">{t}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 flex items-start gap-2.5 text-sm text-muted">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              {basicTerms.note}
            </p>
          </div>
        </div>
      </Container>
    </section>
  );
}
