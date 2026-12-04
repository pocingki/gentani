import { isIndexedDbAvailable } from "@/features/ipit/land/offline/draft-store";
import { newIdempotencyKey } from "@/features/ipit/farmers/idempotency";
import type { ActivityFormValues } from "../types";
import type { ActivityDraft, ActivityLocalStore } from "./types";

export const newDraftId = () => `local-${newIdempotencyKey()}`;
export const freshSync = (): ActivityDraft["sync"] => ({
  state: "local", idempotencyKey: null, signature: null, reportId: null, reportVersion: null, uploaded: [], submitted: false, attempts: 0, lastError: null, retryable: true, serverVersion: null, lastAttemptAt: null,
});
export function newDraft(values: ActivityFormValues, now: Date = new Date()): ActivityDraft {
  const t = now.toISOString();
  return { draftId: newDraftId(), values, attachments: [], step: 0, createdAt: t, updatedAt: t, sync: freshSync() };
}

/** Penyimpanan memori (uji, atau cadangan bila IndexedDB tidak tersedia; TIDAK bertahan saat halaman dimuat ulang). */
export function createMemoryActivityStore(): ActivityLocalStore {
  const m = new Map<string, ActivityDraft>();
  const c = <T,>(x: T): T => structuredClone(x);
  return {
    async put(d) { m.set(d.draftId, c(d)); },
    async get(id) { const d = m.get(id); return d ? c(d) : null; },
    async list() { return [...m.values()].map(c).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
    async delete(id) { m.delete(id); },
    async clearAll() { m.clear(); },
  };
}

const DB_NAME = "gentani-ipit-activity";
const wrap = <T,>(req: IDBRequest<T>) => new Promise<T>((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

/** IndexedDB untuk draf aktivitas dan berkas dokumentasi (Blob). Data sensitif (data petani, foto lapangan): hanya di perangkat ini; gunakan perangkat pribadi. */
export function createIndexedDbActivityStore(): ActivityLocalStore {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = () => (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore("drafts", { keyPath: "draftId" }); };
    open.onsuccess = () => res(open.result);
    open.onerror = () => rej(open.error);
  }));
  const st = async (mode: IDBTransactionMode) => { const tx = (await db()).transaction("drafts", mode); return { s: tx.objectStore("drafts"), tx }; };
  return {
    async put(d) { const { s, tx } = await st("readwrite"); s.put(d); await done(tx); },
    async get(id) { const { s } = await st("readonly"); return ((await wrap(s.get(id))) as ActivityDraft | undefined) ?? null; },
    async list() { const { s } = await st("readonly"); return ((await wrap(s.getAll())) as ActivityDraft[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
    async delete(id) { const { s, tx } = await st("readwrite"); s.delete(id); await done(tx); },
    async clearAll() { const { s, tx } = await st("readwrite"); s.clear(); await done(tx); },
  };
}

/** IndexedDB bila ada; bila tidak, memori (`persistent=false` agar UI memberi peringatan). */
export function createActivityLocalStore(): { store: ActivityLocalStore; persistent: boolean } {
  return isIndexedDbAvailable() ? { store: createIndexedDbActivityStore(), persistent: true } : { store: createMemoryActivityStore(), persistent: false };
}
