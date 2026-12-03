import type { DraftRecord, LandLocalStore, QueueEntry } from "./types";

/** Penyimpanan di memori (uji, atau cadangan bila IndexedDB tidak tersedia; TIDAK bertahan saat halaman dimuat ulang). */
export function createMemoryStore(): LandLocalStore {
  const drafts = new Map<string, DraftRecord>();
  const queue = new Map<string, QueueEntry>();
  const clone = <T,>(x: T): T => structuredClone(x);
  return {
    async putDraft(d) { drafts.set(d.draftId, clone(d)); },
    async getDraft(id) { const d = drafts.get(id); return d ? clone(d) : null; },
    async getDraftForParcel(pid) {
      const l = [...drafts.values()].filter((d) => d.parcelId === pid).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return l ? clone(l) : null;
    },
    async deleteDraft(id) { drafts.delete(id); },
    async putQueue(e) { queue.set(e.draftId, clone(e)); },
    async getQueue(id) { const e = queue.get(id); return e ? clone(e) : null; },
    async listQueue() { return [...queue.values()].map(clone).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)); },
    async deleteQueue(id) { queue.delete(id); },
    async clearAll() { drafts.clear(); queue.clear(); },
  };
}

const DB_NAME = "gentani-ipit-land";
const DB_VERSION = 1;

const wrap = <T,>(req: IDBRequest<T>) => new Promise<T>((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export const isIndexedDbAvailable = () => typeof indexedDB !== "undefined" && indexedDB !== null;

/**
 * IndexedDB untuk draf survei, foto (Blob), dan antrean sinkronisasi. Data ini sensitif (lokasi lahan, foto lapangan):
 * hanya ada di perangkat, dihapus setelah sinkronisasi berhasil, dan dapat dihapus manual (`clearAll`).
 * Gunakan perangkat pribadi; pada perangkat bersama hapus data lokal setelah selesai.
 */
export function createIndexedDbStore(): LandLocalStore {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = () => (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const d = open.result;
      const drafts = d.createObjectStore("drafts", { keyPath: "draftId" });
      drafts.createIndex("parcelId", "parcelId");
      d.createObjectStore("queue", { keyPath: "draftId" });
    };
    open.onsuccess = () => res(open.result);
    open.onerror = () => rej(open.error);
  }));
  const store = async (name: "drafts" | "queue", mode: IDBTransactionMode) => {
    const tx = (await db()).transaction(name, mode);
    return { s: tx.objectStore(name), tx };
  };
  return {
    async putDraft(d) { const { s, tx } = await store("drafts", "readwrite"); s.put(d); await done(tx); },
    async getDraft(id) { const { s } = await store("drafts", "readonly"); return ((await wrap(s.get(id))) as DraftRecord | undefined) ?? null; },
    async getDraftForParcel(pid) {
      const { s } = await store("drafts", "readonly");
      const all = (await wrap(s.index("parcelId").getAll(pid))) as DraftRecord[];
      return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
    },
    async deleteDraft(id) { const { s, tx } = await store("drafts", "readwrite"); s.delete(id); await done(tx); },
    async putQueue(e) { const { s, tx } = await store("queue", "readwrite"); s.put(e); await done(tx); },
    async getQueue(id) { const { s } = await store("queue", "readonly"); return ((await wrap(s.get(id))) as QueueEntry | undefined) ?? null; },
    async listQueue() {
      const { s } = await store("queue", "readonly");
      return ((await wrap(s.getAll())) as QueueEntry[]).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    },
    async deleteQueue(id) { const { s, tx } = await store("queue", "readwrite"); s.delete(id); await done(tx); },
    async clearAll() {
      const d = await db();
      const tx = d.transaction(["drafts", "queue"], "readwrite");
      tx.objectStore("drafts").clear();
      tx.objectStore("queue").clear();
      await done(tx);
    },
  };
}

/** IndexedDB bila ada; bila tidak, memori (dengan `persistent=false` agar UI memberi peringatan). */
export function createLocalStore(): { store: LandLocalStore; persistent: boolean } {
  return isIndexedDbAvailable() ? { store: createIndexedDbStore(), persistent: true } : { store: createMemoryStore(), persistent: false };
}
