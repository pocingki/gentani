import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type Db = DatabaseSync;
const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, "..", "migrations");

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // secure_delete: halaman yang dibebaskan ditimpa nol (mengurangi sisa data terhapus di berkas DB; TIDAK menjangkau salinan WAL lama, backup, atau sektor fisik SSD).
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
  return db;
}

/** Menjalankan migrasi berurutan yang belum tercatat. Idempoten. */
export function migrate(db: Db, dir: string = MIGRATIONS_DIR): string[] {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const done = new Set((db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((r) => r.name));
  const applied: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql") && !x.endsWith(".down.sql")).sort()) {
    if (done.has(f)) continue;
    db.exec("BEGIN");
    try { db.exec(readFileSync(join(dir, f), "utf8")); db.prepare("INSERT INTO schema_migrations(name, applied_at) VALUES (?, ?)").run(f, new Date().toISOString()); db.exec("COMMIT"); applied.push(f); }
    catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return applied;
}

/**
 * Membatalkan `steps` migrasi terakhir memakai berkas `<nama>.down.sql` (tiap migrasi wajib punya pasangan down).
 * DESTRUKTIF (menghapus tabel/data): hanya dipanggil eksplisit, dan CLI mewajibkan konfirmasi. Backup dahulu.
 */
export function migrateDown(db: Db, steps = 1, dir: string = MIGRATIONS_DIR): string[] {
  const done = (db.prepare("SELECT name FROM schema_migrations ORDER BY name DESC").all() as { name: string }[]).map((r) => r.name).slice(0, steps);
  const reverted: string[] = [];
  for (const f of done) {
    const down = join(dir, f.replace(/\.sql$/, ".down.sql"));
    let sql: string; try { sql = readFileSync(down, "utf8"); } catch { throw new Error(`Berkas rollback tidak ada: ${down}`); }
    db.exec("PRAGMA foreign_keys = OFF"); db.exec("BEGIN");
    try { db.exec(sql); db.prepare("DELETE FROM schema_migrations WHERE name = ?").run(f); db.exec("COMMIT"); reverted.push(f); }
    catch (e) { db.exec("ROLLBACK"); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
  }
  return reverted;
}

let depth = 0;
/** Transaksi bersarang aman (SAVEPOINT). */
export function tx<T>(db: Db, fn: () => T): T {
  const sp = `sp${depth++}`;
  db.exec(depth === 1 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
  try { const r = fn(); db.exec(depth === 1 ? "COMMIT" : `RELEASE ${sp}`); depth--; return r; }
  catch (e) { db.exec(depth === 1 ? "ROLLBACK" : `ROLLBACK TO ${sp}`); depth--; throw e; }
}
export const q = {
  one: <T>(db: Db, sql: string, ...p: unknown[]) => (db.prepare(sql).get(...(p as never[])) as T | undefined) ?? null,
  all: <T>(db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).all(...(p as never[])) as T[],
  run: (db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[])),
};
