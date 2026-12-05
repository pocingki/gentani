import { newIdempotencyKey } from "@/features/ipit/farmers/idempotency";
import type { ActivityService } from "@/services/ipit/activity/activity.service";
import { isRetryable } from "@/services/ipit/activity/activity.service";
import { diffReport } from "../payload";
import type { ActivityReport, ActivityMutationResult } from "../types";
import { buildActivityInput, validateActivityAll } from "../validation";
import type { ActivityDraft, ActivityLocalStore } from "./types";

/**
 * Sinkronisasi draf lokal → server: buat (draf server, Idempotency-Key) → unggah dokumentasi (idempoten per id) → kirim (Idempotency-Key terpisah).
 * Setiap langkah disimpan ke penyimpanan lokal sehingga percobaan ulang MELANJUTKAN, tidak mengulang dari awal dan tidak membuat laporan ganda.
 *
 * BATASAN: berjalan hanya selama halaman terbuka dan pengguna menekan kirim/kirim ulang. TIDAK ada service worker atau background sync;
 * menutup browser menghentikan proses. Draf tetap aman di perangkat dan dapat dikirim ulang saat dibuka lagi.
 */
export type SyncOutcome =
  | { kind: "synced"; report: ActivityReport }
  | { kind: "invalid"; fieldErrors: Record<string, string> }
  | { kind: "failed"; draft: ActivityDraft; message: string; retryable: boolean; conflict: boolean };

export const signatureOf = (d: ActivityDraft) => JSON.stringify([buildActivityInput(d.values), d.attachments.map((a) => a.id)]);

const inflight = new Map<string, Promise<SyncOutcome>>();
/**
 * Satu sinkronisasi aktif per draf: panggilan serentak (klik ganda, efek ganda) berbagi hasil yang sama.
 * Antar-tab memakai Web Locks bila browser mendukung; bila tidak, server tetap melindungi lewat Idempotency-Key, tetapi dua tab bersamaan dapat membuat dua laporan (ditandai "laporan duplikat" untuk reviewer).
 */
export function syncDraft(draftId: string, store: ActivityLocalStore, service: ActivityService, now: () => Date = () => new Date()): Promise<SyncOutcome> {
  const cur = inflight.get(draftId); if (cur) return cur;
  const run = () => syncDraftOnce(draftId, store, service, now);
  const locks = (globalThis as { navigator?: { locks?: { request<T>(n: string, cb: () => Promise<T>): Promise<T> } } }).navigator?.locks;
  const p = (locks ? locks.request(`ipit-activity-sync:${draftId}`, run) : run()).finally(() => inflight.delete(draftId));
  inflight.set(draftId, p); return p;
}

async function syncDraftOnce(draftId: string, store: ActivityLocalStore, service: ActivityService, now: () => Date): Promise<SyncOutcome> {
  const loaded = await store.get(draftId);
  if (!loaded) return { kind: "failed", draft: null as unknown as ActivityDraft, message: "Draf lokal tidak ditemukan.", retryable: false, conflict: false };
  let d = loaded;
  const errs = validateActivityAll(d.values, d.attachments.length, now());
  if (Object.keys(errs).length) return { kind: "invalid", fieldErrors: errs };

  const input = buildActivityInput(d.values);
  const sig = signatureOf(d);
  if (d.sync.signature !== sig) {
    // Isi berubah sejak percobaan terakhir: kunci baru bila belum ada laporan server; bila sudah ada, perbarui draf server di langkah berikut.
    d.sync = { ...d.sync, idempotencyKey: d.sync.reportId ? d.sync.idempotencyKey : newIdempotencyKey(), signature: sig };
  }
  if (!d.sync.idempotencyKey) d.sync.idempotencyKey = newIdempotencyKey();
  const key = d.sync.idempotencyKey!;
  const save = async (patch: Partial<ActivityDraft["sync"]>) => { d = { ...d, updatedAt: now().toISOString(), sync: { ...d.sync, ...patch } }; await store.put(d); };
  const fail = async (r: ActivityMutationResult<unknown>): Promise<SyncOutcome> => {
    const conflict = r.kind === "rejected" && r.code === "VERSION_CONFLICT";
    const message =
      r.kind === "invalid" ? r.message : r.kind === "rejected" ? r.message : r.kind === "unauthenticated" ? "Sesi Anda telah berakhir. Login kembali lalu kirim ulang; draf tetap aman di perangkat."
        : r.kind === "forbidden" ? "Akun Anda tidak berhak mengirim laporan ini." : r.kind === "error" ? r.message : "Gagal.";
    const retryable = r.kind === "error" || r.kind === "unauthenticated";
    await save({ state: conflict ? "conflict" : "error", lastError: message, retryable, serverVersion: r.kind === "rejected" ? r.serverVersion ?? null : d.sync.serverVersion });
    return { kind: "failed", draft: d, message, retryable, conflict };
  };

  await save({ state: "syncing", attempts: d.sync.attempts + 1, lastAttemptAt: now().toISOString(), lastError: null, signature: sig });

  // 1) buat draf di server (idempoten)
  let report: ActivityReport | null = null;
  if (!d.sync.reportId) {
    const r = await service.create({ ...input, submit: false }, key);
    if (r.kind !== "ok") return fail(r);
    report = r.data;
    await save({ reportId: r.data.id, reportVersion: r.data.version });
  } else if (!d.sync.submitted) {
    // laporan server sudah ada: samakan isinya dengan draf lokal bila berubah
    const cur = await service.get(d.sync.reportId);
    if (cur.kind !== "ok") return fail({ kind: "error", message: cur.kind === "error" ? cur.message : "Laporan server tidak dapat dimuat." });
    report = cur.data;
    const { changes } = diffReport(cur.data, d.values);
    if (Object.keys(changes).length) {
      const r = await service.update(report.id, { changes, expectedVersion: cur.data.version });
      if (r.kind !== "ok") return fail(r);
      report = r.data;
    }
    await save({ reportVersion: report.version });
  }
  const reportId = d.sync.reportId!;

  // 2) unggah dokumentasi yang belum terunggah
  for (const a of d.attachments) {
    if (d.sync.uploaded.includes(a.id)) continue;
    const r = await service.uploadAttachment(reportId, { id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, blob: a.blob, capture: a.capture });
    if (r.kind !== "ok") return fail(r);
    report = r.data;
    await save({ uploaded: [...d.sync.uploaded, a.id], reportVersion: r.data.version });
  }

  // 3) kirim
  if (!d.sync.submitted) {
    const version = report?.version ?? d.sync.reportVersion ?? 1;
    const r = await service.submit(reportId, { expectedVersion: version }, `${key}:submit`);
    if (r.kind !== "ok") return fail(r);
    await save({ submitted: true, state: "synced", reportVersion: r.data.version });
    await store.delete(d.draftId);
    return { kind: "synced", report: r.data };
  }
  const fin = await service.get(reportId);
  if (fin.kind !== "ok") return fail({ kind: "error", message: "Laporan terkirim tetapi data terbaru tidak dapat dimuat." });
  await store.delete(d.draftId);
  return { kind: "synced", report: fin.data };
}
export { isRetryable };
