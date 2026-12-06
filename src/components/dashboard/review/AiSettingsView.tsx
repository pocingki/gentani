"use client";

import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import type { AiChannel, AiChannelSetting, AiTestResult } from "@/features/ipit/review/types";
import { Badge } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, useReview, when } from "./shared";

const err = (x: { kind: string; message?: string }) => (x.kind === "forbidden" ? "Hanya Super Admin yang dapat mengubah pengaturan AI." : x.kind === "unauthenticated" ? "Sesi berakhir. Silakan masuk kembali." : x.message ?? "Gagal menyimpan.");
const HELP: Partial<Record<AiChannel, string>> = { image: "Model harus mendukung gambar (vision)." };

function ChannelCard({ c, onSaved }: { c: AiChannelSetting; onSaved: () => void }) {
  const toast = useToast();
  const [baseUrl, setBaseUrl] = useState(c.baseUrl);
  const [model, setModel] = useState(c.model);
  const [apiKey, setApiKey] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [test, setTest] = useState<AiTestResult | null>(null);

  async function save() {
    if (!/^https?:\/\/\S+$/.test(baseUrl.trim())) return setMsg("Isi alamat API, mis. https://api.penyedia.com/v1");
    if (!model.trim()) return setMsg("Isi nama model.");
    if (!apiKey.trim() && !c.keyStored) return setMsg("Isi API key.");
    setBusy("save"); setMsg(null); setTest(null);
    const r = await reviewService.saveAiChannel(c.channel, { baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() });
    setBusy(null);
    if (r.kind === "ok") {
      setApiKey("");
      toast.push(`${c.label} disimpan dan aktif.${r.data.requeued ? ` ${r.data.requeued} laporan yang tertunda diproses ulang.` : ""}`);
      onSaved();
    } else setMsg(err(r));
  }
  async function runTest() {
    setBusy("test"); setTest(null); setMsg(null);
    const r = await reviewService.testAiChannel(c.channel);
    setBusy(null);
    if (r.kind === "ok") setTest(r.data); else setMsg(err(r));
  }

  return (
    <Card title={c.label}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {c.active ? <Badge tone="success">Aktif</Badge> : <Badge tone="pending">Belum diatur</Badge>}
        {c.source === "env" && <span className="text-xs text-muted">(memakai pengaturan server; simpan di sini untuk menggantinya)</span>}
      </div>
      {HELP[c.channel] && <p className="mb-4 text-sm text-muted">{HELP[c.channel]}</p>}
      <div className="space-y-4">
        <label className="block text-sm"><span className="mb-1 block font-semibold">Alamat API</span>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.penyedia.com/v1" className={inputClass} autoComplete="off" spellCheck={false} /></label>
        <label className="block text-sm"><span className="mb-1 block font-semibold">Nama model</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="nama model dari penyedia" className={inputClass} autoComplete="off" spellCheck={false} /></label>
        <label className="block text-sm"><span className="mb-1 block font-semibold">API key</span>
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={c.keyStored ? `Tersimpan (…${c.keyHint ?? ""}). Kosongkan bila tidak diganti.` : "Tempel API key"} className={inputClass} autoComplete="new-password" spellCheck={false} /></label>
      </div>
      {msg && <p role="alert" className="mt-2 text-sm font-medium text-[#a1301f]">{msg}</p>}
      {test && (
        <div role="status" className={`mt-2 space-y-2 rounded-lg p-3 text-sm ${test.ok ? "bg-moss text-forest" : "bg-amber-50 text-[#8a5a00]"}`} data-testid={`ai-test-${c.channel}`}>
          <p className="font-semibold">{test.message}</p>
          {test.stages && (
            <ul className="space-y-0.5" aria-label="Tahap uji koneksi">
              {test.stages.map((s) => (
                <li key={s.key} data-stage={s.key} data-status={s.status}>
                  <span aria-hidden className="inline-block w-5">{s.status === "ok" ? "✓" : s.status === "fail" ? "✗" : "–"}</span>
                  {s.label}: {s.status === "ok" ? "ya" : s.status === "fail" ? "gagal di sini" : "belum dapat dipastikan"}
                </li>
              ))}
            </ul>
          )}
          {test.requestId && <p className="text-xs">ID permintaan penyedia: <code>{test.requestId}</code></p>}
          {test.real === false && <p className="text-xs font-semibold">Server memakai penyedia AI tiruan (mode uji). Hasil ini bukan bukti koneksi ke penyedia sungguhan.</p>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" disabled={busy !== null} onClick={() => void save()} className="min-h-11 rounded-full bg-leaf px-6 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy === "save" ? "Menyimpan…" : "Simpan"}</button>
        <button type="button" disabled={busy !== null || !c.active} onClick={() => void runTest()} className="min-h-11 rounded-full border border-leaf px-6 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-60">{busy === "test" ? "Menguji…" : "Uji koneksi"}</button>
      </div>
      <div className="mt-4 border-t border-mist pt-3 text-xs text-muted">
        <p>7 hari terakhir: {c.last7Days.succeeded} berhasil · {c.last7Days.failed} gagal · {c.last7Days.queued} antre{c.last7Days.unavailable ? ` · ${c.last7Days.unavailable} belum diproses (AI belum diatur)` : ""}</p>
        {c.lastError?.last_error && <p className="mt-1">Gagal terakhir ({when(c.lastError.finished_at)}): {c.lastError.last_error}</p>}
        {c.updatedAt && <p className="mt-1">Diubah {c.updatedBy} · {when(c.updatedAt)}</p>}
      </div>
    </Card>
  );
}

/** Pengaturan AI (Super Admin): dua kanal — AI Teks dan AI Gambar — masing-masing dengan alamat API, nama model, dan API key sendiri. AI selalu aktif bila kanal lengkap. */
export function AiSettingsView() {
  const { result, reload } = useReview(() => reviewService.aiSettings(), []);
  return (
    <div className="space-y-6">
      <PageHeader title="Pengaturan AI" description="Isi alamat API, nama model, dan API key untuk AI Teks dan AI Gambar, lalu Simpan." />
      <Gate result={result} subject="Pengaturan AI" onRetry={reload}>
        {(s) => (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              {s.channels.map((c) => <ChannelCard key={`${c.channel}-${c.updatedAt ?? ""}`} c={c} onSaved={reload} />)}
            </div>
            <Card title="Tugas AI">
              <ul className="divide-y divide-mist text-sm">
                {s.agents.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                    <p className="min-w-0 flex-1 font-semibold">{a.name}</p>
                    <Badge tone="neutral">{a.channel === "image" ? "AI Gambar" : "AI Teks"}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </Gate>
    </div>
  );
}
