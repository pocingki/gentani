import { loadConfig, type Config } from "./config";
import { migrate, openDb } from "./db";
import { EncryptedFileStore, LocalFileStore } from "./storage";
import { AnthropicProvider, OpenAiProvider, type AiProvider } from "./ai/provider";
import type { Deps } from "./types";

/** Merakit dependensi dari konfigurasi. Provider 'fake' hanya dapat disuntikkan lewat kode (tes), tidak dari env. */
export function createDeps(cfg: Config = loadConfig(), overrides: Partial<Deps> = {}): Deps {
  const db = overrides.db ?? openDb(cfg.databasePath);
  migrate(db);
  let provider: AiProvider | null = overrides.provider ?? null;
  if (!overrides.provider) {
    if (cfg.ai.provider === "openai") provider = new OpenAiProvider(cfg.ai);
    else if (cfg.ai.provider === "anthropic") provider = new AnthropicProvider(cfg.ai);
    else if (cfg.ai.provider === "fake") throw new Error("AI_PROVIDER=fake hanya untuk tes dan harus disuntikkan lewat kode.");
  }
  // Berkas bukti SELALU dienkripsi at-rest. Berkas lama tak terenkripsi dibaca hanya bila ALLOW_PLAINTEXT_FILES=true (masa migrasi; jalankan keys:rotate).
  const store = overrides.store ?? new EncryptedFileStore(new LocalFileStore(cfg.dataDir), cfg.keyring, { allowPlaintextRead: process.env.ALLOW_PLAINTEXT_FILES === "true" && cfg.env !== "production" });
  return { db, cfg, store, now: overrides.now ?? (() => new Date()), provider };
}
