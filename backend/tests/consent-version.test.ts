// Versi teks persetujuan petani: server produksi WAJIB menegakkan versi yang sama dengan teks yang ditampilkan aplikasi.
// Kejadian 2026-12-05: env VPS draft-0.2, aplikasi draft-0.1 → setiap pendaftaran petani ditolak "Catatan persetujuan belum valid".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../src/config";
import { fromWizardConsent } from "../src/consent";
import { CONSENT_TEXT_VERSION } from "../../src/config/farmers";

const k = Buffer.alloc(32, 9).toString("base64");
const prod = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: k, HMAC_KEY: k, DATA_ENC_KEYS: `p:${k}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://x.example" };

test("CONSENT-VERSION: produksi menolak start bila CONSENT_NOTICE_VERSION ≠ versi teks di aplikasi; versi sama → payload aplikasi diterima", () => {
  assert.throws(() => loadConfig({ ...prod, CONSENT_NOTICE_VERSION: "draft-0.2" }), /tidak sama dengan versi teks persetujuan di aplikasi/);
  const cfg = loadConfig({ ...prod, CONSENT_NOTICE_VERSION: CONSENT_TEXT_VERSION });
  assert.equal(cfg.consent.noticeVersion, CONSENT_TEXT_VERSION);
  const today = new Date().toISOString().slice(0, 10);
  // payload persis seperti src/features/ipit/farmers/payload.ts
  const c = fromWizardConsent({ cfg, now: () => new Date() }, { informed: true, given: true, consentDate: today, method: "tertulis", methodNote: null, textVersion: CONSENT_TEXT_VERSION });
  assert.equal(c.status, "granted"); assert.equal(c.noticeVersion, CONSENT_TEXT_VERSION);
  // contoh env deploy/staging memakai versi yang sama dengan aplikasi
  for (const f of ["../deploy/env/backend.staging.env.example", "../docs/staging/staging.env.example"]) {
    const v = /^CONSENT_NOTICE_VERSION=(\S+)/m.exec(readFileSync(join(import.meta.dirname, "..", f), "utf8"))?.[1];
    assert.equal(v, CONSENT_TEXT_VERSION, f);
  }
});
