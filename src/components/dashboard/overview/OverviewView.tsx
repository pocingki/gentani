"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TriangleAlert, LoaderCircle } from "lucide-react";
import type { DashboardOverview, ServiceResult } from "@/features/ipit/dashboard/types";
import { dashboardService } from "@/services/ipit/dashboard";
import { links } from "@/lib/site";
import { useSession } from "../shell/SessionContext";
import { WelcomeSection } from "./WelcomeSection";
import { SummaryCards } from "./SummaryCards";
import { FarmerOverview } from "./FarmerOverview";
import { ActivityOverview } from "./ActivityOverview";
import { LandOverview } from "./LandOverview";
import { NotificationList } from "./NotificationList";
import { QuickActions } from "./QuickActions";

export function OverviewView() {
  const { user } = useSession();
  const [result, setResult] = useState<ServiceResult<DashboardOverview> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    dashboardService.getOverview().then((r) => {
      if (!cancelled) setResult(r);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (result === null) return <OverviewSkeleton />;

  if (result.kind !== "ok") {
    const auth = result.kind === "unauthenticated" || result.kind === "forbidden";
    const message =
      result.kind === "unauthenticated"
        ? "Sesi Anda telah berakhir. Silakan login kembali."
        : result.kind === "forbidden"
          ? "Akun Anda tidak berhak melihat data dashboard."
          : result.message;
    return (
      <div className="space-y-6">
        <WelcomeSection name={user.name} demo={user.demo} now={now} />
        <section role="alert" aria-labelledby="ov-err" className="rounded-xl border border-[#e3b3ab] bg-[#fbeeeb] p-6">
          <h2 id="ov-err" className="flex items-center gap-2 font-display text-lg font-bold text-[#7d2217]">
            <TriangleAlert aria-hidden className="size-5" /> Data dashboard tidak dapat ditampilkan
          </h2>
          <p className="mt-2 text-[0.95rem] text-[#5c1d14]">{message}</p>
          <div className="mt-4 flex gap-3">
            {auth ? (
              <Link href={links.ipitLogin} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Login Pemuda</Link>
            ) : (
              <button
                type="button"
                onClick={() => { setResult(null); setAttempt((n) => n + 1); }}
                className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white"
              >
                Coba lagi
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  const { data, demo } = result;
  return (
    <div className="space-y-6">
      <WelcomeSection name={user.name} demo={user.demo} now={now} />
      <SummaryCards s={data.summary} demo={demo} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <FarmerOverview farmers={data.recentFarmers} />
          <ActivityOverview items={data.recentActivities} />
          <LandOverview land={data.landMap} />
        </div>
        <div className="space-y-6">
          <QuickActions />
          <NotificationList items={data.notifications} />
        </div>
      </div>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <p role="status" className="flex items-center gap-3 text-muted">
        <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /> Memuat ringkasan dashboard…
      </p>
      <div className="h-36 rounded-xl bg-mist" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-24 rounded-xl bg-mist" />)}
      </div>
      <div className="h-64 rounded-xl bg-mist" />
    </div>
  );
}
