// AGEN DATA PETANI + RINGKASAN PERKEMBANGAN (Agen Aktivitas Lapangan) — kanal AI Teks.
// PRINSIP (keputusan pemilik 2026-12-06: "data petani tidak dilihat AI"): yang dikirim hanya STRUKTUR — kolom mana yang terisi/valid,
// jumlah & kelengkapan lahan/unit/komoditas, sinyal kemungkinan data ganda yang DIHITUNG DI SERVER. Tidak ada nama, NIK, telepon,
// email, alamat, tanggal lahir lengkap, atau koordinat. Ringkasan perkembangan memakai isi laporan yang sudah diredaksi.
// Hasil hanya catatan bagi manusia; tidak mengubah data atau status apa pun.
import type { Deps } from "../types";
import { q, tx } from "../db";
import { uuid } from "../crypto";
import { audit, type Actor } from "../audit";
import { require_, type User } from "../auth";
import { bad } from "../http";
import { getFarmerScoped, type FarmerRow } from "../scope";
import { decFarmerField } from "../pii";
import { getActivityType } from "@/config/activity";
import { AiError } from "./provider";
import { callAgent, SCHEMA_NAME, SchemaError, SYSTEM } from "./agents";
import { SCHEMAS } from "./schemas";
import { redactText } from "./redact";
import { aiAvailability } from "./queue";

export type FarmerAiKind = "data" | "progress";
type ReviewRow = { id: string; farmer_id: string; kind: FarmerAiKind; status: string; attempts: number; output_json: string | null; model: string | null; prompt_version: string | null; last_error: string | null; requested_by: string | null; created_at: string; started_at: string | null; finished_at: string | null };
const AGENT: Record<FarmerAiKind, "farmer" | "progress"> = { data: "farmer", progress: "progress" };
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";

