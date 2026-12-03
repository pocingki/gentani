import { BadgeCheck } from "lucide-react";
import { formatLongDate, greetingFor } from "@/features/ipit/dashboard/format";

export function WelcomeSection({ name, demo, now }: { name: string; demo: boolean; now: Date }) {
  return (
    <section aria-labelledby="welcome-title" className="rounded-xl bg-forest px-6 py-7 text-white sm:px-8">
      <p className="text-sm text-white/80">{formatLongDate(now)}</p>
      <h1 id="welcome-title" className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">
        {greetingFor(now.getHours())}, {name}
      </h1>
      <p className="mt-2 max-w-prose text-[0.95rem] text-white/85">
        Ini ringkasan kegiatan pendampingan Anda. Gunakan menu di samping untuk membuka modul lainnya.
      </p>
      <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-sm font-semibold">
        <BadgeCheck aria-hidden className="size-4 text-sprout" />
        Akun aktif{demo ? " (identitas demo)" : ""}
      </p>
    </section>
  );
}
