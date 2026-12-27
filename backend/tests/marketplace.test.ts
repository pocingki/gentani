// MARKETPLACE TaniPasar (keputusan pemilik 2026-12-27): layanan terpisah; anggota masuk lewat menu Marketplace (SSO HMAC).
// Token hanya membawa nomor anggota, nama, peran, provinsi, dan petani dampingan AKTIF (nama + lahan + kabupaten). Data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, timingSafeEqual } from "node:crypto";
import { makeWorld, farmerFor } from "./helpers";
import { marketplaceSso, SSO_TTL_SEC } from "../src/marketplace";
import { marketplaceConfig } from "../src/config";
import type { HttpError } from "../src/http";

const SECRET = "rahasia-uji-tanipasar-minimal-32-karakter!!";
const cfg = { marketplace: { url: "https://pasar.uji.id", ssoSecret: Buffer.from(SECRET) } };

/** Salinan verifikasi sisi TaniPasar (src/sso.ts): format dan tanda tangan harus cocok. */
function verify(url: string) {
  const token = new URL(url).hash.replace(/^#t=/, "");
  const [v, p, s] = token.split(".");
  assert.equal(v, "v1");
  const want = createHmac("sha256", Buffer.from(SECRET)).update(`v1.${p}`).digest();
  assert.ok(timingSafeEqual(Buffer.from(s!, "base64url"), want), "tanda tangan cocok");
  return JSON.parse(Buffer.from(p!, "base64url").toString("utf8"));
}

test("MARKETPLACE-SSO: token berisi anggota + petani dampingan aktif sendiri, tanpa NIK; berlaku 2 menit; URL di fragmen", async () => {
  const w = await makeWorld({ cfg });
  const mine = farmerFor(w, w.c1, 1); farmerFor(w, w.c2, 2);
  const r = marketplaceSso(w.d, w.c1);
  assert.match(r.url, /^https:\/\/pasar\.uji\.id\/sso#t=v1\./);
  const c = verify(r.url);
  assert.equal(c.iss, "gentani"); assert.equal(c.aud, "tanipasar"); assert.equal(c.sub, w.c1.id);
  assert.match(c.mn, /^GTN-32-26-\d{6}$/); assert.equal(c.role, "youth_companion");
  assert.equal(c.exp - c.iat, SSO_TTL_SEC); assert.ok(c.jti.length >= 16);
  assert.deepEqual(c.farmers.map((f: { id: string }) => f.id), [mine.f.id], "hanya petani dampingan sendiri");
  assert.equal(c.farmers[0].lands[0].ha, 0.4, "4000 m² = 0,4 ha");
  const raw = JSON.stringify(c);
  for (const banned of ["3201000000000001", "nik", "phone", "address", "email"]) assert.ok(!raw.toLowerCase().includes(banned), `tidak memuat ${banned}`);
  assert.notEqual(verify(marketplaceSso(w.d, w.c1).url).jti, c.jti, "jti baru tiap kali");
  assert.deepEqual(verify(marketplaceSso(w.d, w.sa).url).farmers, [], "Super Admin tanpa daftar petani");
});

test("MARKETPLACE-SSO: belum dikonfigurasi → 503; konfigurasi produksi wajib https dan rahasia lewat berkas", async () => {
  const w = await makeWorld({ cfg: { marketplace: null } });
  const e = (() => { try { marketplaceSso(w.d, w.c1); } catch (x) { return x as HttpError; } return null; })();
  assert.equal(e?.status, 503); assert.equal(e?.code, "MARKETPLACE_OFF");
  const rf = () => SECRET;
  assert.equal(marketplaceConfig({}, rf, true), null);
  assert.throws(() => marketplaceConfig({ TANIPASAR_URL: "https://pasar.uji.id" }, rf, false), /bersamaan/);
  assert.throws(() => marketplaceConfig({ TANIPASAR_URL: "http://pasar.uji.id", TANIPASAR_SSO_SECRET_FILE: "/run/s" }, rf, true), /https/);
  assert.throws(() => marketplaceConfig({ TANIPASAR_URL: "https://pasar.uji.id", TANIPASAR_SSO_SECRET: SECRET }, rf, true), /berkas/);
  assert.throws(() => marketplaceConfig({ TANIPASAR_URL: "https://pasar.uji.id", TANIPASAR_SSO_SECRET: "pendek" }, rf, false), /32/);
  assert.equal(marketplaceConfig({ TANIPASAR_URL: "https://pasar.uji.id/", TANIPASAR_SSO_SECRET_FILE: "/run/s" }, rf, true)?.url, "https://pasar.uji.id");
});
