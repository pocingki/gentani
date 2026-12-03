"use client";

import { useState } from "react";
import { newsCategories, newsHeadline, newsItems, type NewsCategory } from "@/content/landing";
import { images } from "@/content/images";
import { cn } from "@/lib/cn";
import { Container } from "@/components/ui/Container";
import { PhotoSlot } from "@/components/ui/PhotoSlot";

type Filter = "Semua" | NewsCategory;

export function NewsActivities() {
  const [filter, setFilter] = useState<Filter>("Semua");
  const filters: Filter[] = ["Semua", ...newsCategories];
  const items = newsItems.filter((n) => filter === "Semua" || n.category === filter);
  const [featured, ...rest] = items;

  return (
    <section
      id="kegiatan"
      aria-labelledby="kegiatan-title"
      className="bg-paper py-24 sm:py-32"
    >
      <Container>
        <h2
          id="kegiatan-title"
          className="max-w-3xl text-[clamp(2rem,4vw,3.3rem)] font-extrabold leading-[1.07] text-forest"
        >
          {newsHeadline}
        </h2>
        <p className="mt-4 inline-flex rounded-full bg-[#f1ecd6] px-4 py-1.5 text-sm font-medium text-[#6b5a14]">
          Seluruh artikel di bawah adalah contoh tata letak, bukan berita atau kegiatan nyata.
        </p>

        <div role="group" aria-label="Filter kategori" className="mt-8 flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                filter === f
                  ? "border-leaf bg-leaf text-white"
                  : "border-mist bg-white text-ink hover:border-leaf hover:text-leaf",
              )}
            >
              {f}
            </button>
          ))}
        </div>

        {featured ? (
          <div className="mt-12 grid gap-10 lg:grid-cols-12 lg:gap-12">
            <article className="group lg:col-span-7">
              <PhotoSlot
                slot={images.news}
                tone="light"
                className="aspect-[16/10] w-full rounded-2xl"
              />
              <div className="mt-6">
                <p className="text-sm font-semibold text-leaf">
                  {featured.category}
                  <span className="ml-3 rounded-full bg-[#f1ecd6] px-2.5 py-0.5 text-xs font-semibold text-[#6b5a14]">
                    Contoh
                  </span>
                </p>
                <h3 className="mt-2 text-[clamp(1.5rem,2.6vw,2.1rem)] font-bold leading-tight text-ink">
                  {featured.title}
                </h3>
                <p className="mt-3 max-w-xl text-muted">{featured.excerpt}</p>
              </div>
            </article>

            {rest.length > 0 && (
              <ul className="lg:col-span-5">
                {rest.map((n) => (
                  <li key={n.title} className="border-t border-mist py-6 first:border-t-0 first:pt-0 lg:first:border-t lg:first:pt-6">
                    <article>
                      <p className="text-sm font-semibold text-leaf">
                        {n.category}
                        <span className="ml-3 rounded-full bg-[#f1ecd6] px-2.5 py-0.5 text-xs font-semibold text-[#6b5a14]">
                          Contoh
                        </span>
                      </p>
                      <h3 className="mt-1.5 text-xl font-bold leading-snug text-ink">
                        {n.title}
                      </h3>
                      <p className="mt-2 text-[0.96rem] text-muted">{n.excerpt}</p>
                    </article>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </Container>
    </section>
  );
}
