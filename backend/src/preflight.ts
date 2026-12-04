// Pemeriksaan pra-pilot (READ-ONLY): konfigurasi + status database + register keputusan pemilik program.
// Status: PASS | FAIL (operator harus memperbaiki) | DECISION (butuh keputusan pemilik program yang TERCATAT di register) | MANUAL (bukti di luar sistem).
// Kategori: technical | owner | manual — dipisahkan agar konfigurasi teknis, keputusan pemilik, dan validasi manual tidak tercampur.
// Keputusan pemilik TIDAK dapat dipenuhi lewat environment variable: env hanya dicocokkan dengan keputusan APPROVED di register (append-only + audit).
import type { Deps } from "./types";
import { q } from "./db";
import { checkIntegrity } from "./maintenance";
import { readdirSync } from "node:fs";
import { DECISIONS, RETENTION_DECISION, approvedValue, effectiveDecision, decisionsWithoutAudit, invalidApprovals } from "./decisions";

export type Check = { id: string; category: "technical" | "owner" | "manual"; status: "PASS" | "FAIL" | "DECISION" | "MANUAL"; title: string; detail: string };

export async function pilotPreflight(d: Pick<Deps, "db" | "store" | "cfg">, opts: { verifyFiles?: boolean; migrationsDir?: string } = {}) {
  const c = d.cfg; const out: Check[] = [];
  const add = (id: string, category: Check["category"], status: Check["status"], title: string, detail: string) => out.push({ id, category, status, title, detail });
  const n = (sql: string, ...p: unknown[]) => q.one<{ n: number }>(d.db, sql, ...p)?.n ?? 0;
  const hasRegister = !!q.one(d.db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='owner_decision_records'");
  const approved = (id: string) => (hasRegister ? approvedValue(d, id) : null);
  const hasApproval = !!q.one(d.db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='decision_approvals'");

  // ---------------------------------------------------------------- Teknis: konfigurasi
  add("CFG-ENV", "technical", c.env === "production" ? "PASS" : "FAIL", "Mode produksi", `NODE_ENV=${c.env}. Produksi mengaktifkan cookie Secure, HSTS, persetujuan wajib, kebijakan reward wajib disetujui.`);
  add("CFG-KEYS", "technical", c.ephemeralDataKey ? "FAIL" : "PASS", "Kunci enkripsi data tetap", c.ephemeralDataKey ? "DATA_ENC_KEYS kosong: berkas tidak terbaca setelah restart." : `Kunci aktif: ${c.keyring.activeKid}.`);
  const badCors = c.corsOrigins.filter((o) => !o.startsWith("https://"));
  add("CFG-CORS", "technical", c.corsOrigins.length && !badCors.length ? "PASS" : "FAIL", "CORS hanya origin HTTPS", c.corsOrigins.length ? (badCors.length ? `Origin non-HTTPS: ${badCors.join(", ")}` : c.corsOrigins.join(", ")) : "CORS_ORIGINS kosong.");
  add("CFG-RATE", "technical", c.rateLimit.perUserPerMin >= 120 && c.rateLimit.ipCeilingPerMin >= 1000 ? "PASS" : "FAIL", "Batas laju sesuai skenario NAT bersama",
    `anonim/IP=${c.rateLimit.apiPerMin}, per pengguna=${c.rateLimit.perUserPerMin}, plafon/IP=${c.rateLimit.ipCeilingPerMin} per menit.`);
  add("CFG-ANCHOR", "technical", c.anchor.file && c.anchor.intervalMin > 0 ? "PASS" : "FAIL", "Jangkar audit eksternal terjadwal", c.anchor.file ? `AUDIT_ANCHOR_FILE diisi; interval ${c.anchor.intervalMin} menit.` : "AUDIT_ANCHOR_FILE/AUDIT_ANCHOR_INTERVAL_MIN belum diisi.");
  add("CFG-EMERGENCY", "technical", c.emergencyStopFile ? "PASS" : "FAIL", "Emergency stop (mode hanya-baca) terkonfigurasi", c.emergencyStopFile ? "EMERGENCY_STOP_FILE diisi; uji on/off pada drill staging." : "EMERGENCY_STOP_FILE belum diisi: tidak ada cara menghentikan penulisan tanpa mematikan layanan.");

  // ---------------------------------------------------------------- Teknis: konsistensi env ↔ keputusan APPROVED (mencegah bypass lewat env)
  const aiDec = approved("DEC-14");
  if (c.ai.provider === "none") add("CFG-AI", "technical", "PASS", "AI nonaktif", "AI_PROVIDER=none: semua laporan ditinjau manual.");
  else add("CFG-AI", "technical", aiDec?.provider === c.ai.provider ? "PASS" : "FAIL", "AI aktif hanya dengan keputusan tercatat",
    aiDec?.provider === c.ai.provider ? `AI_PROVIDER=${c.ai.provider} sesuai DEC-14.` : `AI_PROVIDER=${c.ai.provider} TANPA keputusan DEC-14 yang menyetujuinya. Set AI_PROVIDER=none.`);
  const consentDec = approved("DEC-03"); const nv = c.consent.noticeVersion;
  add("CFG-CONSENT-VERSION", "technical", consentDec ? (consentDec.noticeVersion === nv ? "PASS" : "FAIL") : (nv && !/draft/i.test(nv) ? "FAIL" : "DECISION"), "Versi teks persetujuan = versi yang disetujui",
    consentDec ? `CONSENT_NOTICE_VERSION=${nv ?? "(kosong)"}; disetujui DEC-03: ${String(consentDec.noticeVersion)}.` : nv && !/draft/i.test(nv) ? `CONSENT_NOTICE_VERSION=${nv} tampak final tetapi DEC-03 belum APPROVED — env tidak dapat menggantikan keputusan.` : `CONSENT_NOTICE_VERSION=${nv ?? "(kosong)"}; menunggu DEC-03.`);
  const capDec = approved("DEC-10"); const cap = c.companionMaxActiveFarmers;
  add("CFG-CAPACITY", "technical", capDec ? (capDec.maxActiveFarmers === cap ? "PASS" : "FAIL") : cap ? "FAIL" : "DECISION", "Batas kapasitas = nilai yang disetujui",
    capDec ? `COMPANION_MAX_ACTIVE_FARMERS=${cap ?? "(kosong)"}; disetujui DEC-10: ${String(capDec.maxActiveFarmers)}.` : cap ? `COMPANION_MAX_ACTIVE_FARMERS=${cap} diisi TANPA keputusan DEC-10 (angka diasumsikan).` : "Belum ditetapkan; menunggu DEC-10.");
  const attDec = approved(RETENTION_DECISION.activity_attachment); const attEnv = c.retentionDays.attachments;
  add("CFG-RETENTION", "technical", attEnv === null ? "PASS" : attDec?.days === attEnv ? "PASS" : "FAIL", "Retensi env hanya bila sesuai keputusan",
    attEnv === null ? "RETENTION_ATTACHMENTS_DAYS kosong (tidak ada purge lampiran). Sumber lain hanya memakai nilai register." : attDec?.days === attEnv ? `RETENTION_ATTACHMENTS_DAYS=${attEnv} sesuai DEC-07.` : `RETENTION_ATTACHMENTS_DAYS=${attEnv} tanpa/berbeda dari DEC-07 (di produksi purge lampiran dilewati).`);

  // ---------------------------------------------------------------- Teknis: database
  if (opts.migrationsDir) {
    const files = readdirSync(opts.migrationsDir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith(".down.sql"));
    const applied = new Set(q.all<{ name: string }>(d.db, "SELECT name FROM schema_migrations").map((r) => r.name));
    const missing = files.filter((f) => !applied.has(f));
    add("DB-MIGRATIONS", "technical", missing.length ? "FAIL" : "PASS", "Migrasi lengkap", missing.length ? `Belum diterapkan: ${missing.join(", ")}` : `${files.length} migrasi diterapkan.`);
  }
  const integ = await checkIntegrity(d, { verifyFiles: opts.verifyFiles ?? false });
  add("DB-INTEGRITY", "technical", integ.ok ? "PASS" : "FAIL", "Integritas DB, rantai audit, berkas", integ.ok ? `SQLite ${integ.sqliteIntegrity}; audit ${integ.audit.entries} entri utuh.` : integ.problems.slice(0, 5).join("; "));
  if (hasRegister) {
    const TRIGGERS = ["trg_owner_decision_no_update", "trg_owner_decision_no_delete", "trg_legal_hold_no_delete", "trg_owner_decision_transition", "trg_owner_decision_approved_quorum",
      "trg_decision_proposals_no_update", "trg_decision_proposals_no_delete", "trg_decision_approvals_no_update", "trg_decision_approvals_no_delete", "trg_decision_approvals_valid",
      "trg_decision_closures_no_update", "trg_decision_closures_no_delete", "trg_decision_closures_quorum", "trg_decision_proposals_evidence_reuse", "trg_gov_approvers_no_delete", "trg_gov_approvers_revoke_only"];
    const present = new Set(q.all<{ name: string }>(d.db, "SELECT name FROM sqlite_master WHERE type='trigger'").map((r) => r.name));
    const lost = TRIGGERS.filter((t) => !present.has(t));
    const orphan = decisionsWithoutAudit(d.db);
    add("GOV-AUDIT", "technical", !lost.length && !orphan.length ? "PASS" : "FAIL", "Register keputusan append-only & teraudit",
      lost.length ? `Trigger integritas hilang (${lost.length}/${TRIGGERS.length}): ${lost.join(", ")}.` : orphan.length ? `${orphan.length} catatan keputusan tanpa entri audit (sisipan langsung ke DB?).` : `${TRIGGERS.length} trigger aktif; setiap catatan keputusan punya entri audit.`);
    const bad = hasApproval ? invalidApprovals(d) : [];
    add("GOV-APPROVAL-INTEGRITY", "technical", bad.length ? "FAIL" : "PASS", "Setiap APPROVED terverifikasi (proposal immutable, kuorum approver yang ditunjuk, MAC)",
      bad.length ? bad.map((b) => `${b.decisionId}: ${b.problems.slice(0, 2).join("; ")}`).join(" | ") : "Tidak ada catatan approved yang gagal verifikasi.");
  }
  if (hasApproval) {
    const appr = q.all<{ user_id: string; decision_scope: string }>(d.db, "SELECT g.user_id, g.decision_scope FROM governance_approvers g JOIN users u ON u.id = g.user_id AND u.active = 1 WHERE g.revoked_at IS NULL");
    const short = DECISIONS.filter((x) => x.gateB).filter((x) => new Set(appr.filter((g) => g.decision_scope === "*" || g.decision_scope.includes(`,${x.id},`)).map((g) => g.user_id)).size < c.governance.requiredApprovals).map((x) => x.id);
    add("GOV-APPROVERS", "owner", short.length ? "DECISION" : "MANUAL", "Approver keputusan pemilik program ditunjuk (kuorum " + c.governance.requiredApprovals + ")",
      short.length ? `Approver aktif belum memenuhi kuorum untuk: ${short.join(", ")}. Penunjukan berdasarkan surat pemilik program (npm run governance:approver-grant -- ...).` : `${new Set(appr.map((g) => g.user_id)).size} approver aktif. Pemilik program WAJIB memverifikasi daftar (npm run governance:approvers) terhadap surat penunjukan.`);
  }
  if (hasApproval && q.one(d.db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_mfa'")) {
    const noMfa = q.all<{ email: string }>(d.db, "SELECT DISTINCT u.email FROM governance_approvers g JOIN users u ON u.id = g.user_id AND u.active = 1 LEFT JOIN user_mfa m ON m.user_id = g.user_id AND m.status = 'active' WHERE g.revoked_at IS NULL AND m.user_id IS NULL").length;
    add("GOV-APPROVER-MFA", "technical", !c.governance.mfaRequired || noMfa ? "FAIL" : "PASS", "MFA (TOTP) wajib & aktif untuk setiap approver governance",
      !c.governance.mfaRequired ? "GOVERNANCE_MFA_REQUIRED=false: persetujuan tanpa MFA (hanya boleh di luar produksi)." : noMfa ? `${noMfa} approver aktif belum mendaftarkan MFA (tidak dapat menyetujui sampai mendaftar di Dashboard → Keputusan Pemilik → Keamanan MFA).` : "MFA wajib; semua approver aktif (bila ada) sudah ber-MFA.");
  }
  const demoUsers = n("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.ipit.local'");
  add("DATA-DEMO-USERS", "technical", demoUsers ? "FAIL" : "PASS", "Tidak ada akun demo", demoUsers ? `${demoUsers} akun @demo.ipit.local ada di database pilot.` : "Tidak ada.");
  const demoRules = n("SELECT COUNT(*) AS n FROM reward_rules WHERE active = 1 AND is_demo = 1");
  const unapproved = n("SELECT COUNT(*) AS n FROM reward_rules r WHERE r.active = 1 AND NOT EXISTS (SELECT 1 FROM reward_policies p WHERE p.id = r.policy_id AND p.status = 'approved')");
  add("DATA-REWARD-RULES", "technical", demoRules || unapproved ? "FAIL" : "PASS", "Aturan reward aktif hanya di bawah kebijakan disetujui",
    demoRules || unapproved ? `${demoRules} aturan DEMO aktif; ${unapproved} aturan aktif tanpa kebijakan disetujui. Nonaktifkan sebelum pilot.` : "Sesuai.");
  const polApproved = n("SELECT COUNT(*) AS n FROM reward_policies WHERE status = 'approved'");
  const rewardDec = approved("DEC-01");
  if (polApproved) {
    // Kebijakan reward yang SEDANG diterapkan menuntut keputusan terkait: kebijakan (DEC-01), kriteria laporan (DEC-02), mekanisme pembayaran (DEC-17).
    const missing = ["DEC-01", "DEC-02", "DEC-17"].filter((id) => !approved(id)); void rewardDec;
    add("DATA-REWARD-POLICY", "technical", missing.length ? "FAIL" : "PASS", "Kebijakan reward aktif didukung keputusan pemilik",
      missing.length ? `${polApproved} kebijakan reward approved di sistem tetapi ${missing.join(", ")} belum APPROVED di register.` : "DEC-01, DEC-02, DEC-17 APPROVED.");
  }
  const holds = hasRegister ? n("SELECT COUNT(*) AS n FROM legal_holds WHERE released_at IS NULL") : 0;
  if (holds && !approved("DEC-18")) add("DATA-LEGAL-HOLD", "technical", "DECISION", "Legal hold aktif tanpa kebijakan legal hold", `${holds} hold aktif; DEC-18 (dasar & kewenangan) belum APPROVED.`);

  // ---------------------------------------------------------------- Pemilik program: register keputusan
  for (const def of DECISIONS) {
    const eff = hasRegister ? effectiveDecision(d, def.id) : { status: "none" as const, record: null }; const cur = eff.record;
    add(def.id, "owner", eff.status === "approved" ? "PASS" : "DECISION", def.title,
      eff.status === "approved" ? `APPROVED oleh ${cur!.approverRole} (${cur!.decidedOn}); bukti: ${cur!.evidenceRef}.` : `Status: ${eff.status === "none" ? "belum dicatat" : eff.status === "invalid" ? "INVALID (gagal verifikasi; tidak berlaku)" : eff.status}${def.gateB ? " — wajib untuk Gate B" : " — tidak wajib untuk Gate B"}. ${def.question}`);
  }

  // ---------------------------------------------------------------- Validasi manual (bukti di luar sistem)
  add("MAN-VOLUME", "manual", c.volumeEncryptionAttested ? "MANUAL" : "FAIL", "Enkripsi volume disk", c.volumeEncryptionAttested ? "Dinyatakan operator; lampirkan bukti konfigurasi disk." : "VOLUME_ENCRYPTION_ATTESTED bukan true.");
  add("MAN-PROXY", "manual", "MANUAL", "Reverse proxy, TLS & TRUST_PROXY", `TRUST_PROXY=${c.trustProxy}. Buktikan dengan npm run ops:env-drill terhadap staging.`);
  add("MAN-BACKUP", "manual", "MANUAL", "Backup terjadwal & restore di instance terpisah", "Lampirkan keluaran db:backup, db:verify-backup, db:restore di staging.");
  add("MAN-DEVICE", "manual", "MANUAL", "Uji perangkat Android lapangan", "Lihat docs/REAL-DEVICE-FIELD-TEST-PLAN.md; belum ada hasil lapangan sampai dicatat.");

  const summary = { PASS: 0, FAIL: 0, DECISION: 0, MANUAL: 0 } as Record<Check["status"], number>;
  for (const x of out) summary[x.status]++;
  const gateBDecisionsOpen = DECISIONS.filter((x) => x.gateB && out.find((o) => o.id === x.id)?.status !== "PASS").map((x) => x.id);
  return { checks: out, summary, gateBDecisionsOpen, ready: summary.FAIL === 0 && gateBDecisionsOpen.length === 0,
    note: "ready=true hanya berarti tidak ada FAIL dan semua keputusan wajib Gate B APPROVED; butir MANUAL tetap wajib dibuktikan. Preflight tidak menaikkan gate." };
}