/** Muatan struktur data petani — TANPA identitas. Diekspor untuk diuji. */
export function farmerDataPayload(d: Deps, f: FarmerRow) {
  const extra = (() => { try { return JSON.parse(decFarmerField(d.cfg, "address_extra", f.id, f.address_extra ?? null) ?? "{}") as Record<string, string>; } catch { return {}; } })();
  const phone = decFarmerField(d.cfg, "phone", f.id, f.phone);
  const birthYear = f.birth_date ? Number(f.birth_date.slice(0, 4)) : null; const age = birthYear ? d.now().getUTCFullYear() - birthYear : null;
  const sectors = (() => { try { return JSON.parse(f.sectors_json ?? "[]") as string[]; } catch { return []; } })();
  const lands = q.all<{ area_m2: number | null; geometry_json: string | null; verification_status: string; tenure: string | null; commodity: string | null; main_usage: string | null }>(d.db, "SELECT area_m2, geometry_json, verification_status, tenure, commodity, main_usage FROM lands WHERE farmer_id = ?", f.id);
  const units = q.all<{ id: string; sector: string | null; operational_status: string | null; business_type: string | null }>(d.db, "SELECT id, sector, operational_status, business_type FROM business_units WHERE farmer_id = ?", f.id);
  const comms = (uid: string) => q.all<{ id: string; production_unit: string | null }>(d.db, "SELECT id, production_unit FROM commodities WHERE business_unit_id = ? AND removed_at IS NULL", uid);
  const others = q.all<{ id: string; full_name: string; birth_date: string | null; regency: string }>(d.db, "SELECT id, full_name, birth_date, regency FROM farmers WHERE id <> ?", f.id);
  const n = norm(f.full_name);
  const reports = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE farmer_id = ? AND status <> 'draft'", f.id)!.n;
  const consent = q.one<{ status: string }>(d.db, "SELECT status FROM consent_records WHERE farmer_id = ? AND purpose = 'data_collection' ORDER BY recorded_at DESC, rowid DESC LIMIT 1", f.id)?.status ?? "tidak-ada";
  return {
    catatan: "Ini hanya struktur data; identitas petani tidak dikirim.",
    kolomIdentitas: { namaLengkap: filled(f.full_name), nik: { terisi: filled(f.nik_hash), formatValid16Digit: true }, tanggalLahir: filled(f.birth_date), perkiraanUmurTahun: age, jenisKelamin: filled(f.gender), telepon: { terisi: filled(phone), formatIndonesia: phone ? /^(\+62|62|0)8\d{7,12}$/.test(phone.replace(/[\s-]/g, "")) : false }, email: filled(f.email), pekerjaan: filled(f.occupation) },
    kolomAlamat: { provinsi: filled(f.province), kabupatenKota: filled(f.regency), kecamatan: filled(extra.districtName), desaKelurahan: filled(extra.villageName), alamatLengkap: filled(f.address), kodePos: filled(extra.postalCode) },
    usaha: { sektor: sectors, sektorUtama: f.main_sector ?? null, sektorUtamaTermasukDaftarSektor: !f.main_sector || sectors.includes(f.main_sector) },
    status: { sumberPendaftaran: f.registration_source ?? null, verifikasi: f.verification_status, persetujuanPengumpulanData: consent, punyaPendampingAktif: !!q.one(d.db, "SELECT 1 AS x FROM farmer_assignments WHERE farmer_id = ? AND status = 'active'", f.id), jumlahLaporanTerkirim: reports },
    lahan: lands.map((l) => ({ luasTerisi: l.area_m2 !== null && l.area_m2 > 0, luasM2: l.area_m2, batasGpsTersedia: !!l.geometry_json, statusVerifikasi: l.verification_status, statusKepemilikanTerisi: filled(l.tenure), komoditasTerisi: filled(l.commodity), penggunaanUtamaTerisi: filled(l.main_usage) })),
    unitUsaha: units.map((u) => { const c = comms(u.id); return { sektor: u.sector, statusOperasionalTerisi: filled(u.operational_status), jenisUsahaTerisi: filled(u.business_type), jumlahKomoditas: c.length, komoditasTanpaSatuanProduksi: c.filter((x) => !filled(x.production_unit)).length, sektorTermasukSektorPetani: !u.sector || sectors.length === 0 || sectors.includes(u.sector) }; }),
    sinyalDataGanda: {
      namaDanTanggalLahirSamaPersis: others.filter((o) => norm(o.full_name) === n && !!f.birth_date && o.birth_date === f.birth_date).length,
      namaSamaDiKabupatenSama: others.filter((o) => norm(o.full_name) === n && o.regency === f.regency).length,
      catatan: "Dihitung server dari nama ternormalisasi; NIK ganda sudah ditolak sistem saat pendaftaran.",
    },
  };
}
export function farmerProgressPayload(d: Deps, farmerId: string) {
  const reps = q.all<{ id: string; type: string; date: string; title: string; outcome: string; follow_up: string; review_status: string; status: string }>(d.db,
    "SELECT id, type, date, title, outcome, follow_up, review_status, status FROM activity_reports WHERE farmer_id = ? AND status <> 'draft' ORDER BY date DESC, created_at DESC LIMIT 30", farmerId);
  const cat = (id: string) => { const r = q.one<{ output_json: string }>(d.db, "SELECT output_json FROM ai_results WHERE report_id = ? AND kind = 'report' ORDER BY created_at DESC LIMIT 1", id); try { return r ? (JSON.parse(r.output_json) as { category?: string }).category ?? null : null; } catch { return null; } };
  return { jumlahLaporan: reps.length, laporan: reps.reverse().map((r) => ({ tanggal: r.date, tipe: getActivityType(r.type)?.label ?? r.type, kategoriAI: cat(r.id), judul: redactText(r.title), hasil: redactText(r.outcome), tindakLanjut: redactText(r.follow_up), statusTinjauan: r.review_status })) };
}

/** Antre tinjauan AI petani. Idempoten: bila sudah ada yang antre untuk jenis yang sama, tidak menambah. Kegagalan tidak mengganggu pemanggil. */
export function enqueueFarmerReview(d: Deps, farmerId: string, kind: FarmerAiKind, actor: Actor | null): string | null {
  if (q.one(d.db, "SELECT 1 AS x FROM farmer_ai_reviews WHERE farmer_id = ? AND kind = ? AND status IN ('queued','running')", farmerId, kind)) return null;
  const av = aiAvailability(d, "report"); const id = uuid(); const now = d.now().toISOString();
  q.run(d.db, "INSERT INTO farmer_ai_reviews(id,farmer_id,kind,status,last_error,requested_by,created_at,finished_at) VALUES (?,?,?,?,?,?,?,?)", id, farmerId, kind, av.available ? "queued" : "unavailable", av.reason, actor?.id ?? null, now, av.available ? null : now);
  return id;
}
export function safeEnqueueFarmerReview(d: Deps, farmerId: string, actor: Actor | null) {
  try { enqueueFarmerReview(d, farmerId, "data", actor); } catch (e) { audit(d.db, actor, "ai.farmer.enqueue_failed", "farmer", farmerId, { error: (e as Error).message.slice(0, 200) }, d.now()); }
}

