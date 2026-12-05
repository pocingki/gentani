"use client";

import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { reviewService } from "@/services/ipit/review/review.service";
import type { FarmerAiReview } from "@/features/ipit/review/types";
import { Gate, useReview, when } from "../review/shared";

type Kind = "data" | "progress";
const TITLE: Record<Kind, string> = { data: "Agen Data Petani", progress: "Ringkasan perkembangan (Agen Aktivitas Lapangan)" };
const INTRO: Record<Kind, string> = {
  data: "AI memeriksa kelengkapan dan konsistensi data serta indikasi data ganda. AI hanya melihat struktur data (kolom mana yang terisi), bukan nama, NIK, telepon, atau alamat petani.",
  progress: "AI merangkum perkembangan petani dari laporan kegiatan yang sudah dikirim.",
};
const COMPLETENESS: Record<string, string> = { lengkap: "Lengkap", sebagian: "Sebagian", kurang: "Kurang" };
const DUP: Record<string, string> = { rendah: "Rendah", sedang: "Sedang", tinggi: "Tinggi", "tidak-dapat-dinilai": "Tidak dapat dinilai" };
const TREND: Record<string, string> = { membaik: "Membaik", stabil: "Stabil", menurun: "Menurun", "belum-cukup-data": "Belum cukup data" };
const arr = (v: unknown) => (Array.isArray(v) ? v : []) as unknown[];
const str = (v: unknown) => (typeof v === "string" ? v : "");
const fieldNote = (v: unknown) => { const o = v as { field?: string; note?: string }; return `${o.field ?? ""}: ${o.note ?? ""}`; };

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return <div><p className="font-semibold">{title}</p><ul className="list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>;
}
function Output({ kind, r }: { kind: Kind; r: FarmerAiReview }) {
  const o = r.output ?? {};
  return (
    <div className="space-y-2 text-sm">
      <p>{str(o.summary)}</p>
      {kind === "data" ? (
        <>
          <p className="text-muted">Kelengkapan: <strong className="text-ink">{COMPLETENESS[str(o.completeness)] ?? "—"}</strong> · Risiko data ganda: <strong className="text-ink">{DUP[str(o.duplicateRisk)] ?? "—"}</strong></p>
          <List title="Belum lengkap" items={arr(o.missingFields).map(fieldNote)} />
          <List title="Tidak konsisten" items={arr(o.inconsistencies).map(fieldNote)} />
          <List title="Rekomendasi koreksi" items={arr(o.recommendations).map(str)} />
        </>
      ) : (
        <>
          <p className="text-muted">Kecenderungan: <strong className="text-ink">{TREND[str(o.trend)] ?? "—"}</strong></p>
          <List title="Capaian" items={arr(o.highlights).map(str)} />
          <List title="Perlu perhatian" items={arr(o.attention).map(str)} />
        </>
      )}
    </div>
  );
}

/** Hasil AI untuk satu petani: catatan bagi manusia, tidak mengubah data atau status apa pun. */
export function FarmerAiPanel({ farmerId, kind }: { farmerId: string; kind: Kind }) {
  const { result, reload } = useReview(() => reviewService.farmerAiReviews(farmerId), [farmerId]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const cur = result?.kind === "ok" ? result.data[kind] : null;
  const pending = cur?.status === "queued" || cur?.status === "running";
  useEffect(() => { if (!pending) return; const t = setTimeout(reload, 4000); return () => clearTimeout(t); }, [pending, reload, result]);

  async function request() {
    setBusy(true); setMsg(null);
    const r = await reviewService.requestFarmerAiReview(farmerId, kind);
    setBusy(false);
    if (r.kind === "ok") reload(); else setMsg(r.kind === "forbidden" ? "Anda tidak berhak meminta tinjauan AI untuk petani ini." : "message" in r ? r.message : "Gagal meminta tinjauan AI.");
  }

  return (
    <section aria-label={TITLE[kind]} className="rounded-xl border border-mist bg-white p-4">
      <h2 className="mb-1 flex items-center gap-2 font-display text-base font-bold text-forest"><Bot aria-hidden className="size-4" />{TITLE[kind]}</h2>
      <p className="mb-3 text-xs text-muted">{INTRO[kind]}</p>
      <Gate result={result} subject="Hasil AI" onRetry={reload}>
        {(d) => {
          const r = d[kind];
          return (
            <div className="space-y-3">
              {!d.available.available && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-[#8a5a00]">AI belum aktif: {d.available.reason}</p>}
              {!r ? <p className="text-sm text-muted">{kind === "data" ? "Belum ada tinjauan AI." : "Belum ada ringkasan."}</p>
                : r.status === "succeeded" ? <Output kind={kind} r={r} />
                : pending ? <p role="status" className="text-sm text-muted">AI sedang meninjau…</p>
                : <p className="text-sm text-muted">{r.status === "unavailable" ? "Tidak diproses" : "Gagal"}: {r.error ?? "—"}</p>}
              {r && <p className="text-xs text-muted">{r.finishedAt ? `Selesai ${when(r.finishedAt)}` : `Diminta ${when(r.requestedAt)}`}{r.model ? ` · model ${r.model}` : ""} · catatan AI, keputusan tetap di tangan manusia</p>}
              {msg && <p role="alert" className="text-sm font-medium text-[#a1301f]">{msg}</p>}
              <button type="button" disabled={busy || pending || !d.available.available} onClick={() => void request()} className="min-h-11 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-60">
                {busy ? "Meminta…" : kind === "data" ? (r ? "Tinjau ulang" : "Tinjau dengan AI") : (r ? "Perbarui ringkasan" : "Buat ringkasan")}
              </button>
            </div>
          );
        }}
      </Gate>
    </section>
  );
}
