// Verifikasi bukti non-LLM + skor transparan. Deterministik: input sama → hasil sama.
// Bendera memakai bahasa netral; GPS/metadata BUKAN bukti mutlak. Setiap bendera punya alasan yang dapat dijelaskan.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit, type Actor } from "./audit";
import { hamming } from "./images";
import { getActivityType, GPS_WARN_ACCURACY_M } from "@/config/activity";

export type FlagCode = "REUSED_PHOTO" | "NEAR_DUPLICATE_PHOTO" | "DUPLICATE_REPORT" | "SUSPICIOUS_LOCATION" | "MISSING_LOCATION" | "SUSPICIOUS_TIMESTAMP" | "OVERLAPPING_SCHEDULE" | "INCONSISTENT_ACTIVITY" | "FREQUENCY_ANOMALY" | "MISSING_EVIDENCE" | "LOW_QUALITY_EVIDENCE" | "PHOTO_TIME_MISMATCH" | "UNUSUAL_REWARD_PATTERN" | "AI_UNAVAILABLE" | "AI_NOT_YET_ASSESSED";
export type Severity = "info" | "medium" | "high";
export type Flag = { code: FlagCode; severity: Severity; message: string; detail: Record<string, unknown> };
export type Factor = { key: string; label: string; weight: number; score: number | null; note: string };
export type Assessment = { id: string; reportId: string; reportVersion: number; evidenceScore: number; riskScore: number; riskLevel: "low" | "medium" | "high"; aiConfidence: number | null; factors: Factor[]; flags: (Flag & { id: string })[]; createdAt: string };

/** Ambang yang dapat diubah lewat kode/konfigurasi; BUKAN kebijakan program. */
export const EVIDENCE_CONFIG = {
  maxLandDistanceM: 2000,       // di atas ini lokasi laporan "perlu verifikasi" terhadap titik lahan
  nearDuplicateHamming: 6,      // jarak Hamming dHash 64-bit
  lateSubmitDays: 14,
  maxReportsPerCompanionPerDay: 8,
  minImageSidePx: 480,
  flagPoints: { info: 3, medium: 15, high: 30 } as Record<Severity, number>,
  riskMedium: 20, riskHigh: 50,
  weights: { completeness: 0.2, documentation: 0.2, relation: 0.15, time: 0.15, location: 0.15, duplicate: 0.15 },
};

export const haversineM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000, r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const toMin = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));

type R = { id: string; farmer_id: string; companion_id: string; type: string; date: string; start_time: string; end_time: string; description: string; outcome: string; land_id: string | null; business_unit_id: string | null; commodity_id: string | null; cycle_id: string | null; lat: number | null; lng: number | null; accuracy_m: number | null; version: number; content_hash: string | null; submitted_at: string | null };
type Att = { id: string; mime: string; sha256: string; phash: string | null; width: number | null; height: number | null; captured_at: string | null };
type AiRow = { kind: string; attachment_id: string | null; output_json: string; confidence: number | null };

export function latestAi(d: Deps, reportId: string, version: number): AiRow[] {
  return q.all<AiRow>(d.db, `SELECT r.kind, r.attachment_id, r.output_json, r.confidence FROM ai_results r JOIN ai_jobs j ON j.id = r.job_id
    WHERE r.report_id = ? AND j.report_version = ? AND r.id = (SELECT r2.id FROM ai_results r2 WHERE r2.job_id = r.job_id ORDER BY r2.created_at DESC, r2.rowid DESC LIMIT 1)`, reportId, version);
}

