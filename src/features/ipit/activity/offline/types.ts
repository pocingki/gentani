import type { ActivityFormValues } from "../types";

/**
 * Draf aktivitas LOKAL. Ini bukan laporan server: hanya ada di perangkat ini (IndexedDB) sampai dikirim dan diterima server.
 * Berkas dokumentasi disimpan sebagai Blob di IndexedDB (bukan localStorage) dan dihapus setelah sinkronisasi berhasil.
 */
/** Titik & waktu pengambilan foto dari kamera aplikasi (wajib untuk foto laporan). */
export type CaptureInfo = { lat: number; lng: number; accuracyM: number | null; capturedAt: string };
export type LocalAttachment = { id: string; fileName: string; mimeType: string; sizeBytes: number; blob: Blob; addedAt: string; capture?: CaptureInfo };

export type DraftSyncState = "local" | "pending" | "syncing" | "error" | "conflict" | "synced";
export type DraftSync = {
  state: DraftSyncState;
  /** Kunci idempotensi: tetap sama untuk percobaan ulang isi yang sama. */
  idempotencyKey: string | null;
  signature: string | null;
  /** Diisi setelah server menerima pembuatan (laporan server berstatus draf). */
  reportId: string | null;
  reportVersion: number | null;
  /** id lampiran yang sudah berhasil diunggah (agar retry tidak mengunggah ulang). */
  uploaded: string[];
  submitted: boolean;
  attempts: number;
  lastError: string | null;
  /** false = mengulang tanpa mengubah data tidak berguna (validasi/penolakan). */
  retryable: boolean;
  serverVersion: number | null;
  lastAttemptAt: string | null;
};

export type ActivityDraft = {
  /** ID stabil; tidak pernah berubah selama draf hidup. Awalan "local-" menandakan bukan ID server. */
  draftId: string;
  values: ActivityFormValues;
  attachments: LocalAttachment[];
  step: number;
  createdAt: string;
  updatedAt: string;
  sync: DraftSync;
};

export interface ActivityLocalStore {
  put(d: ActivityDraft): Promise<void>;
  get(draftId: string): Promise<ActivityDraft | null>;
  list(): Promise<ActivityDraft[]>;
  delete(draftId: string): Promise<void>;
  clearAll(): Promise<void>;
}
