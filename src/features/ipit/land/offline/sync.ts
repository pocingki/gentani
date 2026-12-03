import { newIdempotencyKey } from "../../farmers/idempotency";
import type { LandMutationResult, SurveySubmitInput } from "../types";
import type { DraftRecord, LandLocalStore, LocalPhoto, QueueEntry } from "./types";

/**
 * Mesin sinkronisasi survei offline-first.
 *
 *  - `enqueue` menyimpan entri ke penyimpanan lokal SEBELUM apa pun dikirim (titik GPS tidak hilang bila jaringan putus).
 *  - Kunci idempotensi dipersist di entri dan dipakai ulang pada percobaan ulang yang isinya sama; berganti hanya bila
 *    isi payload berubah (pengguna mengedit). Server wajib mendeduplikasi berdasarkan Idempotency-Key.
 *  - Pengiriman survei dan unggah foto dipisah: setelah survei diterima (`submitted`), percobaan ulang TIDAK mengirim ulang survei.
 *  - Konflik (geometri server berubah sejak draf dibuat) tidak pernah menimpa diam-diam: entri berhenti di `conflict`
 *    sampai pengguna memilih `rebase` (tinjau lalu kirim ulang berdasar revisi terbaru) atau `discard` (buang eksplisit).
 *  - `syncAll` diserialkan: panggilan bersamaan berbagi satu proses (tanpa pengiriman ganda).
 */
export type SubmitFn = (payload: SurveySubmitInput, idempotencyKey: string) => Promise<LandMutationResult<unknown>>;
export type UploadFn = (parcelId: string, photo: LocalPhoto) => Promise<LandMutationResult<null>>;

type Deps = { store: LandLocalStore; submit: SubmitFn; upload: UploadFn; newKey?: () => string; now?: () => Date };

export const payloadSignature = (p: SurveySubmitInput) =>
  JSON.stringify({ d: p.draftId, b: p.baseRevision, g: p.geometry, r: p.reason, l: p.lowAccuracyAcknowledged, p: p.photos.map((x) => x.id) });

export function buildSubmitPayload(d: DraftRecord, geometry: SurveySubmitInput["geometry"], areaM2: number, centroid: SurveySubmitInput["centroid"], now: Date): SurveySubmitInput {
  return {
    draftId: d.draftId, baseRevision: d.baseRevision, geometry, vertices: d.vertices, areaM2, centroid,
    surveyedAt: now.toISOString(), method: "gps-keliling", lowAccuracyAcknowledged: d.lowAccuracyAcknowledged, reason: d.reason,
    photos: d.photos.map(({ blob: _b, uploadStatus: _u, ...meta }) => { void _b; void _u; return meta; }),
  };
}

