import { cn } from "@/lib/cn";

/** Logo resmi GENTANI (public/images/logo.jpeg → versi web 192 px) + wordmark. */
export function Logo({ className, wordmarkClassName }: { className?: string; wordmarkClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/web/logo.png" alt="" aria-hidden width={36} height={36} className="size-9 shrink-0 rounded-lg" />
      <span className={cn("font-display text-xl font-extrabold tracking-[-0.03em]", wordmarkClassName)}>
        GENTANI
      </span>
    </span>
  );
}
