import { focusAreas } from "@/content/landing";
import { images } from "@/content/images";
import { cn } from "@/lib/cn";
import { Container } from "@/components/ui/Container";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Reveal } from "@/components/ui/Reveal";

// Variasi ukuran: satu foto tinggi, dua sedang, satu lebar
const layout: Record<string, string> = {
  pertanian: "md:col-span-7 md:row-span-2 min-h-[26rem] md:min-h-[34rem]",
  peternakan: "md:col-span-5 min-h-[16rem]",
  perikanan: "md:col-span-5 min-h-[16rem]",
  pengolahan: "md:col-span-12 min-h-[16rem] md:min-h-[18rem]",
};

export function FocusAreas() {
  return (
    <section id="fokus" aria-labelledby="fokus-title" className="bg-paper py-24 sm:py-32">
      <Container>
        <Reveal>
          <h2
            id="fokus-title"
            className="max-w-3xl text-[clamp(2rem,4.2vw,3.4rem)] font-extrabold leading-[1.06] text-forest"
          >
            {focusAreas.headline}
          </h2>
        </Reveal>

        <ul className="mt-14 grid gap-4 md:grid-cols-12 md:gap-5">
          {focusAreas.items.map((item) => (
            <li key={item.key} className={cn("relative", layout[item.key])}>
              <Reveal className="h-full">
                <article className="group relative h-full overflow-hidden rounded-2xl">
                  <PhotoSlot
                    slot={images[item.key]}
                    className="absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  />
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-forest/90 via-forest/30 to-transparent"
                  />
                  <div className="on-dark relative flex h-full flex-col justify-end p-6 text-white sm:p-8">
                    <h3 className="text-2xl font-extrabold sm:text-3xl">{item.title}</h3>
                    <p className="mt-2 max-w-md text-[0.98rem] leading-relaxed text-white/90">
                      {item.text}
                    </p>
                  </div>
                </article>
              </Reveal>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
