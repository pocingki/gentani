"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { crumbsFor, homeFor } from "@/content/dashboard-nav";
import { useSession } from "./SessionContext";

export function Breadcrumb() {
  const pathname = usePathname() ?? "";
  const role = useSession().user.ipitRole;
  const crumbs = crumbsFor(pathname, role);

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        <li className="hidden sm:block">
          <Link href={homeFor(role)} className="hover:text-leaf">IPIT</Link>
        </li>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.label} aria-current={last ? "page" : undefined} className={last ? "truncate font-semibold text-ink" : "hidden sm:block"}>
              <ChevronRight aria-hidden className="mr-1.5 hidden size-3.5 align-[-2px] sm:inline" />
              {c.href && !last ? <Link href={c.href} className="hover:text-leaf">{c.label}</Link> : c.label}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
