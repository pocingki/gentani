"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { homeFor } from "@/content/dashboard-nav";
import { useSession } from "../shell/SessionContext";

/** /ipit/dashboard (tujuan login) → beranda sesuai peran dari SESI SERVER (bukan parameter/klien). */
export function RoleHomeRedirect() {
  const { user } = useSession();
  const router = useRouter();
  const target = homeFor(user.ipitRole);
  useEffect(() => { router.replace(target); }, [router, target]);
  return (
    <p role="status" className="flex items-center gap-3 text-muted">
      <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /> Membuka dashboard Anda…
    </p>
  );
}
