/**
 * Job pemeriksaan otomatis pendaftaran yang TAHAN CRASH (tabel registration_check_jobs, migrasi 017).
 *
 * - Job dibuat dalam transaksi yang SAMA dengan pendaftaran/perbaikan (enqueueCheckJob) → tidak ada pendaftaran tersimpan tanpa job.
 * - Worker mengambil job dengan UPDATE bersyarat di dalam BEGIN IMMEDIATE (satu penulis SQLite) → dua worker tidak pernah memegang job yang sama.
 * - Sewa (lease) berbatas waktu + perpanjangan berkala (heartbeat). Proses mati (crash/SIGKILL/listrik padam) → sewa habis → job diambil ulang
 *   oleh worker berikutnya, termasuk saat server start lagi (pemulihan otomatis, dicatat di jejak audit). Pendaftaran tetap terlihat di antrean admin.
 * - Hasil diterapkan oleh startRegistrationCheck → applyOutcome, yang memeriksa status & putaran pendaftaran dan sewa job dalam satu transaksi:
 *   hasil lama tidak pernah menimpa putaran baru; job "completed" tidak diproses ulang.
 * - Galat sementara → percobaan ulang terbatas dengan backoff eksponensial. Melewati batas → "failed": admin diberi notifikasi dan dapat
 *   menjalankan "Periksa ulang". Job yang ditinggal proses mati berulang kali (mis. gambar yang membuat proses crash) juga berhenti di "failed".
 * - Shutdown rapi: berhenti mengambil job, menunggu job aktif sampai batas waktu, lalu melepas sewa job yang belum selesai (kembali "pending")
 *   tanpa menulis hasil — DB baru ditutup setelah itu. Graceful shutdown TIDAK melindungi dari SIGKILL/listrik padam; itu tugas sewa + pemulihan.
 */
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { log } from "./log";
import { isEmergencyStopped } from "./emergency";
import { LeaseLost, startRegistrationCheck } from "./registration-checks";
import { notifyReviewers } from "./registrations";

export type JobStatus = "pending" | "processing" | "completed" | "failed" | "superseded";
export type JobRow = { id: string; registration_id: string; revision: number; trigger: "submit" | "resubmit"; status: JobStatus; attempts: number; next_run_at: string;
  lease_owner: string | null; lease_until: string | null; request_key: string | null; check_id: string | null; last_error: string | null; created_at: string; started_at: string | null; finished_at: string | null };

const envNum = (name: string, def: number, min = 0) => { const v = Number(process.env[name]); return process.env[name] && Number.isFinite(v) && v >= min ? v : def; };
export type WorkerOptions = { leaseMs: number; maxAttempts: number; retryBaseMs: number; retryMaxMs: number; concurrency: number; pollMs: number };
/** Nilai bawaan (dapat diubah lewat env; lihat docs/REGISTRATION-CHECK-JOBS.md). Sewa diperpanjang tiap leaseMs/4 selama job berjalan. */
export const workerDefaults = (): WorkerOptions => ({
  leaseMs: envNum("REG_CHECK_LEASE_MS", 120_000, 1000),
  maxAttempts: envNum("REG_CHECK_MAX_ATTEMPTS", 3, 1),
  retryBaseMs: envNum("REG_CHECK_RETRY_BASE_MS", 30_000),
  retryMaxMs: envNum("REG_CHECK_RETRY_MAX_MS", 15 * 60_000),
  concurrency: envNum("REG_CHECK_CONCURRENCY", 2, 1),
  pollMs: envNum("REG_CHECK_POLL_MS", 2_000, 50),
});
const iso = (d: Deps, plusMs = 0) => new Date(d.now().getTime() + plusMs).toISOString();
const errText = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 500);

// Sinyal "job baru" per basis data → worker di proses yang sama langsung bekerja tanpa menunggu interval polling.
const listeners = new Map<object, Set<() => void>>();
export function signalCheckJobs(d: Deps) { for (const fn of listeners.get(d.db) ?? []) setImmediate(fn); }

/**
 * Membuat job untuk putaran pendaftaran saat ini. WAJIB dipanggil di dalam transaksi yang menyimpan pendaftaran/perbaikan.
 * Satu job per (pendaftaran, putaran) — UNIQUE di skema.
 */
