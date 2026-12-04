import type { Config } from "./config";
import type { Db } from "./db";
import type { FileStore } from "./storage";
import type { AiProvider } from "./ai/provider";

/** Dependensi aplikasi (injeksi agar tes dapat memakai DB memori, penyimpanan memori, jam tetap, dan provider AI palsu). */
export type Deps = { db: Db; cfg: Config; store: FileStore; now: () => Date; provider: AiProvider | null };
