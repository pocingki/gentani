import { cn } from "@/lib/cn";

/** Logo wordmark sementara. Ganti dengan logo resmi GENTANI bila sudah tersedia. */
export function Logo({ className, wordmarkClassName }: { className?: string; wordmarkClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" aria-hidden className="size-8 shrink-0">
        <rect width="32" height="32" rx="9" fill="#75A96B" />
        <path
          d="M16 25V13m0 0c0-4 2.6-6.4 7-6.6.2 4.4-2.4 6.8-7 6.6Zm0 4c0-3.2-2.2-5.2-6-5.4-.2 3.6 2 5.6 6 5.4Z"
          fill="none"
          stroke="#104B34"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className={cn("font-display text-xl font-extrabold tracking-[-0.03em]", wordmarkClassName)}>
        GENTANI
      </span>
    </span>
  );
}