export function enqueueCheckJob(d: Deps, regId: string, revision: number, trigger: "submit" | "resubmit", requestKey: string | null = null): string {
  const id = uuid(); const at = iso(d);
  q.run(d.db, "INSERT INTO registration_check_jobs(id,registration_id,revision,trigger,status,attempts,next_run_at,request_key,created_at) VALUES (?,?,?,?,'pending',0,?,?,?)", id, regId, revision, trigger, at, requestKey, at);
  return id;
}

/** Job putaran tertentu (untuk tampilan pendaftar/admin). */
export const jobFor = (d: Deps, regId: string, revision: number) =>
  q.one<JobRow>(d.db, "SELECT * FROM registration_check_jobs WHERE registration_id = ? AND revision = ?", regId, revision);
/** Status pemeriksaan untuk pendaftar: hanya "sedang diperiksa" atau tidak (tanpa detail teknis). */
export function checkInProgress(d: Deps, regId: string, revision: number): boolean {
  const j = jobFor(d, regId, revision); return !!j && (j.status === "pending" || j.status === "processing");
}
/** Ringkasan job untuk admin (tanpa NIK/nama). */
export function jobSummary(d: Deps, regId: string, revision: number) {
  const j = jobFor(d, regId, revision); if (!j) return null;
  return { id: j.id, status: j.status, trigger: j.trigger, revision: j.revision, attempts: j.attempts, nextRunAt: j.status === "pending" ? j.next_run_at : null, lastError: j.last_error, createdAt: j.created_at, finishedAt: j.finished_at };
}

type Claimed = JobRow & { recovered: boolean };
/**
 * Mengambil satu job yang siap: pending yang sudah jatuh tempo, atau processing yang sewanya habis (ditinggal worker/proses yang mati).
 * Job yang pendaftarannya sudah berubah (status/putaran) ditandai "superseded" tanpa OCR. Job yang sudah diambil maxAttempts kali → "failed".
 */
export function claimNextJob(d: Deps, owner: string, o: Pick<WorkerOptions, "leaseMs" | "maxAttempts">): Claimed | null {
  for (;;) {
    const res = tx(d.db, (): Claimed | "again" | null => {
      const now = iso(d);
      const j = q.one<JobRow>(d.db, "SELECT * FROM registration_check_jobs WHERE (status = 'pending' AND next_run_at <= ?) OR (status = 'processing' AND lease_until < ?) ORDER BY next_run_at, created_at, rowid LIMIT 1", now, now);
      if (!j) return null;
      const recovered = j.status === "processing";
      const reg = q.one<{ status: string; revision_count: number }>(d.db, "SELECT status, revision_count FROM youth_registrations WHERE id = ?", j.registration_id);
      if (!reg || reg.status !== "menunggu-verifikasi" || reg.revision_count !== j.revision) {
        q.run(d.db, "UPDATE registration_check_jobs SET status = 'superseded', lease_owner = NULL, lease_until = NULL, finished_at = ?, last_error = ? WHERE id = ?", now, "Pendaftaran berubah sebelum diperiksa; hasil tidak diperlukan.", j.id);
        audit(d.db, null, "registration.check_job.superseded", "registration", j.registration_id, { jobId: j.id, revision: j.revision }, d.now());
        return "again";
      }
      if (recovered) {
        audit(d.db, null, "registration.check_job.recovered", "registration", j.registration_id, { jobId: j.id, revision: j.revision, attempts: j.attempts, previousOwner: j.lease_owner }, d.now());
        log("warn", "registration-check-job", { msg: "job ditinggal worker sebelumnya diambil ulang", jobId: j.id, attempts: j.attempts });
      }
      if (j.attempts >= o.maxAttempts) {
        failJob(d, j, recovered ? "Proses berhenti di tengah pemeriksaan berulang kali." : j.last_error ?? "Batas percobaan habis.");
        return "again";
      }
      const r = q.run(d.db, "UPDATE registration_check_jobs SET status = 'processing', lease_owner = ?, lease_until = ?, attempts = attempts + 1, started_at = ? WHERE id = ? AND status = ? AND attempts = ?",
        owner, iso(d, o.leaseMs), now, j.id, j.status, j.attempts);
      if (r.changes !== 1) return "again";
      return { ...j, status: "processing", lease_owner: owner, attempts: j.attempts + 1, recovered };
    });
    if (res !== "again") return res;
  }
}