export async function runFarmerReview(d: Deps, id: string) {
  const r = q.one<ReviewRow>(d.db, "SELECT * FROM farmer_ai_reviews WHERE id = ?", id); if (!r || r.status !== "queued") return;
  q.run(d.db, "UPDATE farmer_ai_reviews SET status='running', attempts = attempts + 1, started_at = ? WHERE id = ? AND status='queued'", d.now().toISOString(), id);
  const done = (status: string, out: Partial<{ output: string; model: string; pv: string; err: string }>) =>
    q.run(d.db, "UPDATE farmer_ai_reviews SET status=?, output_json=?, model=?, prompt_version=?, last_error=?, finished_at=? WHERE id=?", status, out.output ?? null, out.model ?? null, out.pv ?? null, out.err?.slice(0, 500) ?? null, d.now().toISOString(), id);
  try {
    const f = q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", r.farmer_id); if (!f) { done("failed", { err: "Petani tidak ditemukan." }); return; }
    const kind = AGENT[r.kind];
    const payload = r.kind === "data" ? farmerDataPayload(d, f) : farmerProgressPayload(d, f.id);
    if (r.kind === "progress" && (payload as { jumlahLaporan: number }).jumlahLaporan === 0) { done("unavailable", { err: "Belum ada laporan terkirim untuk diringkas." }); return; }
    const res = await callAgent(d, kind, { task: "report", system: SYSTEM[kind], user: `${r.kind === "data" ? "Struktur data petani" : "Daftar laporan kegiatan petani"}:\n${JSON.stringify(payload, null, 2)}`, schemaName: SCHEMA_NAME[kind], jsonSchema: SCHEMAS[kind] as unknown as Record<string, unknown> });
    tx(d.db, () => {
      done("succeeded", { output: JSON.stringify(res.output), model: res.resp.model, pv: res.promptVersion });
      audit(d.db, null, "ai.farmer.succeeded", "farmer", r.farmer_id, { kind: r.kind, model: res.resp.model, tokensIn: res.resp.inputTokens, tokensOut: res.resp.outputTokens }, d.now());
    });
  } catch (e) {
    const retry = (e instanceof SchemaError || (e instanceof AiError && e.kind === "invalid_json")) && r.attempts + 1 < 2;
    if (retry) { q.run(d.db, "UPDATE farmer_ai_reviews SET status='queued', last_error=? WHERE id=?", (e as Error).message.slice(0, 500), id); return; }
    done(e instanceof AiError && e.kind === "not_configured" ? "unavailable" : "failed", { err: e instanceof AiError ? `${e.kind}: ${e.message}` : (e as Error).message });
  }
}
export async function processFarmerReviews(d: Deps, limit = 10): Promise<number> {
  q.run(d.db, "UPDATE farmer_ai_reviews SET status='queued' WHERE status='running' AND started_at < ?", new Date(d.now().getTime() - 10 * 60000).toISOString());
  let n = 0;
  for (let i = 0; i < limit; i++) { const j = q.one<{ id: string }>(d.db, "SELECT id FROM farmer_ai_reviews WHERE status='queued' ORDER BY created_at, rowid LIMIT 1"); if (!j) break; await runFarmerReview(d, j.id); n++; }
  return n;
}

const view = (r: ReviewRow | null) => r ? { id: r.id, status: r.status, output: r.output_json ? JSON.parse(r.output_json) as Record<string, unknown> : null, model: r.model, promptVersion: r.prompt_version, error: r.last_error, requestedAt: r.created_at, finishedAt: r.finished_at } : null;
const latest = (d: Deps, farmerId: string, kind: FarmerAiKind) => q.one<ReviewRow>(d.db, "SELECT * FROM farmer_ai_reviews WHERE farmer_id = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", farmerId, kind);
export function farmerAiReviews(d: Deps, user: User | null, farmerId: string) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  return { data: view(latest(d, farmerId, "data")), progress: view(latest(d, farmerId, "progress")), available: aiAvailability(d, "report") };
}
export function requestFarmerAiReview(d: Deps, user: User | null, farmerId: string, kind: unknown) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  if (kind !== "data" && kind !== "progress") throw bad("Jenis tinjauan AI tidak dikenal.", { kind: "data | progress" });
  enqueueFarmerReview(d, farmerId, kind, u);
  audit(d.db, u, "ai.farmer.request", "farmer", farmerId, { kind }, d.now());
  return farmerAiReviews(d, u, farmerId);
}
