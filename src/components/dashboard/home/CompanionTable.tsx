import type { CompanionRow } from "@/features/ipit/dashboard/types";
import { formatNumber, formatShortDate } from "@/features/ipit/dashboard/format";
import { EmptyState } from "../overview/Section";

/** Tabel pemuda pendamping (data server; tanpa email/NIK). */
export function CompanionTable({ rows, showProvince = false }: { rows: CompanionRow[]; showProvince?: boolean }) {
  if (!rows.length) return <EmptyState title="Belum ada pemuda pendamping">Pendamping muncul di sini setelah pendaftarannya disetujui atau akunnya dibuat.</EmptyState>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className="py-2 pr-3">Nama</th>
            {showProvince && <th scope="col" className="py-2 pr-3">Provinsi</th>}
            <th scope="col" className="py-2 pr-3">Status</th>
            <th scope="col" className="py-2 pr-3 text-right">Petani dampingan</th>
            <th scope="col" className="py-2 pr-3 text-right">Laporan</th>
            <th scope="col" className="py-2 pr-3 text-right">Perlu koreksi</th>
            <th scope="col" className="py-2">Aktivitas terakhir</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-mist">
          {rows.map((c) => (
            <tr key={c.id}>
              <td className="py-2 pr-3 font-semibold text-ink">{c.name}</td>
              {showProvince && <td className="py-2 pr-3">{c.province ?? "—"}</td>}
              <td className="py-2 pr-3">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.status === "aktif" ? "bg-moss text-forest" : "bg-mist text-muted"}`}>{c.status === "aktif" ? "Aktif" : "Nonaktif"}</span>
              </td>
              <td className="py-2 pr-3 text-right">{formatNumber(c.activeFarmers)}</td>
              <td className="py-2 pr-3 text-right">{formatNumber(c.reports)}</td>
              <td className={`py-2 pr-3 text-right ${c.needsCorrection > 0 ? "font-semibold text-[#a3471c]" : ""}`}>{formatNumber(c.needsCorrection)}</td>
              <td className="py-2">{c.lastActivityDate ? formatShortDate(c.lastActivityDate) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