/** Gagal permanen: dicatat, admin diberi tahu (pendaftaran tetap di antrean "menunggu verifikasi" untuk diperiksa manual / Periksa ulang). */
function failJob(d: Deps, j: JobRow, why: string) {
  tx(d.db, () => {
    q.run(d.db, "UPDATE registration_check_jobs SET status = 'failed', lease_owner = NULL, lease_until = NULL, last_error = ?, finished_at = ? WHERE id = ?", why.slice(0, 500), iso(d), j.id);
    audit(d.db, null, "registration.check_job.failed", "registration", j.registration_id, { jobId: j.id, revision: j.revision, attempts: j.attempts, error: why.slice(0, 200) }, d.now());
    const r = q.one<{ province: string; full_name: string; registration_number: string }>(d.db, "SELECT province, full_name, registration_number FROM youth_registrations WHERE id = ?", j.registration_id);
    if (r) notifyReviewers(d, j.registration_id, r.province, j.trigger === "submit" ? "registration.submitted" : "registration.resubmitted",
      j.trigger === "submit" ? "Pendaftaran pemuda baru" : "Perbaikan pendaftaran masuk", `${r.full_name} (${r.registration_number}) menunggu verifikasi. Pemeriksaan otomatis gagal; periksa manual atau jalankan Periksa ulang.`);
  });
  log("error", "registration-check-job", { msg: "job pemeriksaan gagal permanen", jobId: j.id, attempts: j.attempts });
}

export type JobRun = { aborted: boolean };
/** Menjalankan satu job yang sudah diambil (sewa dipegang `owner`). Tidak pernah melempar. */
export async function runClaimedJob(d: Deps, job: Claimed, owner: string, o: WorkerOptions, ctl: JobRun = { aborted: false }): Promise<"completed" | "superseded" | "retry" | "failed" | "lease-lost" | "aborted"> {
  const beat = setInterval(() => {
    if (ctl.aborted) return;
    try { q.run(d.db, "UPDATE registration_check_jobs SET lease_until = ? WHERE id = ? AND status = 'processing' AND lease_owner = ?", iso(d, o.leaseMs), job.id, owner); } catch { /* DB sibuk: dicoba lagi di detak berikutnya */ }
  }, Math.max(250, Math.floor(o.leaseMs / 4)));
  beat.unref?.();
  try {
    const checkId = await startRegistrationCheck(d, job.registration_id, job.trigger, { revision: job.revision, job: { id: job.id, owner, aborted: () => ctl.aborted } });
    if (checkId) return "completed";
    if (ctl.aborted) return "aborted";
    q.run(d.db, "UPDATE registration_check_jobs SET status = 'superseded', lease_owner = NULL, lease_until = NULL, finished_at = ? WHERE id = ? AND lease_owner = ? AND status = 'processing'", iso(d), job.id, owner);
    return "superseded";
  } catch (e) {
    if (ctl.aborted) return "aborted"; // shutdown: sewa dilepas oleh stop(); tidak menulis apa pun lagi
    if (e instanceof LeaseLost) { log("warn", "registration-check-job", { msg: "sewa job berpindah ke worker lain; hasil tidak ditulis", jobId: job.id }); return "lease-lost"; }
    const msg = errText(e);
    const cur = q.one<JobRow>(d.db, "SELECT * FROM registration_check_jobs WHERE id = ?", job.id);
    if (!cur || cur.status !== "processing" || cur.lease_owner !== owner) return "lease-lost";
    if (cur.attempts >= o.maxAttempts) { failJob(d, cur, msg); return "failed"; }
    const delay = Math.min(o.retryMaxMs, o.retryBaseMs * 2 ** (cur.attempts - 1));
    tx(d.db, () => {
      q.run(d.db, "UPDATE registration_check_jobs SET status = 'pending', lease_owner = NULL, lease_until = NULL, last_error = ?, next_run_at = ? WHERE id = ?", msg, iso(d, delay), job.id);
      audit(d.db, null, "registration.check_job.retry", "registration", job.registration_id, { jobId: job.id, attempts: cur.attempts, retryInMs: delay, error: msg.slice(0, 200) }, d.now());
    });
    log("warn", "registration-check-job", { msg: "pemeriksaan gagal; dicoba lagi", jobId: job.id, attempts: cur.attempts, retryInMs: delay });
    return "retry";
  } finally { clearInterval(beat); }
}

