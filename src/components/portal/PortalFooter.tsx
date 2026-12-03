import Link from "next/link";
import { links } from "@/lib/site";
import { Container } from "@/components/ui/Container";

export function PortalFooter() {
  const items = [
    { label: "Beranda GENTANI", href: "/" },
    { label: "Tentang IPIT", href: links.ipit },
    { label: "Kontak", href: links.kontak },
    { label: "Kebijakan Privasi", href: links.privasi },
    { label: "Syarat dan Ketentuan", href: links.syarat },
  ];
  return (
    <footer className="border-t border-mist bg-white">
      <Container className="flex flex-col gap-5 py-8 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">© GENTANI — Generasi Tani Indonesia.</p>
        <nav aria-label="Tautan footer portal">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
            {items.map((i) => (
              <li key={i.label}>
                <Link href={i.href} className="text-ink/75 transition-colors hover:text-leaf">
                  {i.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </footer>
  );
}
