import { loadConfig, type Config } from "./config";
import { migrate, openDb } from "./db";
import { backfillMembers } from "./membership";
import { createFileStore } from "./storage-s3";
import { OpenAiProvider, type AiProvider } from "./ai/provider";
import type { Deps } from "./types";

/** Merakit dependensi dari konfigurasi. Provider 'fake' hanya dapat disuntikkan lewat kode (tes), tidak dari env. */
export function createDeps(cfg: Config = loadConfig(), overrides: Partial<Deps> = {}): Deps {
  const db = overrides.db ?? openDb(cfg.databasePath);
  migrate(db);
  backfillMembers(db, new Date()); // KTA untuk akun lama (idempoten)
  let provider: AiProvider | null = overrides.provider ?? null;
  if (!overrides.provider) {
    // AI selalu tersedia (keputusan pemilik 2026-12-06): alamat API/kunci/model per kanal diatur Super Admin di aplikasi; AI_PROVIDER=none hanya berarti tanpa cadangan env.
    if (cfg.ai.provider === "openai" || cfg.ai.provider === "none") provider = new OpenAiProvider(cfg.ai);
    else if (cfg.ai.provider === "fake") throw new Error("AI_PROVIDER=fake hanya untuk tes dan harus disuntikkan lewat kode.");
  }
  // Berkas bukti SELALU dienkripsi at-rest di backend (disk lokal ATAU object storage S3 hanya menerima ciphertext).
  // Berkas lama tak terenkripsi dibaca hanya bila ALLOW_PLAINTEXT_FILES=true (masa migrasi; jalankan keys:rotate).
  const store = overrides.store ?? createFileStore(cfg, { allowPlaintextRead: process.env.ALLOW_PLAINTEXT_FILES === "true" && cfg.env !== "production" });
  return { db, cfg, store, now: overrides.now ?? (() => new Date()), provider };
}
