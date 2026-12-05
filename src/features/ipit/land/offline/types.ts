import type { PhotoRecord, SurveySubmitInput, SurveyVertex } from "../types";

/** Foto di antrean lokal. Blob disimpan di IndexedDB (BUKAN localStorage/sessionStorage) dan dihapus setelah sinkronisasi berhasil. */
/** source "camera" = jepretan kamera aplikasi (wajib untuk foto lahan baru; syarat reward pengukuran lahan). */
export type LocalPhoto = Omit<PhotoRecord, "uploadStatus"> & { blob: Blob; uploadStatus: PhotoRecord["uploadStatus"]; source?: "camera" };

export type DraftRecord = {
  draftId: string;
  parcelId: string;
  /** Revisi geometri server saat draft dimulai. */
  baseRevision: number;
  vertices: SurveyVertex[];
  closed: boolean;
  reason: string;
  lowAccuracyAcknowledged: boolean;
  photos: LocalPhoto[];
  createdAt: string;
  updatedAt: string;
};

export type SyncState = "pending" | "syncing" | "error" | "conflict" | "synced";
export type QueueEntry = {
  draftId: string;
  parcelId: string;
  /** Kunci idempotensi: tetap sama untuk percobaan ulang isi yang sama; berganti bila isi berubah. */
  idempotencyKey: string;
  signature: string;
  payload: SurveySubmitInput;
  photos: LocalPhoto[];
  /** true bila pengiriman survei sudah diterima server; percobaan ulang hanya mengunggah foto (tidak mengirim ulang survei). */
  submitted: boolean;
  state: SyncState;
  attempts: number;
  lastError: string | null;
  /** false = tidak ada gunanya mengulang tanpa mengubah data (mis. validasi ditolak). */
  retryable: boolean;
  serverRevision: number | null;
  queuedAt: string;
};

export interface LandLocalStore {
  putDraft(d: DraftRecord): Promise<void>;
  getDraft(draftId: string): Promise<DraftRecord | null>;
  getDraftForParcel(parcelId: string): Promise<DraftRecord | null>;
  deleteDraft(draftId: string): Promise<void>;
  putQueue(e: QueueEntry): Promise<void>;
  getQueue(draftId: string): Promise<QueueEntry | null>;
  listQueue(): Promise<QueueEntry[]>;
  deleteQueue(draftId: string): Promise<void>;
  /** Menghapus SELURUH data lokal (draf, foto, antrean). */
  clearAll(): Promise<void>;
}
