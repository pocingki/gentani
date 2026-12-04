/**
 * Server backend untuk E2E LIVE — PORTABEL (Windows/Linux/macOS): menghapus .e2e, seed data SINTETIS (--demo), lalu menjalankan server.
 * Dipanggil oleh playwright.live.config.ts. Hanya untuk uji lokal; kunci & sandi di config E2E bukan rahasia dan tidak boleh dipakai di lingkungan lain.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
rmSync(join(root, ".e2e"), { recursive: true, force: true });
const seed = spawnSync(process.execPath, ["--import", "tsx", "src/seed.ts", "--demo"], { cwd: root, stdio: "inherit", env: process.env });
if (seed.status !== 0) { console.error("seed E2E gagal"); process.exit(seed.status ?? 1); }
// Penunjukan approver governance SINTETIS lewat jalur resmi operator (CLI + hash surat penunjukan) — untuk uji UI persetujuan & MFA.
// Super Admin (pengusul) sengaja TIDAK ditunjuk. Bukan keputusan pemilik program yang nyata.
mkdirSync(join(root, ".e2e"), { recursive: true }); const sk = join(root, ".e2e", "sk-penunjukan-sintetis.txt"); writeFileSync(sk, "SURAT PENUNJUKAN SINTETIS UNTUK E2E — BUKAN DOKUMEN NYATA");
for (const [email, title] of [["reviewer@demo.ipit.local", "Approver Sintetis 1"], ["admin-provinsi@demo.ipit.local", "Approver Sintetis 2"]]) {
  const g = spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", "approver-grant", "--email", email, "--decisions", "DEC-13", "--title", title, "--appointment-ref", "SK-SINTETIS-E2E", "--appointment-file", sk], { cwd: root, stdio: "inherit", env: { ...process.env, IPIT_OPERATOR: "e2e" } });
  if (g.status !== 0) { console.error("penunjukan approver E2E gagal"); process.exit(g.status ?? 1); }
}
await import("../src/server");
