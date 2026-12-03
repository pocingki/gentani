import {
  Activity,
  Bell,
  ClipboardList,
  Coins,
  Database,
  MapPinned,
  Search,
  ShoppingBasket,
  Store,
} from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Mockup visual statis dashboard IPIT.
 * Seluruh angka & nama adalah data ilustrasi, bukan data organisasi.
 */
const sidebar = [
  { label: "Database Petani", icon: Database, active: true },
  { label: "Pemetaan Lahan", icon: MapPinned },
  { label: "Unit Usaha", icon: Store },
  { label: "Laporan Aktivitas", icon: ClipboardList },
  { label: "Monitoring", icon: Activity },
  { label: "Insentif", icon: Coins },
  { label: "AGRI Market", icon: ShoppingBasket },
];

const kpis = [
  { label: "Petani terdata", value: "000" },
  { label: "Lahan terpetakan", value: "000" },
  { label: "Unit usaha", value: "000" },
  { label: "Laporan masuk", value: "000" },
];

const rows = [
  { name: "Petani A", unit: "Tanaman", status: "Terverifikasi" },
  { name: "Petani B", unit: "Peternakan", status: "Menunggu" },
  { name: "Petani C", unit: "Perikanan", status: "Terverifikasi" },
  { name: "Petani D", unit: "Pengolahan", status: "Terverifikasi" },
];

const bars = [38, 52, 44, 66, 58, 78, 70, 92];

export function IpitMockup() {
  return (
    <figure className="select-none">
      <div
        aria-hidden
        className="overflow-hidden rounded-2xl border border-white/15 bg-paper text-ink shadow-[0_40px_80px_-30px_rgb(0_0_0/0.55)]"
      >
        {/* Bar jendela */}
        <div className="flex items-center gap-2 border-b border-mist bg-white px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-[#d8ded5]" />
          <span className="size-2.5 rounded-full bg-[#d8ded5]" />
          <span className="size-2.5 rounded-full bg-[#d8ded5]" />
          <span className="ml-3 truncate rounded-md bg-paper px-3 py-1 text-[0.7rem] text-muted">
            ipit.gentani — contoh tampilan
          </span>
        </div>

        <div className="grid grid-cols-[3.25rem_1fr] sm:grid-cols-[10.5rem_1fr]">
          {/* Sidebar */}
          <div className="border-r border-mist bg-forest px-2 py-4 text-white sm:px-3">
            <div className="mb-4 hidden px-2 font-display text-sm font-extrabold tracking-tight sm:block">
              IPIT
            </div>
            <ul className="space-y-1">
              {sidebar.map(({ label, icon: Icon, active }) => (
                <li
                  key={label}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.72rem] font-medium",
                    active ? "bg-white/15 text-white" : "text-white/65",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="hidden truncate sm:inline">{label}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Konten */}
          <div className="min-w-0 p-3 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-display text-sm font-bold sm:text-base">Database Petani</p>
                <p className="text-[0.68rem] text-muted">Ringkasan wilayah pendampingan</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="hidden items-center gap-1.5 rounded-lg border border-mist bg-white px-2.5 py-1.5 text-[0.68rem] text-muted sm:flex">
                  <Search className="size-3" /> Cari petani
                </span>
                <span className="flex size-7 items-center justify-center rounded-lg border border-mist bg-white">
                  <Bell className="size-3.5 text-muted" />
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              {kpis.map((k) => (
                <div key={k.label} className="rounded-xl border border-mist bg-white p-3">
                  <p className="text-[0.62rem] leading-tight text-muted">{k.label}</p>
                  <p className="mt-1 font-display text-lg font-extrabold text-leaf">{k.value}</p>
                </div>
              ))}
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-5">
              {/* Grafik */}
              <div className="rounded-xl border border-mist bg-white p-3 sm:col-span-3">
                <p className="text-[0.68rem] font-semibold">Perkembangan pendataan</p>
                <div className="mt-3 flex h-24 items-end gap-1.5">
                  {bars.map((h, i) => (
                    <span
                      key={i}
                      style={{ height: `${h}%` }}
                      className={cn(
                        "flex-1 rounded-t-md",
                        i === bars.length - 1 ? "bg-leaf" : "bg-sprout/60",
                      )}
                    />
                  ))}
                </div>
              </div>
              {/* Peta */}
              <div className="relative overflow-hidden rounded-xl border border-mist bg-moss sm:col-span-2">
                <div className="pattern-rows-dark absolute inset-0" />
                {[
                  ["22%", "30%"],
                  ["58%", "52%"],
                  ["40%", "74%"],
                  ["76%", "26%"],
                ].map(([l, t]) => (
                  <MapPinned
                    key={l + t}
                    style={{ left: l, top: t }}
                    className="absolute size-4 text-leaf"
                  />
                ))}
                <p className="absolute left-3 top-2.5 text-[0.68rem] font-semibold">Peta lahan</p>
                <div className="h-24 sm:h-full" />
              </div>
            </div>

            {/* Tabel */}
            <div className="mt-3 overflow-hidden rounded-xl border border-mist bg-white">
              {rows.map((r) => (
                <div
                  key={r.name}
                  className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-mist px-3 py-2 text-[0.7rem] last:border-b-0 sm:grid-cols-[1.2fr_1fr_auto]"
                >
                  <span className="font-semibold">{r.name}</span>
                  <span className="hidden text-muted sm:block">{r.unit}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[0.62rem] font-semibold",
                      r.status === "Terverifikasi"
                        ? "bg-moss text-forest"
                        : "bg-[#f1ecd6] text-[#6b5a14]",
                    )}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-white/70">
        Ilustrasi antarmuka IPIT. Angka dan nama pada gambar adalah data contoh.
      </figcaption>
    </figure>
  );
}
