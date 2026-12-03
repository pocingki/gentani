"use client";

import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { links } from "@/lib/site";
import { navItems } from "@/content/navigation";
import { Logo } from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("beranda");

  // Kondisi scroll
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Navigasi aktif sesuai posisi section
  useEffect(() => {
    const targets = navItems
      .map((n) => document.getElementById(n.sectionId))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!targets.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
        });
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  // Menu mobile: Escape menutup, scroll terkunci saat terbuka
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const solid = scrolled || open;

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-colors duration-300",
        solid
          ? "bg-paper/95 text-ink shadow-[0_1px_0_0_var(--color-mist)] backdrop-blur"
          : "on-dark bg-transparent text-white",
      )}
    >
      <nav
        aria-label="Navigasi utama"
        className="mx-auto flex h-[4.5rem] w-full max-w-7xl items-center justify-between gap-6 px-5 sm:px-8 lg:px-12"
      >
        <a
          href={links.beranda}
          aria-label="GENTANI — ke beranda"
          className={cn("transition-colors", solid ? "text-forest" : "text-white")}
          onClick={() => setOpen(false)}
        >
          <Logo />
        </a>

        <ul className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => {
            const isActive = active === item.sectionId;
            return (
              <li key={item.sectionId}>
                <a
                  href={item.href}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "relative rounded-full px-3.5 py-2 text-[0.92rem] font-medium transition-colors",
                    solid
                      ? "text-ink/75 hover:text-leaf aria-[current=true]:text-leaf"
                      : "text-white/80 hover:text-white aria-[current=true]:text-white",
                    "after:absolute after:inset-x-3.5 after:bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-current after:transition-transform after:duration-300 aria-[current=true]:after:scale-x-100",
                  )}
                >
                  {item.label}
                </a>
              </li>
            );
          })}
        </ul>

        <div className="flex items-center gap-3">
          <Button
            href={links.ipitLogin}
            variant={solid ? "primary" : "light"}
            arrow={false}
            className="hidden px-5 py-2.5 text-sm sm:inline-flex"
          >
            Masuk IPIT
          </Button>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="menu-mobile"
            aria-label={open ? "Tutup menu" : "Buka menu"}
            onClick={() => setOpen((v) => !v)}
            className={cn(
              "inline-flex size-11 items-center justify-center rounded-full border transition-colors lg:hidden",
              solid ? "border-mist text-ink" : "border-white/40 text-white",
            )}
          >
            {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
          </button>
        </div>
      </nav>

      {/* Menu mobile */}
      <div
        id="menu-mobile"
        hidden={!open}
        className="border-t border-mist bg-paper text-ink lg:hidden"
      >
        <ul className="mx-auto flex max-h-[calc(100svh-4.5rem)] max-w-7xl flex-col overflow-y-auto px-5 pb-6 pt-2 sm:px-8">
          {navItems.map((item) => (
            <li key={item.sectionId} className="border-b border-mist">
              <a
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active === item.sectionId ? "true" : undefined}
                className="flex items-center justify-between py-4 font-display text-lg font-semibold aria-[current=true]:text-leaf"
              >
                {item.label}
              </a>
            </li>
          ))}
          <li className="pt-5">
            <Button
              href={links.ipitLogin}
              arrow={false}
              className="w-full"
            >
              Masuk IPIT
            </Button>
          </li>
        </ul>
      </div>
    </header>
  );
}
