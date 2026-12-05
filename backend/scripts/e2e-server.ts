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
// Fixture uji: Super Admin KEDUA (Pilot Terkendali hanya Super Admin; verifikasi pihak kedua wajib akun berbeda).
const sa2 = spawnSync(process.execPath, ["--import", "tsx", "src/seed.ts"], { cwd: root, stdio: "inherit", env: { ...process.env, SEED_ADMIN_EMAIL: "admin-2@demo.ipit.local", SEED_ADMIN_NAME: "Super Admin Dua (uji)" } });
if (sa2.status !== 0) { console.error("seed Super Admin kedua gagal"); process.exit(sa2.status ?? 1); }
await import("../src/server");
