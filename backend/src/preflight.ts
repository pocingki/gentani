// Pemeriksaan pra-pilot (READ-ONLY): konfigurasi + status database.
// Status: PASS | FAIL (operator harus memperbaiki) | MANUAL (bukti di luar sistem).
// Kategori: technical | manual — konfigurasi teknis dan validasi manual dipisahkan.
import type { Deps } from "./types";
import { q } from "./db";
import { checkIntegrity } from "./maintenance";
import { readdirSync } from "node:fs";

export type Check = { id: string; category: "technical" | "manual"; status: "PASS" | "FAIL" | "MANUAL"; title: string; detail: string };

export async function pilotPreflight(d: Pick<Deps, "db" | "store" | "cfg">, opts: { verifyFiles?: boolean; migrationsDir?: string } = {}) {
  const c = d.cfg; const out: Check[] = [];
  const add = (id: string, category: Check["category"], status: Check["status"], title: string, detail: string) => out.push({ id, category, status, title, detail });
  const n = (sql: string, ...p: unknown[]) => q.one<{ n: number }>(d.db, sql, ...p)?.n ?? 0;

  // ---------------------------------------------------------------- Teknis: konfigurasi
  add("CFG-ENV", "technical", c.env === "production" ? "PASS" : "FAIL", "Mode produksi", `NODE_ENV=${c.env}. Produksi mengaktifkan cookie Secure, HSTS, persetujuan wajib, kebijakan reward wajib disetujui.`);
  add("CFG-KEYS", "technical", c.ephemeralDataKey ? "FAIL" : "PASS", "Kunci enkripsi data tetap", c.ephemeralDataKey ? "DATA_ENC_KEYS kosong: berkas tidak terbaca setelah restart." : `Kunci aktif: ${c.keyring.activeKid}.`);
  const badCors = c.corsOrigins.filter((o) => !o.startsWith("https://"));
  add("CFG-CORS", "technical", c.corsOrigins.length && !badCors.length ? "PASS" : "FAIL", "CORS hanya origin HTTPS", c.corsOrigins.length ? (badCors.length ? `Origin non-HTTPS: ${badCors.join(", ")}` : c.corsOrigins.join(", ")) : "CORS_ORIGINS kosong.");
  add("CFG-RATE", "technical", c.rateLimit.perUserPerMin >= 120 && c.rateLimit.ipCeilingPerMin >= 1000 ? "PASS" : "FAIL", "Batas laju sesuai skenario NAT bersama",
    `anonim/IP=${c.rateLimit.apiPerMin}, per pengguna=${c.rateLimit.perUserPerMin}, plafon/IP=${c.rateLimit.ipCeilingPerMin} per menit.`);
  add("CFG-ANCHOR", "technical", c.anchor.file && c.anchor.intervalMin > 0 ? "PASS" : "FAIL", "Jangkar audit eksternal terjadwal", c.anchor.file ? `AUDIT_ANCHOR_FILE diisi; interval ${c.anchor.intervalMin} menit.` : "AUDIT_ANCHOR_FILE/AUDIT_ANCHOR_INTERVAL_MIN belum diisi.");
  add("CFG-EMERGENCY", "technical", c.emergencyStopFile ? "PASS" : "FAIL", "Emergency stop (mode hanya-baca) terkonfigurasi", c.emergencyStopFile ? "EMERGENCY_STOP_FILE diisi; uji on/off pada drill staging." : "EMERGENCY_STOP_FILE belum diisi: tidak ada cara menghentikan penulisan tanpa mematikan layanan.");

  const st = c.storage;
  if (st.driver === "s3" && st.s3) {
    add("CFG-STORAGE", "technical", st.backupFilesMode === "external" ? "PASS" : "FAIL", "Penyimpanan berkas: object storage S3",
      `Bucket ${st.s3.bucket}/${st.s3.prefix} di ${new URL(st.s3.endpoint).host} (region ${st.s3.region}, pathStyle=${st.s3.forcePathStyle}). ` +
      (st.backupFilesMode === "external" ? "Backup = DB + manifest; berkas dilindungi cermin (files-mirror)." : "BACKUP_FILES_MODE=inline dengan S3 mengunduh ulang seluruh bucket tiap backup: pakai external + files-mirror."));
    add("MAN-STORAGE-S3", "manual", "MANUAL", "Uji bucket nyata + cermin berkas", "Lampirkan keluaran storage-check, storage-verify --target s3, files-mirror --execute (cermin di penyedia/region lain), dan restore --files-from di host terpisah.");
  } else add("CFG-STORAGE", "technical", "PASS", "Penyimpanan berkas: disk lokal", `DATA_DIR; backup mode ${st.backupFilesMode}.`);

  // ---------------------------------------------------------------- Teknis: nilai operasional
  add("CFG-AI", "technical", c.ai.provider === "none" ? "PASS" : "MANUAL", c.ai.provider === "none" ? "AI nonaktif" : "AI aktif",
    c.ai.provider === "none" ? "AI_PROVIDER=none: semua laporan ditinjau manual." : `AI_PROVIDER=${c.ai.provider}: buktikan validasi live (docs/AI-LIVE-VALIDATION-PROCEDURE.md) sebelum dipakai di pilot.`);
  const nv = c.consent.noticeVersion;
  add("CFG-CONSENT-VERSION", "technical", !nv ? "FAIL" : /draft/i.test(nv) ? "MANUAL" : "PASS", "Versi teks persetujuan ditetapkan",
    !nv ? "CONSENT_NOTICE_VERSION kosong." : /draft/i.test(nv) ? `CONSENT_NOTICE_VERSION=${nv} masih versi draft; tetapkan versi final teks persetujuan.` : `CONSENT_NOTICE_VERSION=${nv}.`);
  const cap = c.companionMaxActiveFarmers;
  add("CFG-CAPACITY", "technical", cap ? "PASS" : "MANUAL", "Batas kapasitas pendamping", cap ? `COMPANION_MAX_ACTIVE_FARMERS=${cap}.` : "COMPANION_MAX_ACTIVE_FARMERS kosong: kapasitas tidak dibatasi.");
  const rd = c.retentionDays; const rv = (v: number | null) => (v === null ? "kosong (tidak di-purge)" : `${v} hari`);
  add("CFG-RETENTION", "technical", "PASS", "Masa retensi berkas terkonfigurasi",
    `lampiran aktivitas ${rv(rd.attachments)}; foto lahan ${rv(rd.landPhotos)}; bukti consent ${rv(rd.consentEvidence)}; dokumen pendaftaran ${rv(rd.registrationDocuments)}; foto petani/unit usaha ${rv(rd.contributionPhotos)}. Legal hold selalu dikecualikan.`);

  // ---------------------------------------------------------------- Teknis: database
  if (opts.migrationsDir) {
    const files = readdirSync(opts.migrationsDir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith(".down.sql"));
    const applied = new Set(q.all<{ name: string }>(d.db, "SELECT name FROM schema_migrations").map((r) => r.name));
    const missing = files.filter((f) => !applied.has(f));
    add("DB-MIGRATIONS", "technical", missing.length ? "FAIL" : "PASS", "Migrasi lengkap", missing.length ? `Belum diterapkan: ${missing.join(", ")}` : `${files.length} migrasi diterapkan.`);
  }
  const integ = await checkIntegrity(d, { verifyFiles: opts.verifyFiles ?? false });
  add("DB-INTEGRITY", "technical", integ.ok ? "PASS" : "FAIL", "Integritas DB, rantai audit, berkas", integ.ok ? `SQLite ${integ.sqliteIntegrity}; audit ${integ.audit.entries} entri utuh.` : integ.problems.slice(0, 5).join("; "));
  {
    const TRIGGERS = ["trg_legal_hold_no_delete", "trg_pilot_records_no_update", "trg_pilot_records_no_delete"];
    const present = new Set(q.all<{ name: string }>(d.db, "SELECT name FROM sqlite_master WHERE type='trigger'").map((r) => r.name));
    const lost = TRIGGERS.filter((t) => !present.has(t));
    add("DB-APPEND-ONLY", "technical", lost.length ? "FAIL" : "PASS", "Legal hold & evidence pilot append-only", lost.length ? `Trigger integritas hilang: ${lost.join(", ")}.` : `${TRIGGERS.length} trigger aktif.`);
  }
  {
    const signers = q.all<{ mfa: string | null }>(d.db, "SELECT m.status AS mfa FROM users u LEFT JOIN user_mfa m ON m.user_id = u.id WHERE u.active = 1 AND u.role = 'super_admin'");
    const ready = signers.filter((x) => x.mfa === "active").length; const need = c.pilotSignoffsRequired;
    add("SEC-MFA", "technical", !c.mfa.required || ready < need ? "FAIL" : "PASS", "MFA wajib & penanda tangan pilot ber-MFA",
      !c.mfa.required ? "MFA_REQUIRED=false: sign-off tanpa MFA (hanya boleh di luar produksi)." : `${ready} akun Super Admin aktif ber-MFA; dibutuhkan ${need} untuk sign-off pilot.`);
  }
  const demoUsers = n("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.ipit.local'");
  add("DATA-DEMO-USERS", "technical", demoUsers ? "FAIL" : "PASS", "Tidak ada akun demo", demoUsers ? `${demoUsers} akun @demo.ipit.local ada di database pilot.` : "Tidak ada.");
  const demoRules = n("SELECT COUNT(*) AS n FROM reward_rules WHERE active = 1 AND is_demo = 1");
  const unapproved = n("SELECT COUNT(*) AS n FROM reward_rules r WHERE r.active = 1 AND NOT EXISTS (SELECT 1 FROM reward_policies p WHERE p.id = r.policy_id AND p.status = 'approved')");
  add("DATA-REWARD-RULES", "technical", demoRules || unapproved ? "FAIL" : "PASS", "Aturan reward aktif hanya di bawah kebijakan disetujui",
    demoRules || unapproved ? `${demoRules} aturan DEMO aktif; ${unapproved} aturan aktif tanpa kebijakan disetujui. Nonaktifkan sebelum pilot.` : "Sesuai.");

  // ---------------------------------------------------------------- Validasi manual (bukti di luar sistem)
  add("MAN-VOLUME", "manual", c.volumeEncryptionAttested ? "MANUAL" : "FAIL", "Enkripsi volume disk", c.volumeEncryptionAttested ? "Dinyatakan operator; lampirkan bukti konfigurasi disk." : "VOLUME_ENCRYPTION_ATTESTED bukan true.");
  add("MAN-PROXY", "manual", "MANUAL", "Reverse proxy, TLS & TRUST_PROXY", `TRUST_PROXY=${c.trustProxy}. Buktikan dengan npm run ops:env-drill terhadap staging.`);
  add("MAN-BACKUP", "manual", "MANUAL", "Backup terjadwal & restore di instance terpisah", "Lampirkan keluaran db:backup, db:verify-backup, db:restore di staging.");
  add("MAN-DEVICE", "manual", "MANUAL", "Uji perangkat Android lapangan", "Lihat docs/REAL-DEVICE-FIELD-TEST-PLAN.md; belum ada hasil lapangan sampai dicatat.");

  const summary = { PASS: 0, FAIL: 0, MANUAL: 0 } as Record<Check["status"], number>;
  for (const x of out) summary[x.status]++;
  return { checks: out, summary, ready: summary.FAIL === 0,
    note: "ready=true hanya berarti tidak ada FAIL; butir MANUAL tetap wajib dibuktikan. Preflight tidak menaikkan gate." };
}
