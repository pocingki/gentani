/**
 * Server backend untuk E2E LIVE — PORTABEL (Windows/Linux/macOS): menghapus .e2e, seed data SINTETIS (--demo), lalu menjalankan server.
 * Dipanggil oleh playwright.live.config.ts. Hanya untuk uji lokal; kunci & sandi di config E2E bukan rahasia dan tidak boleh dipakai di lingkungan lain.
 */
import { rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
rmSync(join(root, ".e2e"), { recursive: true, force: true });
const seed = spawnSync(process.execPath, ["--import", "tsx", "src/seed.ts", "--demo"], { cwd: root, stdio: "inherit", env: process.env });
if (seed.status !== 0) { console.error("seed E2E gagal"); process.exit(seed.status ?? 1); }
await import("../src/server");
