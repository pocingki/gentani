import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import type { Db } from "./db";
import { auditChainStatus } from "./audit";

/**
 * JANGKAR AUDIT. Mencatat (seq, headHash) rantai audit ke berkas JSONL yang juga berantai hash.
 * Tujuannya mendeteksi PEMOTONGAN EKOR / penulisan ulang rantai audit yang tidak terlihat oleh verifikasi internal.
 * PENTING: jangkar hanya bernilai bila berkasnya disimpan DI LUAR host/DB (penyimpanan WORM/object-lock, sistem lain, email ke pihak ketiga).
 * Berkas lokal saja tidak tahan-rusak: penyerang dengan akses host dapat mengubah keduanya. Ini BUKAN klaim tamper-proof/immutable.
 * Salinan cermin (mirror) di lokasi kedua membuat perubahan pada SATU salinan terdeteksi; perubahan konsisten pada keduanya tidak.
 */
export type Anchor = { at: string; headSeq: number | null; headHash: string | null; entries: number; prevAnchor: string; anchor: string };
const GENESIS = "ANCHOR-GENESIS";
const anchorHash = (a: Omit<Anchor, "anchor">) => createHash("sha256").update([a.prevAnchor, a.at, a.headSeq ?? "", a.headHash ?? "", a.entries].join("|")).digest("hex");
export function readAnchors(file: string): Anchor[] { return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Anchor) : []; }

const inside = (child: string, parent: string) => { const c = resolve(child), p = resolve(parent); return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep); };
/** Menolak lokasi jangkar di dalam direktori basis data atau penyimpanan berkas (harus terpisah; idealnya host/penyimpanan lain). */
export function assertSeparateLocation(cfg: { databasePath: string; dataDir: string }, ...files: (string | null)[]) {
  const dbDir = dirname(resolve(cfg.databasePath));
  for (const f of files) {
    if (!f) continue;
    if (inside(f, dbDir) || inside(f, cfg.dataDir)) throw new Error(`Berkas jangkar ${f} berada di direktori basis data/berkas. Simpan jangkar di lokasi terpisah (lihat docs/AUDIT-ANCHOR-OPERATIONS.md).`);
  }
  const [a, b] = files; if (a && b && resolve(a) === resolve(b)) throw new Error("AUDIT_ANCHOR_MIRROR_FILE harus berbeda dari AUDIT_ANCHOR_FILE");
}

/** Menulis satu jangkar ke berkas utama (dan cermin, bila ada). Cermin yang tertinggal/berbeda ditolak agar tidak menutupi perusakan. */
export function writeAnchor(db: Db, file: string, now = new Date(), mirror: string | null = null): Anchor {
  const st = auditChainStatus(db); if (!st.intact) throw new Error(`Rantai audit rusak di seq ${st.firstBrokenSeq}; tidak menjangkarkan.`);
  const all = readAnchors(file);
  if (mirror) { const m = readAnchors(mirror); if (m.length !== all.length || m.at(-1)?.anchor !== all.at(-1)?.anchor) throw new Error("Salinan cermin jangkar berbeda dari berkas utama; periksa dengan db:verify-anchor sebelum menulis jangkar baru."); }
  const base = { at: now.toISOString(), headSeq: st.headSeq, headHash: st.headHash, entries: st.entries, prevAnchor: all.at(-1)?.anchor ?? GENESIS };
  const a: Anchor = { ...base, anchor: anchorHash(base) }; const line = JSON.stringify(a) + "\n";
  for (const f of [file, mirror]) { if (!f) continue; mkdirSync(dirname(f), { recursive: true }); appendFileSync(f, line, { mode: 0o600 }); }
  return a;
}

export type AnchorCode = "ANCHOR_FILE_MISSING" | "NO_ANCHORS" | "ANCHOR_STALE" | "ANCHOR_CHAIN_BROKEN" | "MIRROR_MISMATCH" | "AUDIT_ENTRY_MISSING" | "AUDIT_REWRITTEN" | "HEAD_SHORTER";
export type AnchorVerdict = {
  ok: boolean; anchors: number; problems: string[]; codes: AnchorCode[]; warnings: string[];
  lastAnchorAt: string | null; lastAnchorAgeMin: number | null;
  /** Mode restore: jangkar SETELAH titik backup (jendela kehilangan data yang diharapkan), bukan perusakan. */
  restoreWindow: { anchorsAfterRestorePoint: number; fromSeq: number | null; toSeq: number | null } | null;
};
export type VerifyOpts = { mirrorFile?: string | null; maxAgeMin?: number | null; now?: Date; requireFile?: boolean; restoreMode?: boolean };

/**
 * Setiap jangkar harus (a) berantai benar, (b) cocok dengan baris audit saat ini pada headSeq-nya. Tambahan: berkas jangkar wajib ada (requireFile),
 * jangkar terakhir tidak lebih tua dari maxAgeMin (deteksi penjadwal mati / jangkar hilang), cermin identik dengan utama.
 * restoreMode: jangkar dengan headSeq di atas kepala rantai saat ini dilaporkan sebagai jendela kehilangan data (bukan perusakan),
 * SELAMA semua jangkar sampai kepala rantai cocok persis.
 */
