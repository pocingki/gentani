// Operasi kunci: status pemakaian kunci per kid dan rotasi (enkripsi ulang field + berkas ke kunci aktif; opsional hitung ulang indeks buta NIK).
// Prosedur rotasi lengkap ada di docs/DATA-PROTECTION-IMPLEMENTATION.md §Rotasi kunci.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { hmac } from "./crypto";
import { audit } from "./audit";
import { ENCRYPTED_FARMER_FIELDS, decFarmerField, encFarmerField, storedKid } from "./pii";
import { isEncryptedStore } from "./storage";
import { KeyRing } from "./keys";

type FarmerEncRow = { id: string; nik_enc: string; phone: string | null; address: string | null; email: string | null; address_extra: string | null };
const REG_FIELDS = ["nik_enc", "profile_enc"] as const;
const regAad = (f: string, id: string) => `youth_registrations.${f}:${id}`;
const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };

/** Hitungan nilai tersimpan per kunci ("v2:<kid>" | "v1" | "plain") — field petani dan objek berkas. Tidak mengungkap isi. */
export async function keyStatus(d: Pick<Deps, "db" | "cfg" | "store">) {
  const fields: Record<string, number> = {}; const files: Record<string, number> = {};
  for (const r of q.all<FarmerEncRow>(d.db, "SELECT id, nik_enc, phone, address, email, address_extra FROM farmers")) for (const f of ENCRYPTED_FARMER_FIELDS) { const k = storedKid(r[f]); if (k) bump(fields, `${f}:${k}`); }
  for (const r of q.all<Record<string, string>>(d.db, "SELECT nik_enc, profile_enc FROM youth_registrations")) for (const f of REG_FIELDS) { const k = storedKid(r[f] ?? null); if (k) bump(fields, `registration.${f}:${k}`); }
  for (const r of q.all<{ secret_enc: string }>(d.db, "SELECT secret_enc FROM user_mfa")) { const k = storedKid(r.secret_enc); if (k) bump(fields, `user_mfa.secret_enc:${k}`); }
  for (const r of q.all<{ findings_enc: string | null }>(d.db, "SELECT findings_enc FROM registration_checks")) { const k = storedKid(r.findings_enc); if (k) bump(fields, `registration_checks.findings_enc:${k}`); }
  let missing = 0;
  if (isEncryptedStore(d.store)) for (const a of q.all<{ storage_key: string }>(d.db, "SELECT storage_key FROM stored_files WHERE purged_at IS NULL")) {
    const raw = await d.store.getRaw(a.storage_key); if (!raw) { missing++; continue; } bump(files, KeyRing.blobKid(raw) ?? "plain");
  }
  const active = d.cfg.keyring.activeKid;
  // MAC persetujuan keputusan pemilik program TIDAK di-MAC ulang saat rotasi (itu sama dengan memalsukan persetujuan). Kunci yang dirujuk WAJIB dipertahankan.
  const hasApprovals = !!q.one(d.db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='decision_approvals'");
  const approvalMacKids = hasApprovals ? Object.fromEntries(q.all<{ kid: string; n: number }>(d.db, "SELECT mac_kid AS kid, COUNT(*) AS n FROM decision_approvals GROUP BY mac_kid").map((r) => [r.kid, r.n])) : {};
  const stale = Object.entries(fields).filter(([k]) => !k.endsWith(`v2:${active}`)).reduce((a, [, n]) => a + n, 0) + Object.entries(files).filter(([k]) => k !== active).reduce((a, [, n]) => a + n, 0);
  return { activeKid: active, availableKids: d.cfg.keyring.kids(), fields, files, missingFiles: missing, notOnActiveKey: stale, approvalMacKids, retainKidsForApprovals: Object.keys(approvalMacKids),
    note: stale ? "Ada data yang belum memakai kunci aktif: jalankan keys:rotate sebelum membuang kunci lama dari DATA_ENC_KEYS." : "Semua data memakai kunci aktif; kunci lama boleh dibuang dari DATA_ENC_KEYS (simpan arsipnya sesuai SOP)." };
}

/**
 * Rotasi: enkripsi ulang NIK/telepon/alamat dan setiap berkas bukti ke kunci AKTIF. rehashNik=true juga menghitung ulang nik_hash
 * dengan HMAC_KEY saat ini (dipakai saat HMAC_KEY diganti; NIK didekripsi lalu di-HMAC ulang). Idempoten: data yang sudah memakai kunci aktif dilewati.
 */
export async function rotateKeys(d: Deps, o: { rehashNik?: boolean; actor: string }) {
  const active = d.cfg.keyring.activeKid; const counts = { fields: 0, nikRehashed: 0, files: 0, filesSkipped: 0 };
  tx(d.db, () => {
    for (const r of q.all<FarmerEncRow & { nik_hash: string }>(d.db, "SELECT id, nik_enc, nik_hash, phone, address, email, address_extra FROM farmers")) {
      const sets: string[] = []; const p: unknown[] = [];
      for (const f of ENCRYPTED_FARMER_FIELDS) {
        const v = r[f]; if (v === null || storedKid(v) === `v2:${active}`) continue;
        sets.push(`${f} = ?`); p.push(encFarmerField(d.cfg, f, r.id, decFarmerField(d.cfg, f, r.id, v))); counts.fields++;
      }
      if (o.rehashNik) { const h = hmac(d.cfg.hmacKey, decFarmerField(d.cfg, "nik_enc", r.id, r.nik_enc)!); if (h !== r.nik_hash) { sets.push("nik_hash = ?"); p.push(h); counts.nikRehashed++; } }
      if (sets.length) q.run(d.db, `UPDATE farmers SET ${sets.join(", ")} WHERE id = ?`, ...p, r.id); // tanpa menaikkan version: perubahan kriptografis, bukan perubahan data
    }
    for (const r of q.all<{ id: string; nik_enc: string; nik_hash: string; profile_enc: string }>(d.db, "SELECT id, nik_enc, nik_hash, profile_enc FROM youth_registrations")) {
      const sets: string[] = []; const p: unknown[] = [];
      for (const f of REG_FIELDS) { const v = r[f]; if (storedKid(v) === `v2:${active}`) continue; sets.push(`${f} = ?`); p.push(d.cfg.keyring.encryptField(d.cfg.keyring.decryptField(v, regAad(f, r.id)), regAad(f, r.id))); counts.fields++; }
      if (o.rehashNik) { const h = hmac(d.cfg.hmacKey, d.cfg.keyring.decryptField(r.nik_enc, regAad("nik_enc", r.id))); if (h !== r.nik_hash) { sets.push("nik_hash = ?"); p.push(h); counts.nikRehashed++; } }
      if (sets.length) q.run(d.db, `UPDATE youth_registrations SET ${sets.join(", ")} WHERE id = ?`, ...p, r.id);
    }
    // Temuan pemeriksaan otomatis pendaftaran (memuat hasil bacaan KTP).
    for (const r of q.all<{ id: string; findings_enc: string | null }>(d.db, "SELECT id, findings_enc FROM registration_checks WHERE findings_enc IS NOT NULL")) {
      if (storedKid(r.findings_enc) === `v2:${active}`) continue; const aad = `registration_checks.findings_enc:${r.id}`;
      q.run(d.db, "UPDATE registration_checks SET findings_enc = ? WHERE id = ?", d.cfg.keyring.encryptField(d.cfg.keyring.decryptField(r.findings_enc!, aad), aad), r.id); counts.fields++;
    }
    // Rahasia TOTP (AAD terikat user). Hanya enkripsi ulang; rahasia tidak berubah sehingga aplikasi autentikator tetap berlaku.
    for (const r of q.all<{ user_id: string; secret_enc: string }>(d.db, "SELECT user_id, secret_enc FROM user_mfa")) {
      if (storedKid(r.secret_enc) === `v2:${active}`) continue; const aad = `user_mfa:${r.user_id}`;
      q.run(d.db, "UPDATE user_mfa SET secret_enc = ? WHERE user_id = ?", d.cfg.keyring.encryptField(d.cfg.keyring.decryptField(r.secret_enc, aad), aad), r.user_id); counts.fields++;
    }
  });
  if (isEncryptedStore(d.store)) for (const a of q.all<{ storage_key: string }>(d.db, "SELECT storage_key FROM stored_files WHERE purged_at IS NULL")) {
    const before = await d.store.reencrypt(a.storage_key); if (before === null) counts.filesSkipped++; else if (before !== active) counts.files++;
  }
  audit(d.db, null, "keys.rotate", "system", null, { actor: o.actor.slice(0, 80), activeKid: active, ...counts }, d.now());
  return { activeKid: active, ...counts };
}
