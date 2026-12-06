import { footerNav } from "@/content/navigation";
import { footer } from "@/content/landing";
import { Container } from "@/components/ui/Container";
import { Logo } from "@/components/ui/Logo";

export function Footer() {
  return (
    <footer className="on-dark relative overflow-hidden bg-forest text-white">
      <div aria-hidden className="pattern-rows absolute inset-0" />
      <Container className="relative py-16 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <Logo />
            <p className="mt-2 text-sm text-white/70">Generasi Tani Indonesia Raya</p>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-white/85">
              {footer.tagline}
            </p>
          </div>
          <nav aria-label="Navigasi footer" className="lg:col-span-6">
            <ul className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3">
              {footerNav.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="inline-block py-1 text-[0.95rem] text-white/80 transition-colors hover:text-white"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <p className="mt-14 border-t border-white/15 pt-6 text-sm text-white/65">
          {footer.copyright}
        </p>
      </Container>
    </footer>
  );
}