export function createSyncEngine({ store, submit, upload, newKey = newIdempotencyKey, now = () => new Date() }: Deps) {
  let running: Promise<QueueEntry[]> | null = null;

  async function enqueue(draft: DraftRecord, payload: SurveySubmitInput): Promise<QueueEntry> {
    const sig = payloadSignature(payload);
    const prev = await store.getQueue(draft.draftId);
    const reuse = prev && prev.signature === sig && prev.state !== "synced";
    const entry: QueueEntry = {
      draftId: draft.draftId, parcelId: draft.parcelId,
      idempotencyKey: reuse ? prev.idempotencyKey : newKey(),
      signature: sig, payload,
      photos: draft.photos.map((p) => ({ ...p, uploadStatus: reuse ? prev.photos.find((x) => x.id === p.id)?.uploadStatus ?? p.uploadStatus : p.uploadStatus })),
      submitted: reuse ? prev.submitted : false,
      state: "pending", attempts: reuse ? prev.attempts : 0, lastError: null, retryable: true, serverRevision: null,
      queuedAt: reuse ? prev.queuedAt : now().toISOString(),
    };
    await store.putQueue(entry);
    return entry;
  }

  async function syncOne(draftId: string): Promise<QueueEntry | null> {
    const e = await store.getQueue(draftId);
    if (!e || e.state === "synced" || e.state === "conflict") return e;
    e.state = "syncing"; e.attempts += 1; e.lastError = null;
    await store.putQueue(e);

    const fail = async (message: string, retryable: boolean, state: QueueEntry["state"] = "error", serverRevision: number | null = null) => {
      e.state = state; e.lastError = message; e.retryable = retryable; e.serverRevision = serverRevision;
      await store.putQueue(e);
      return e;
    };

    if (!e.submitted) {
      const r = await submit(e.payload, e.idempotencyKey);
      if (r.kind === "ok") { e.submitted = true; await store.putQueue(e); }
      else if (r.kind === "rejected" && r.code === "GEOMETRY_CONFLICT")
        return fail("Geometri lahan di server telah berubah sejak draf ini dibuat. Tinjau perubahan sebelum mengirim.", false, "conflict", r.serverRevision ?? null);
      else if (r.kind === "rejected") return fail(r.message, false);
      else if (r.kind === "invalid") return fail(r.message, false);
      else if (r.kind === "forbidden") return fail("Akun Anda tidak berhak mengirim survei untuk lahan ini.", false);
      else if (r.kind === "unauthenticated") return fail("Sesi Anda telah berakhir. Login kembali, lalu coba sinkronkan lagi. Data lokal tetap aman.", true);
      else return fail(r.message, true);
    }

    let failed = 0;
    for (const p of e.photos) {
      if (p.uploadStatus === "terunggah") continue;
      p.uploadStatus = "mengunggah"; await store.putQueue(e);
      const u = await upload(e.parcelId, p);
      p.uploadStatus = u.kind === "ok" ? "terunggah" : "gagal";
      if (u.kind !== "ok") failed++;
      await store.putQueue(e);
    }
    if (failed > 0) return fail(`Survei sudah diterima server, tetapi ${failed} foto belum terunggah. Coba lagi.`, true);

    e.state = "synced";
    await store.deleteQueue(e.draftId);
    await store.deleteDraft(e.draftId); // data lokal dihapus setelah sinkronisasi berhasil
    return e;
  }

  function syncAll(): Promise<QueueEntry[]> {
    if (running) return running;
    running = (async () => {
      try {
        const out: QueueEntry[] = [];
        for (const e of await store.listQueue()) {
          if (e.state === "conflict" || (e.state === "error" && !e.retryable)) { out.push(e); continue; }
          const r = await syncOne(e.draftId);
          if (r) out.push(r);
        }
        return out;
      } finally { running = null; }
    })();
    return running;
  }

  /** Penyelesaian konflik eksplisit oleh pengguna. */
  async function resolveConflict(draftId: string, choice: "rebase" | "discard", newBaseRevision?: number): Promise<QueueEntry | null> {
    const e = await store.getQueue(draftId);
    if (!e) return null;
    if (choice === "discard") { await store.deleteQueue(draftId); await store.deleteDraft(draftId); return null; }
    if (typeof newBaseRevision !== "number") throw new Error("rebase membutuhkan revisi dasar baru");
    const payload = { ...e.payload, baseRevision: newBaseRevision };
    const d = await store.getDraft(draftId);
    if (d) await store.putDraft({ ...d, baseRevision: newBaseRevision, updatedAt: now().toISOString() });
    const next: QueueEntry = { ...e, payload, signature: payloadSignature(payload), idempotencyKey: newKey(), submitted: false, state: "pending", attempts: 0, lastError: null, retryable: true, serverRevision: null };
    await store.putQueue(next);
    return next;
  }

  return { enqueue, syncOne, syncAll, resolveConflict, pending: async () => (await store.listQueue()).filter((e) => e.state !== "synced") };
}
export type SyncEngine = ReturnType<typeof createSyncEngine>;