export type CheckWorker = { owner: string; active: () => number; kick: () => void; stop: (timeoutMs: number) => Promise<{ finished: boolean; released: number }> };
/** Worker latar belakang (server.ts lewat startHttp). Emergency stop: tidak mengambil job (job tetap tersimpan). */
export function startCheckWorker(d: Deps, opts: Partial<WorkerOptions> = {}): CheckWorker {
  const o = { ...workerDefaults(), ...opts };
  const owner = `${hostname()}:${process.pid}:${randomBytes(4).toString("hex")}`;
  const running = new Map<string, { p: Promise<unknown>; ctl: JobRun }>();
  let stopping = false;
  const tick = () => {
    if (stopping || isEmergencyStopped(d.cfg)) return;
    try {
      while (!stopping && running.size < o.concurrency) {
        const job = claimNextJob(d, owner, o); if (!job) break;
        const ctl: JobRun = { aborted: false };
        const p = runClaimedJob(d, job, owner, o, ctl).catch((e) => log("error", "registration-check-job", { msg: errText(e), jobId: job.id })).finally(() => { running.delete(job.id); if (!stopping) setImmediate(tick); });
        running.set(job.id, { p, ctl });
      }
    } catch (e) { log("error", "registration-check-job", { msg: "gagal mengambil job", error: errText(e) }); }
  };
  // Pemulihan saat start: hitung job yang tertunda & yang ditinggal proses sebelumnya (diambil ulang setelah sewanya habis).
  try {
    const now = iso(d);
    const c = q.one<{ pending: number; abandoned: number; waiting: number }>(d.db, "SELECT SUM(status = 'pending') AS pending, SUM(status = 'processing' AND lease_until < ?) AS abandoned, SUM(status = 'processing' AND lease_until >= ?) AS waiting FROM registration_check_jobs", now, now)!;
    if (c.pending || c.abandoned || c.waiting) log("info", "registration-check-job", { msg: "pemulihan job pemeriksaan saat start", pending: c.pending ?? 0, abandoned: c.abandoned ?? 0, leaseNotExpired: c.waiting ?? 0 });
  } catch (e) { log("error", "registration-check-job", { msg: "tabel job tidak terbaca", error: errText(e) }); }
  const set = listeners.get(d.db) ?? new Set(); set.add(tick); listeners.set(d.db, set);
  const timer = setInterval(tick, o.pollMs); timer.unref?.();
  setImmediate(tick);
  return {
    owner, active: () => running.size, kick: () => setImmediate(tick),
    async stop(timeoutMs: number) {
      stopping = true; clearInterval(timer); listeners.get(d.db)?.delete(tick);
      let t: NodeJS.Timeout | undefined;
      const finished = !running.size || await Promise.race([Promise.allSettled([...running.values()].map((x) => x.p)).then(() => true), new Promise<boolean>((r) => { t = setTimeout(() => r(false), Math.max(0, timeoutMs)); })]);
      clearTimeout(t);
      let released = 0;
      if (!finished) {
        for (const [id, x] of running) {
          x.ctl.aborted = true; // hasil job ini tidak akan ditulis walau OCR-nya selesai nanti
          try {
            const r = q.run(d.db, "UPDATE registration_check_jobs SET status = 'pending', lease_owner = NULL, lease_until = NULL, attempts = MAX(attempts - 1, 0), next_run_at = ?, last_error = ? WHERE id = ? AND status = 'processing' AND lease_owner = ?", iso(d), "Dihentikan saat shutdown; dilanjutkan saat server start lagi.", id, owner);
            released += Number(r.changes);
          } catch (e) { log("error", "registration-check-job", { msg: "gagal melepas sewa saat shutdown (diambil ulang setelah sewa habis)", jobId: id, error: errText(e) }); }
        }
      }
      return { finished, released };
    },
  };
}

/** Uji & alat operasional: memproses semua job yang jatuh tempo sampai habis (serial, di proses ini). Mengembalikan jumlah job yang dijalankan. */
export async function drainCheckJobs(d: Deps, opts: Partial<WorkerOptions> = {}): Promise<number> {
  const o = { ...workerDefaults(), ...opts }; const owner = `drain:${process.pid}:${randomBytes(4).toString("hex")}`; let n = 0;
  for (let job = claimNextJob(d, owner, o); job; job = claimNextJob(d, owner, o)) { await runClaimedJob(d, job, owner, o); n++; }
  return n;
}
