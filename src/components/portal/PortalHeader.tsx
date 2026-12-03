import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { links } from "@/lib/site";
import { Logo } from "@/components/ui/Logo";

/** Header ringan untuk halaman portal IPIT (terpisah dari Navbar landing page). */
export function PortalHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-mist bg-paper/95 backdrop-blur">
      <nav
        aria-label="Navigasi portal IPIT"
        className="mx-auto flex h-[4.25rem] w-full max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:px-12"
      >
        <div className="flex items-center gap-5">
          <Link href="/" aria-label="GENTANI — ke beranda" className="text-forest">
            <Logo />
          </Link>
          <span aria-hidden className="hidden h-6 w-px bg-mist sm:block" />
          <Link
            href={links.ipit}
            className="hidden font-display text-base font-bold text-leaf sm:block"
          >
            IPIT
          </Link>
        </div>

        <div className="flex items-center gap-1 text-sm font-semibold sm:gap-2">
          <Link
            href="/"
            className="hidden items-center gap-1.5 rounded-full px-3 py-2 text-ink/75 transition-colors hover:text-leaf md:inline-flex"
          >
            <ArrowLeft aria-hidden className="size-4" />
            Beranda GENTANI
          </Link>
          <Link
            href={links.ipitLogin}
            className="rounded-full px-3 py-2 text-ink/75 transition-colors hover:text-leaf sm:px-4"
          >
            Login
          </Link>
          <Link
            href={links.ipitDaftar}
            className="rounded-full bg-leaf px-4 py-2.5 text-white transition-colors hover:bg-forest sm:px-5"
          >
            Daftar
          </Link>
        </div>
      </nav>
    </header>
  );
}