export function computeAssessment(d: Deps, reportId: string): { evidenceScore: number; riskScore: number; riskLevel: "low" | "medium" | "high"; aiConfidence: number | null; factors: Factor[]; flags: Flag[]; version: number } {
  const r = q.one<R>(d.db, "SELECT * FROM activity_reports WHERE id = ?", reportId)!;
  const atts = q.all<Att>(d.db, "SELECT id, mime, sha256, phash, width, height, captured_at FROM activity_attachments WHERE report_id = ? ORDER BY uploaded_at, id", reportId);
  const cfg = getActivityType(r.type); const flags: Flag[] = []; const W = EVIDENCE_CONFIG.weights;
  const images = atts.filter((a) => a.mime.startsWith("image/"));

  // --- Dokumentasi
  const needDoc = cfg?.documentation === "required";
  let docScore = 0; let docNote = "";
  if (images.length === 0 && atts.length === 0) { docScore = needDoc ? 0 : 0.4; docNote = needDoc ? "Tipe aktivitas ini memerlukan dokumentasi, belum ada berkas." : "Tidak ada dokumentasi (opsional untuk tipe ini)."; if (needDoc) flags.push({ code: "MISSING_EVIDENCE", severity: "medium", message: "Bukti belum memadai: dokumentasi yang diperlukan belum dilampirkan.", detail: { required: true, attachments: 0 } }); }
  else if (images.length === 0) { docScore = 0.5; docNote = "Hanya berkas PDF; tidak ada foto."; if (needDoc) flags.push({ code: "MISSING_EVIDENCE", severity: "info", message: "Bukti belum memadai: tidak ada foto lapangan, hanya dokumen.", detail: { pdfOnly: true } }); }
  else {
    const small = images.filter((i) => (i.width ?? 0) > 0 && Math.min(i.width ?? 0, i.height ?? 0) < EVIDENCE_CONFIG.minImageSidePx);
    docScore = clamp(0.6 + 0.2 * Math.min(images.length, 2) - 0.3 * (small.length / images.length));
    docNote = `${images.length} foto, ${small.length} beresolusi rendah.`;
    if (small.length) flags.push({ code: "LOW_QUALITY_EVIDENCE", severity: "medium", message: "Bukti belum memadai: resolusi foto rendah sehingga sulit diperiksa.", detail: { attachmentIds: small.map((s) => s.id), minSidePx: EVIDENCE_CONFIG.minImageSidePx } });
  }

  // --- Duplikasi berkas (hash identik / perseptual)
  const reused: { attachmentId: string; otherReportId: string }[] = []; const near: { attachmentId: string; otherReportId: string; distance: number }[] = [];
  for (const a of atts) {
    for (const o of q.all<{ id: string; report_id: string }>(d.db, "SELECT id, report_id FROM activity_attachments WHERE sha256 = ? AND id <> ? AND report_id <> ?", a.sha256, a.id, reportId)) reused.push({ attachmentId: a.id, otherReportId: o.report_id });
    if (a.phash) for (const o of q.all<{ id: string; report_id: string; phash: string; sha256: string }>(d.db, "SELECT id, report_id, phash, sha256 FROM activity_attachments WHERE phash IS NOT NULL AND id <> ? AND sha256 <> ?", a.id, a.sha256)) {
      const dist = hamming(a.phash, o.phash);
      if (dist <= EVIDENCE_CONFIG.nearDuplicateHamming) near.push({ attachmentId: a.id, otherReportId: o.report_id, distance: dist });
    }
  }
  const sameReportDup = atts.some((a, i) => atts.findIndex((b) => b.sha256 === a.sha256) !== i);
  if (reused.length) flags.push({ code: "REUSED_PHOTO", severity: "high", message: "Perlu verifikasi: berkas identik juga dipakai pada laporan lain.", detail: { matches: reused } });
  if (near.length) flags.push({ code: "NEAR_DUPLICATE_PHOTO", severity: "medium", message: "Indikasi kemiripan: foto sangat mirip dengan dokumentasi pada laporan lain (bukan bukti pemalsuan).", detail: { matches: near } });
  if (sameReportDup) flags.push({ code: "REUSED_PHOTO", severity: "medium", message: "Perlu verifikasi: berkas yang sama dilampirkan lebih dari sekali dalam laporan ini.", detail: { withinReport: true } });
  const dupScore = reused.length ? 0 : near.length || sameReportDup ? 0.5 : 1;

  // --- Duplikasi laporan & frekuensi
  const dupReports = r.content_hash ? q.all<{ id: string; report_number: string | null }>(d.db, "SELECT id, report_number FROM activity_reports WHERE content_hash = ? AND id <> ? AND status <> 'draft'", r.content_hash, reportId) : [];
  const sameDay = q.all<{ id: string; report_number: string | null }>(d.db, "SELECT id, report_number FROM activity_reports WHERE farmer_id = ? AND type = ? AND date = ? AND id <> ? AND status <> 'draft'", r.farmer_id, r.type, r.date, reportId);
  if (dupReports.length) flags.push({ code: "DUPLICATE_REPORT", severity: "high", message: "Perlu verifikasi: isi laporan sama dengan laporan lain (petani, tipe, tanggal, judul, uraian).", detail: { reports: dupReports } });
  else if (sameDay.length) flags.push({ code: "DUPLICATE_REPORT", severity: "medium", message: "Memerlukan pemeriksaan tambahan: ada laporan lain dengan petani, tipe, dan tanggal yang sama.", detail: { reports: sameDay } });
  const perDay = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE companion_id = ? AND date = ? AND status <> 'draft'", r.companion_id, r.date)!.n;
  if (perDay > EVIDENCE_CONFIG.maxReportsPerCompanionPerDay) flags.push({ code: "FREQUENCY_ANOMALY", severity: "medium", message: "Memerlukan pemeriksaan tambahan: jumlah laporan pendamping pada hari ini tidak biasa.", detail: { count: perDay, threshold: EVIDENCE_CONFIG.maxReportsPerCompanionPerDay } });
  if (r.start_time && r.end_time) {
    const s = toMin(r.start_time), e = toMin(r.end_time);
    if (s !== null && e !== null) for (const o of q.all<{ id: string; farmer_id: string; start_time: string; end_time: string }>(d.db, "SELECT id, farmer_id, start_time, end_time FROM activity_reports WHERE companion_id = ? AND date = ? AND id <> ? AND status <> 'draft' AND start_time <> '' AND end_time <> ''", r.companion_id, r.date, reportId)) {
      const os = toMin(o.start_time), oe = toMin(o.end_time);
      if (os !== null && oe !== null && o.farmer_id !== r.farmer_id && s < oe && os < e) { flags.push({ code: "OVERLAPPING_SCHEDULE", severity: "medium", message: "Indikasi ketidaksesuaian: jadwal tumpang tindih dengan laporan lain untuk petani berbeda.", detail: { otherReportId: o.id } }); break; }
    }
  }

  const rewards7 = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM reward_ledger WHERE farmer_id = ? AND companion_id = ? AND entry_type = 'reward' AND approval_status IN ('approved','pending','on-hold') AND report_id <> ? AND created_at >= ?", r.farmer_id, r.companion_id, reportId, new Date(Date.parse(r.date) - 7 * 86400000).toISOString())!.n;
  if (rewards7 >= 5) flags.push({ code: "UNUSUAL_REWARD_PATTERN", severity: "medium", message: "Memerlukan pemeriksaan tambahan: banyak reward untuk petani dan pendamping yang sama dalam 7 hari terakhir.", detail: { count: rewards7, windowDays: 7 } });

  // --- Waktu
  let timeScore = 1; let timeNote = "Tanggal aktivitas wajar.";
  if (r.submitted_at) {
    const days = (Date.parse(r.submitted_at) - Date.parse(`${r.date}T00:00:00`)) / 86400000;
    if (days < 0) { timeScore = 0.2; timeNote = "Tanggal aktivitas setelah waktu pengiriman."; flags.push({ code: "SUSPICIOUS_TIMESTAMP", severity: "medium", message: "Perlu verifikasi: tanggal aktivitas lebih baru daripada waktu pengiriman laporan.", detail: { date: r.date, submittedAt: r.submitted_at } }); }
    else if (days > EVIDENCE_CONFIG.lateSubmitDays) { timeScore = 0.5; timeNote = `Dikirim ${Math.floor(days)} hari setelah aktivitas.`; flags.push({ code: "SUSPICIOUS_TIMESTAMP", severity: "info", message: "Memerlukan pemeriksaan tambahan: laporan dikirim cukup lama setelah tanggal aktivitas.", detail: { days: Math.floor(days), threshold: EVIDENCE_CONFIG.lateSubmitDays } }); }
  }

  // Waktu pemotretan pada metadata foto (bila ada). Metadata dapat hilang/salah/diubah → hanya sinyal pendukung; tidak ada metadata = tidak ada bendera.
  const stamped = images.filter((a) => a.captured_at);
  const off = stamped.filter((a) => Math.abs(Date.parse(`${a.captured_at!.slice(0, 10)}T00:00:00Z`) - Date.parse(`${r.date}T00:00:00Z`)) / 86400000 > 1);
  if (off.length) { timeScore = Math.min(timeScore, 0.6); timeNote = "Waktu pemotretan pada metadata foto berbeda dari tanggal aktivitas."; flags.push({ code: "PHOTO_TIME_MISMATCH", severity: "medium", message: `Perlu verifikasi: waktu pemotretan pada metadata ${off.length} foto berbeda lebih dari 1 hari dari tanggal aktivitas. Metadata foto dapat hilang, keliru, atau diubah; ini bukan bukti pemalsuan.`, detail: { reportDate: r.date, photos: off.map((a) => ({ id: a.id, capturedAt: a.captured_at })) } }); }

  // --- Lokasi (GPS bukan bukti mutlak)
  let locScore: number | null = null; let locNote = "";
  const land = r.land_id ? q.one<{ lat: number | null; lng: number | null }>(d.db, "SELECT lat, lng FROM lands WHERE id = ?", r.land_id) : null;
  if (r.lat === null || r.lng === null) { locNote = "Koordinat laporan tidak tersedia."; if (cfg?.land === "required" || land?.lat != null) flags.push({ code: "MISSING_LOCATION", severity: "info", message: "Bukti belum memadai: koordinat lokasi tidak dilampirkan.", detail: {} }); locScore = 0.4; }
  else if (land && land.lat !== null && land.lng !== null) {
    const dist = haversineM({ lat: r.lat, lng: r.lng }, { lat: land.lat, lng: land.lng });
    const accOk = r.accuracy_m === null || r.accuracy_m <= GPS_WARN_ACCURACY_M;
    if (dist > EVIDENCE_CONFIG.maxLandDistanceM) { locScore = 0.1; locNote = `Titik laporan ±${Math.round(dist)} m dari titik lahan.`; flags.push({ code: "SUSPICIOUS_LOCATION", severity: "medium", message: "Indikasi ketidaksesuaian: lokasi laporan jauh dari titik lahan yang tercatat. GPS bukan bukti mutlak; perlu verifikasi.", detail: { distanceM: Math.round(dist), thresholdM: EVIDENCE_CONFIG.maxLandDistanceM, accuracyM: r.accuracy_m } }); }
    else { locScore = accOk ? 1 : 0.7; locNote = `Titik laporan ±${Math.round(dist)} m dari titik lahan${accOk ? "" : "; akurasi GPS rendah"}.`; }
  } else { locScore = r.accuracy_m !== null && r.accuracy_m > GPS_WARN_ACCURACY_M ? 0.6 : 0.8; locNote = "Koordinat ada, tetapi tidak ada titik lahan pembanding."; }

  // --- Kelengkapan & relasi
  const descLen = r.description.trim().length;
  const compScore = clamp(0.4 + 0.3 * clamp(descLen / 200) + 0.15 * (r.outcome.trim() ? 1 : 0) + 0.15 * ((cfg?.land === "required" ? !!r.land_id : true) ? 1 : 0));
  const relCount = [r.land_id, r.business_unit_id, r.commodity_id, r.cycle_id].filter(Boolean).length;
  const relScore = cfg ? clamp(0.5 + 0.125 * relCount) : 0.3; // relasi dimiliki petani sudah dipaksa saat submit

  // --- AI (tambahan, bukan penentu)
  const ai = latestAi(d, reportId, r.version);
  const photoAi = ai.filter((a) => a.kind === "photo"); const consAi = ai.find((a) => a.kind === "consistency");
  let fitScore: number | null = null; let fitNote = "Belum dinilai AI (tidak tersedia atau belum selesai).";
  const jobsNow = q.all<{ kind: string; status: string; last_error: string | null }>(d.db, "SELECT kind, status, last_error FROM ai_jobs WHERE report_id = ? AND report_version = ?", reportId, r.version);
  const aiDown = jobsNow.filter((j) => j.status === "failed" || j.status === "unavailable");
  if (aiDown.length) flags.push({ code: "AI_UNAVAILABLE", severity: "info", message: "Analisis AI tidak tersedia atau gagal untuk sebagian/semua bagian; pemeriksaan manual diperlukan. Tidak ada keputusan otomatis.", detail: { jobs: aiDown.map((j) => ({ kind: j.kind, status: j.status, error: j.last_error })) } });
  else if (images.length > 0 && photoAi.length === 0) flags.push({ code: "AI_NOT_YET_ASSESSED", severity: "info", message: "Analisis AI atas foto belum tersedia; diperlukan pemeriksaan manual.", detail: {} });
  if (photoAi.length) {
    const fits = photoAi.map((p) => { try { return (JSON.parse(p.output_json) as { activityTypeFit?: string }).activityTypeFit; } catch { return undefined; } });
    const m: Record<string, number> = { sesuai: 1, sebagian: 0.5, "tidak-sesuai": 0.1 };
    const vals = fits.map((f) => (f ? m[f] : undefined)).filter((x): x is number => x !== undefined);
    if (vals.length) { fitScore = vals.reduce((a, b) => a + b, 0) / vals.length; fitNote = `Kesesuaian foto terhadap tipe menurut AI (interpretasi, bukan fakta): ${fits.join(", ")}.`; }
    else fitNote = "AI tidak dapat menilai kesesuaian foto.";
    if (fitScore !== null && fitScore < 0.5) flags.push({ code: "INCONSISTENT_ACTIVITY", severity: "medium", message: "Indikasi ketidaksesuaian: foto tampak kurang sesuai dengan tipe aktivitas menurut interpretasi AI; perlu verifikasi manusia.", detail: { fits } });
  }
  if (consAi) {
    try {
      const o = JSON.parse(consAi.output_json) as { consistency?: string; issues?: { note?: string }[] };
      if (o.consistency === "tidak-konsisten") flags.push({ code: "INCONSISTENT_ACTIVITY", severity: "medium", message: "Indikasi ketidaksesuaian: AI menemukan perbedaan antara uraian, relasi, dan dokumentasi. Memerlukan pemeriksaan tambahan.", detail: { issues: (o.issues ?? []).map((i) => i.note) } });
    } catch { /* abaikan keluaran rusak: sudah divalidasi saat disimpan */ }
  }

  const factors: Factor[] = [
    { key: "completeness", label: "Kelengkapan laporan", weight: W.completeness, score: compScore, note: `Uraian ${descLen} karakter${r.outcome.trim() ? ", hasil terisi" : ", hasil kosong"}.` },
    { key: "documentation", label: "Kualitas dokumentasi", weight: W.documentation, score: docScore, note: docNote },
    { key: "relation", label: "Konsistensi relasi (petani/lahan/unit)", weight: W.relation, score: relScore, note: `${relCount} relasi terhubung; kepemilikan relasi divalidasi server.` },
    { key: "time", label: "Waktu", weight: W.time, score: timeScore, note: timeNote },
    { key: "location", label: "Lokasi", weight: W.location, score: locScore, note: locNote || "Koordinat tidak tersedia." },
    { key: "duplicate", label: "Riwayat duplikasi", weight: W.duplicate, score: dupScore, note: reused.length ? "Berkas identik ditemukan pada laporan lain." : near.length ? "Foto mirip ditemukan pada laporan lain." : "Tidak ada duplikasi berkas terdeteksi." },
    { key: "typeFit", label: "Kesesuaian dokumentasi dengan tipe (AI)", weight: 0, score: fitScore, note: fitNote },
  ];
  // Faktor AI hanya menambah bila tersedia; bobot 0.1 diambil secara proporsional dari yang lain agar total tetap 1.
  const aiW = fitScore === null ? 0 : 0.1; factors[6]!.weight = aiW;
  for (const f of factors.slice(0, 6)) f.weight = Number((f.weight * (1 - aiW)).toFixed(4));
  const used = factors.filter((f) => f.score !== null); const tw = used.reduce((a, f) => a + f.weight, 0) || 1;
  const evidenceScore = Math.round(100 * used.reduce((a, f) => a + f.weight * (f.score as number), 0) / tw);
  const riskScore = Math.min(100, flags.reduce((a, f) => a + EVIDENCE_CONFIG.flagPoints[f.severity], 0));
  const riskLevel = riskScore >= EVIDENCE_CONFIG.riskHigh ? "high" : riskScore >= EVIDENCE_CONFIG.riskMedium ? "medium" : "low";
  const confs = ai.map((a) => a.confidence).filter((c): c is number => typeof c === "number");
  return { evidenceScore, riskScore, riskLevel, aiConfidence: confs.length ? Number((confs.reduce((a, b) => a + b, 0) / confs.length).toFixed(3)) : null, factors, flags, version: r.version };
}

