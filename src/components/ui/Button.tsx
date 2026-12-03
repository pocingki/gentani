import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "light" | "outline" | "outline-light";

const variants: Record<Variant, string> = {
  primary: "bg-leaf text-white hover:bg-forest",
  light: "bg-white text-forest hover:bg-moss",
  outline: "border border-leaf text-leaf hover:bg-leaf hover:text-white",
  "outline-light": "border border-white/60 text-white hover:bg-white hover:text-forest",
};

export function Button({
  href,
  variant = "primary",
  className,
  children,
  arrow = true,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: React.ReactNode;
  arrow?: boolean;
}) {
  const classes = cn(
    "group inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-[0.95rem] font-semibold transition-colors duration-200",
    variants[variant],
    className,
  );
  const content = (
    <>
      <span>{children}</span>
      {arrow && (
        <ArrowUpRight
          aria-hidden
          className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
        />
      )}
    </>
  );

  if (/^https?:\/\//.test(href)) {
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
    );
  }
  // Anchor dalam halaman memakai <a> biasa agar smooth scroll native bekerja
  if (href.startsWith("#")) {
    return (
      <a href={href} className={classes}>
        {content}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {content}
    </Link>
  );
}
