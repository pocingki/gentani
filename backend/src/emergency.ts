// Emergency stop (mode hanya-baca) — satu sumber kebenaran untuk HTTP, worker latar belakang, dan CLI.
// Aktif bila berkas EMERGENCY_STOP_FILE ADA. Dicek ulang paling lama tiap 2 detik (dapat diubah operator tanpa restart).
import { existsSync } from "node:fs";

/**
 * Mutasi HTTP yang TETAP diizinkan saat darurat (eksplisit per rute, bukan pola — rute baru otomatis TERBLOKIR):
 * login/token/logout (akses & pencabutan sesi) dan pencarian/cek duplikat yang hanya membaca.
 */
export const EMERGENCY_ALLOWED_MUTATIONS = new Set([
  "POST /ipit/auth/login", "POST /ipit/auth/token", "POST /ipit/auth/logout",
  "POST /ipit/farmers/search", "POST /ipit/land/search", "POST /ipit/business-units/search", "POST /ipit/activity-reports/search",
  "POST /ipit/farmers/duplicate-check",
]);

const cache = new Map<string, { at: number; on: boolean }>();
export function isEmergencyStopped(cfg: { emergencyStopFile: string | null }, maxAgeMs = 2000): boolean {
  const f = cfg.emergencyStopFile; if (!f) return false;
  const t = Date.now(); const c = cache.get(f);
  if (c && t - c.at <= maxAgeMs) return c.on;
  const on = existsSync(f); cache.set(f, { at: t, on }); return on;
}
/** Untuk CLI: selalu baca berkas (tanpa cache). */
export const emergencyStoppedNow = (cfg: { emergencyStopFile: string | null }) => isEmergencyStopped(cfg, -1);
