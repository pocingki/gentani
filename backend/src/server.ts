import { loadConfig } from "./config";
import { createDeps } from "./bootstrap";
import { lifecycle, startHttp } from "./app";
import { aiAvailability } from "./ai/queue";
import { log } from "./log";
import { pendingRegistrationChecks, settleRegistrationChecks } from "./registrations";

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
let cfg: ReturnType<typeof loadConfig>;
try { cfg = loadConfig(); } catch (e) {
  // Konfigurasi salah → gagal-cepat dengan pesan jelas (tanpa nilai rahasia; pesan config tidak pernah memuat nilai).
  log("error", "config-invalid", { message: (e as Error).message }); process.exit(78); // EX_CONFIG: orkestrator tidak perlu restart berulang
}
const d = createDeps(cfg);
const { server, stopWorker } = startHttp(d);
// Batas waktu eksplisit (tahan koneksi lambat/slowloris); nilai bawaan Node terlalu longgar.
server.headersTimeout = 20_000; server.requestTimeout = 120_000; server.keepAliveTimeout = 5_000; server.maxHeadersCount = 100;
const ai = aiAvailability(d, "report");
log("info", "ipit-backend", { msg: "mulai", port: cfg.port, host: process.env.HOST || "*", env: cfg.env, storage: "local-filesystem", release: process.env.IPIT_RELEASE || null, node: process.version });
log("info", "ipit-backend", { msg: "AI", available: ai.available, provider: cfg.ai.provider, reason: ai.available ? null : `${ai.reason} (laporan masuk antrean tinjauan manual)` });
if (cfg.ephemeralDataKey) log("warn", "ipit-backend", { msg: "DATA_ENC_KEYS kosong → kunci data sementara per proses; berkas bukti TIDAK terbaca setelah restart. Isi DATA_ENC_KEYS (lihat .env.example)." });
log("info", "ipit-backend", { msg: "konfigurasi", activeKid: cfg.keyring.activeKid, consentRequired: cfg.consent.required, anchor: cfg.anchor.intervalMin > 0 ? `tiap ${cfg.anchor.intervalMin} menit` : "manual/cron", emergencyStopConfigured: !!cfg.emergencyStopFile, mfaRequired: cfg.mfa.required });
if (cfg.env !== "production" && cfg.corsOrigins.length === 0) log("info", "ipit-backend", { msg: "CORS_ORIGINS kosong: hanya same-origin. Isi CORS_ORIGINS untuk frontend terpisah." });

// Graceful shutdown: (1) /ipit/ready → 503 (draining) agar proxy/pemantau berhenti mengirim trafik baru; (2) tunggu SHUTDOWN_DRAIN_MS;
// (3) hentikan worker AI & penjadwal jangkar, tutup server (permintaan berjalan diselesaikan); (4) checkpoint WAL & tutup DB.
// Batas paksa SHUTDOWN_TIMEOUT_MS. Docker: stop_grace_period harus > drain + timeout.
const drainMs = num(process.env.SHUTDOWN_DRAIN_MS, cfg.env === "production" ? 3000 : 0);
const timeoutMs = num(process.env.SHUTDOWN_TIMEOUT_MS, 15_000);
let stopping = false;
const stop = (why: string) => {
  if (stopping) return; stopping = true; lifecycle.draining = true;
  log("info", "shutdown", { msg: "berhenti dengan rapi", signal: why, drainMs, timeoutMs });
  const force = setTimeout(() => { log("error", "shutdown", { msg: "paksa berhenti (koneksi belum selesai)" }); process.exit(1); }, drainMs + timeoutMs); force.unref();
  setTimeout(() => {
    stopWorker(); server.closeIdleConnections?.();
    server.close(async () => {
      // Pemeriksaan pendaftaran di latar belakang diselesaikan dulu (masih dalam batas paksa) sebelum DB ditutup.
      const pending = pendingRegistrationChecks();
      if (pending) { const done = await settleRegistrationChecks(timeoutMs); log(done ? "info" : "warn", "shutdown", { msg: done ? "pemeriksaan pendaftaran selesai" : "pemeriksaan pendaftaran belum selesai (admin dapat menjalankan Periksa ulang)", pending }); }
      try { d.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); } catch { /* DB sibuk/tertutup: WAL tetap aman dibaca saat start berikutnya */ }
      try { d.db.close(); } catch { /* sudah tertutup */ }
      log("info", "shutdown", { msg: "selesai" }); process.exit(0);
    });
  }, drainMs);
};
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => stop(sig));
// Windows tidak mengirim SIGTERM yang dapat ditangkap; manajer proses (mis. PM2) mengirim pesan IPC "shutdown".
process.on("message", (m) => { if (m === "shutdown") stop("IPC shutdown"); });
process.on("unhandledRejection", (e) => log("error", "server-error", { name: "UnhandledRejection", message: e instanceof Error ? e.message : String(e) }));