export function verifyAnchors(db: Db, file: string, o: VerifyOpts = {}): AnchorVerdict {
  const problems: string[] = []; const codes: AnchorCode[] = []; const warnings: string[] = [];
  const add = (c: AnchorCode, m: string) => { codes.push(c); problems.push(m); };
  if (!existsSync(file)) { if (o.requireFile !== false) add("ANCHOR_FILE_MISSING", `berkas jangkar tidak ada: ${file}`); }
  const all = readAnchors(file); let prev = GENESIS;
  if (existsSync(file) && all.length === 0) add("NO_ANCHORS", "berkas jangkar kosong");
  const st = auditChainStatus(db); const head = st.headSeq ?? 0;
  let beyond = 0, fromSeq: number | null = null, toSeq: number | null = null;
  all.forEach((a, i) => {
    const { anchor, ...rest } = a;
    if (a.prevAnchor !== prev || anchor !== anchorHash(rest)) add("ANCHOR_CHAIN_BROKEN", `jangkar #${i + 1}: rantai berkas jangkar rusak`);
    prev = anchor;
    if (a.headSeq === null) return;
    if (o.restoreMode && a.headSeq > head) { beyond++; fromSeq ??= head + 1; toSeq = a.headSeq; return; }
    const row = db.prepare("SELECT hash FROM audit_logs WHERE seq = ?").get(a.headSeq) as { hash: string } | undefined;
    if (!row) add("AUDIT_ENTRY_MISSING", `jangkar #${i + 1}: entri audit seq ${a.headSeq} TIDAK ADA (kemungkinan pemotongan/penghapusan)`);
    else if (row.hash !== a.headHash) add("AUDIT_REWRITTEN", `jangkar #${i + 1}: hash seq ${a.headSeq} berbeda (kemungkinan penulisan ulang)`);
  });
  const last = all.at(-1);
  if (!o.restoreMode && last && last.headSeq !== null && st.headSeq !== null && st.headSeq < last.headSeq) add("HEAD_SHORTER", "kepala rantai saat ini lebih pendek dari jangkar terakhir");
  if (o.restoreMode && beyond) warnings.push(`${beyond} jangkar dibuat setelah titik backup (seq ${fromSeq}–${toSeq}): entri audit di jendela ini hilang karena restore — catat sebagai kehilangan data yang diketahui.`);
  if (o.mirrorFile) {
    if (!existsSync(o.mirrorFile)) add("MIRROR_MISMATCH", `salinan cermin tidak ada: ${o.mirrorFile}`);
    else { const m = readAnchors(o.mirrorFile); if (m.length !== all.length || m.some((x, i) => x.anchor !== all[i]?.anchor)) add("MIRROR_MISMATCH", `salinan cermin berbeda dari utama (utama ${all.length} jangkar, cermin ${m.length}): salah satu salinan diubah/terpotong`); }
  }
  const now = o.now ?? new Date(); const ageMin = last ? (now.getTime() - Date.parse(last.at)) / 60000 : null;
  if (o.maxAgeMin && !o.restoreMode && (ageMin === null || ageMin > o.maxAgeMin)) add("ANCHOR_STALE", ageMin === null ? "belum ada jangkar" : `jangkar terakhir ${Math.round(ageMin)} menit lalu (> ${o.maxAgeMin}): penjadwal jangkar mungkin berhenti atau jangkar hilang`);
  return { ok: problems.length === 0, anchors: all.length, problems, codes: [...new Set(codes)], warnings, lastAnchorAt: last?.at ?? null, lastAnchorAgeMin: ageMin === null ? null : Math.round(ageMin),
    restoreWindow: o.restoreMode ? { anchorsAfterRestorePoint: beyond, fromSeq, toSeq } : null };
}

/** Penjadwal jangkar dalam proses (AUDIT_ANCHOR_INTERVAL_MIN > 0). Kegagalan dicatat ke log TANPA isi audit; verifikasi ANCHOR_STALE mendeteksi bila penjadwal mati. */
export function startAnchorScheduler(db: Db, cfg: { anchor: { file: string | null; mirrorFile: string | null; intervalMin: number }; databasePath: string; dataDir: string }, now: () => Date = () => new Date()): () => void {
  const { file, mirrorFile, intervalMin } = cfg.anchor; if (!file || intervalMin <= 0) return () => {};
  assertSeparateLocation(cfg, file, mirrorFile);
  const tick = () => { try { writeAnchor(db, file, now(), mirrorFile); } catch (e) { console.error("[anchor] gagal menulis jangkar:", (e as Error).message.slice(0, 200)); } };
  tick(); const t = setInterval(tick, intervalMin * 60_000); t.unref?.();
  return () => clearInterval(t);
}
