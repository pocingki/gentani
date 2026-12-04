// Seed. Super admin dibuat dari env (tanpa kata sandi bawaan). Data demo HANYA dengan --demo dan jelas berlabel (@demo.ipit.local, aturan is_demo=1).
import { randomBytes } from "node:crypto";
import { loadConfig } from "./config";
import { createDeps } from "./bootstrap";
import { createUser } from "./auth";
import { q } from "./db";
import { createFarmer } from "./farmers";
import { createLand, createUnit, createCommodity, createCycle } from "./master";
import { createRule } from "./reward";
import type { Deps } from "./types";

export async function seedAdmin(d: Deps, email: string, password: string, name = "Super Admin") {
  if (q.one(d.db, "SELECT 1 FROM users WHERE email = ?", email.toLowerCase())) return null;
  return createUser(d.db, { email, name, password, role: "super_admin" }, d.now());
}
/** Data contoh untuk demonstrasi. Seluruh isian fiktif; NIK sintetis; nominal reward adalah contoh konfigurasi, bukan kebijakan program. */
export async function seedDemo(d: Deps, password: string) {
  const adm = q.one<{ id: string }>(d.db, "SELECT id FROM users WHERE role = 'super_admin' ORDER BY created_at LIMIT 1");
  if (!adm) throw new Error("Buat super admin lebih dulu.");
  const prov = "Provinsi Demo";
  const mk = (n: string, role: "provincial_admin" | "reviewer" | "youth_companion", extra: { reviewLimitIdr?: number } = {}) => q.one<{ id: string }>(d.db, "SELECT id FROM users WHERE email = ?", `${n}@demo.ipit.local`) ? null : createUser(d.db, { email: `${n}@demo.ipit.local`, name: `Demo ${n}`, password, role, province: prov, reviewLimitIdr: extra.reviewLimitIdr ?? null }, d.now());
  await mk("admin-provinsi", "provincial_admin"); await mk("reviewer", "reviewer", { reviewLimitIdr: 500000 }); const c1 = await mk("pendamping-1", "youth_companion"); await mk("pendamping-2", "youth_companion");
  const sa = { id: adm.id, email: "", name: "Super Admin", role: "super_admin" as const, province: null, reviewLimitIdr: null };
  const types = ["pendampingan-budidaya", "penanaman", "pemupukan"];
  for (const t of types) {
    try { createRule(d, sa, { ruleKey: `demo-${t}`, activityType: t, minAttachments: 1, minEvidenceScore: 60, amountIdr: 25000, periodUnit: "week", periodLimit: 3, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01", isDemo: true }); } catch { /* sudah ada */ }
  }
  if (c1 && !q.one(d.db, "SELECT 1 FROM farmers WHERE full_name = 'Petani Demo A'")) {
    const comp = { id: c1.id, email: c1.email, name: c1.name, role: "youth_companion" as const, province: prov, reviewLimitIdr: null };
    // Persetujuan SINTETIS untuk petani fiktif (rujukan "DEMO-SINTETIS"); bukan catatan persetujuan orang nyata.
    const demoConsent = (purpose: string) => ({ purpose, status: "granted", method: "tertulis", noticeVersion: process.env.CONSENT_NOTICE_VERSION || "draft-0.1", givenOn: d.now().toISOString().slice(0, 10), evidenceRef: "DEMO-SINTETIS" });
    const f = createFarmer(d, comp, { fullName: "Petani Demo A", nik: "9999000000000001", provinceName: prov, regencyName: "Kabupaten Demo", birthDate: "1980-01-01", consents: [demoConsent("data_collection"), demoConsent("ai_processing")] });
    createLand(d, comp, f.id, { name: "Lahan Demo A1", lat: -6.9, lng: 107.6, areaM2: 5000 });
    const u = createUnit(d, comp, f.id, { name: "Unit Demo A", sector: "pertanian" }); const cm = createCommodity(d, comp, u.id, { name: "Padi" }); createCycle(d, comp, cm.id, { label: "Musim Demo 1" });
  }
}
if (process.argv[1]?.endsWith("seed.ts")) {
  const cfg = loadConfig(); const d = createDeps(cfg);
  const email = process.env.SEED_ADMIN_EMAIL, pw = process.env.SEED_ADMIN_PASSWORD;
  if (email && pw) { const u = await seedAdmin(d, email, pw, process.env.SEED_ADMIN_NAME); console.log(u ? `Super admin dibuat: ${email}` : "Super admin sudah ada."); }
  else console.log("SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD tidak diisi: super admin tidak dibuat.");
  if (process.argv.includes("--demo")) {
    if (cfg.env === "production") { console.error("--demo ditolak di produksi."); process.exit(1); }
    const dp = process.env.SEED_DEMO_PASSWORD ?? randomBytes(9).toString("base64url");
    await seedDemo(d, dp); console.log(`Data demo dibuat (akun @demo.ipit.local). Kata sandi demo: ${process.env.SEED_DEMO_PASSWORD ? "(dari SEED_DEMO_PASSWORD)" : dp}`);
  }
}