/** Menghitung dan menyimpan penilaian baru (riwayat penilaian dipertahankan). */
export function assessReport(d: Deps, reportId: string, actor: Actor = null): Assessment {
  const c = computeAssessment(d, reportId);
  return tx(d.db, () => {
    const id = uuid(); const at = d.now().toISOString();
    q.run(d.db, "INSERT INTO evidence_assessments(id,report_id,report_version,evidence_score,risk_score,risk_level,ai_confidence,factors_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)", id, reportId, c.version, c.evidenceScore, c.riskScore, c.riskLevel, c.aiConfidence, JSON.stringify(c.factors), at);
    const flags = c.flags.map((f) => { const fid = uuid(); q.run(d.db, "INSERT INTO evidence_flags(id,assessment_id,report_id,code,severity,message,detail_json,created_at) VALUES (?,?,?,?,?,?,?,?)", fid, id, reportId, f.code, f.severity, f.message, JSON.stringify(f.detail), at); return { ...f, id: fid }; });
    audit(d.db, actor, "evidence.assess", "activity_report", reportId, { assessmentId: id, evidenceScore: c.evidenceScore, riskScore: c.riskScore, riskLevel: c.riskLevel, flags: c.flags.map((f) => f.code) }, d.now());
    return { id, reportId, reportVersion: c.version, evidenceScore: c.evidenceScore, riskScore: c.riskScore, riskLevel: c.riskLevel, aiConfidence: c.aiConfidence, factors: c.factors, flags, createdAt: at };
  });
}
export function latestAssessment(d: Deps, reportId: string): Assessment | null {
  const a = q.one<{ id: string; report_id: string; report_version: number; evidence_score: number; risk_score: number; risk_level: "low" | "medium" | "high"; ai_confidence: number | null; factors_json: string; created_at: string }>(d.db, "SELECT * FROM evidence_assessments WHERE report_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", reportId);
  if (!a) return null;
  const flags = q.all<{ id: string; code: FlagCode; severity: Severity; message: string; detail_json: string }>(d.db, "SELECT * FROM evidence_flags WHERE assessment_id = ? ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, code", a.id).map((f) => ({ id: f.id, code: f.code, severity: f.severity, message: f.message, detail: JSON.parse(f.detail_json) as Record<string, unknown> }));
  return { id: a.id, reportId: a.report_id, reportVersion: a.report_version, evidenceScore: a.evidence_score, riskScore: a.risk_score, riskLevel: a.risk_level, aiConfidence: a.ai_confidence, factors: JSON.parse(a.factors_json), flags, createdAt: a.created_at };
}
