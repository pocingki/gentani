"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { typeLabel } from "@/features/ipit/activity/labels";
import type { ActivityDraft } from "@/features/ipit/activity/offline/types";
import { syncDraft } from "@/features/ipit/activity/offline/sync";
import { activityService } from "@/services/ipit/activity";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/features/ipit/dashboard/format";
import { SyncBadge } from "./badges";
import { getActivityLocal } from "./localStore";

const base = "/ipit/dashboard/laporan";

/** Draf lokal di perangkat ini. BUKAN laporan server: tidak muncul di daftar laporan sampai terkirim dan diterima server. */
export function DraftsPanel({ onSynced }: { onSynced?: () => void }) {
  const [drafts, setDrafts] = useState<ActivityDraft[] | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState<ActivityDraft | null>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    const { store, persistent: p } = getActivityLocal();
    let list: ActivityDraft[]; try { list = await store.list(); } catch { list = []; }
    setPersistent(p); setDrafts(list);
  }, []);
  useEffect(() => { // pemuatan awal: setState hanya di callback promise, dibatalkan saat unmount
    let live = true; const { store, persistent: p } = getActivityLocal();
    store.list().catch((): ActivityDraft[] => []).then((list) => { if (live) { setPersistent(p); setDrafts(list); } });
    return () => { live = false; };
  }, []);

  async function retry(d: ActivityDraft) {
    setBusy(d.draftId);
    const out = await syncDraft(d.draftId, getActivityLocal().store, activityService);
    setBusy(null);
    if (out.kind === "synced") { toast.push("Laporan terkirim."); onSynced?.(); }
    else if (out.kind === "invalid") toast.push("Draf belum lengkap. Buka draf untuk melengkapi isian.");
    else toast.push(out.message);
    await load();
  }
  async function remove() {
    if (!del) return;
    await getActivityLocal().store.delete(del.draftId);
    setDel(null); toast.push("Draf dihapus dari perangkat ini."); await load();
  }
  if (!drafts || drafts.length === 0) return null;
  return (
    <section aria-labelledby="drafts-h" className="rounded-xl border border-[#d9c98a] bg-[#fbf7e6] p-4" data-testid="drafts-panel">
      <h2 id="drafts-h" className="font-display text-base font-bold text-[#5c4d0e]">Draf di perangkat ini ({drafts.length})</h2>
      <p className="mt-1 text-xs text-[#5c4d0e]">Draf hanya tersimpan di perangkat ini dan belum menjadi laporan di server. {persistent ? "Pengiriman hanya berjalan saat halaman ini terbuka." : "Penyimpanan permanen browser tidak tersedia: draf hilang saat halaman dimuat ulang."}</p>
      <ul className="mt-3 space-y-2">
        {drafts.map((d) => (
          <li key={d.draftId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-sm" data-testid="draft-row">
            <span className="min-w-0">
              <span className="block font-semibold">{d.values.title.trim() || "(tanpa judul)"}</span>
              <span className="block text-xs text-muted">{d.values.farmerName || "Petani belum dipilih"} · {d.values.type ? typeLabel(d.values.type) : "tipe belum dipilih"} · diubah {formatDateTime(d.updatedAt)}</span>
              {d.sync.lastError && <span className="block text-xs text-[#7d2217]">{d.sync.lastError}</span>}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <SyncBadge state={d.sync.state} />
              <Link href={`${base}/tambah?draft=${encodeURIComponent(d.draftId)}`} className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist">Lanjutkan<span className="sr-only"> {d.values.title}</span></Link>
              {(d.sync.state === "error" || d.sync.state === "pending") && d.sync.retryable && (
                <button type="button" disabled={busy === d.draftId} onClick={() => void retry(d)} className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist disabled:opacity-60">{busy === d.draftId ? "Mengirim…" : "Kirim ulang"}</button>
              )}
              <button type="button" onClick={() => setDel(d)} className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-[#a1301f] hover:bg-mist">Hapus<span className="sr-only"> draf {d.values.title}</span></button>
            </span>
          </li>
        ))}
      </ul>
      <Dialog open={del !== null} onClose={() => setDel(null)} title="Hapus draf dari perangkat ini?" description="Draf dan dokumentasinya di perangkat ini akan dihapus dan tidak dapat dipulihkan.">
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setDel(null)} className="rounded-full border border-[#7d8d82] px-5 py-2.5 text-sm font-semibold">Batal</button>
          <button type="button" onClick={() => void remove()} className="rounded-full bg-[#a1301f] px-5 py-2.5 text-sm font-semibold text-white">Ya, hapus draf</button>
        </div>
      </Dialog>
    </section>
  );
}
