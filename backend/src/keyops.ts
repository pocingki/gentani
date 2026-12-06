// Operasi kunci: status pemakaian kunci per kid dan rotasi (enkripsi ulang field + berkas ke kunci aktif; opsional hitung ulang indeks buta NIK).
// Prosedur rotasi lengkap ada di docs/DATA-PROTECTION-IMPLEMENTATION.md §Rotasi kunci.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { hmac } from "./crypto";
import { audit } from "./audit";
import { ENCRYPTED_FARMER_FIELDS, decFarmerField, encFarmerField, storedKid } from "./pii";
import { isEncryptedStore, storageErrorText } from "./storage";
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
  let missing = 0, unreadable = 0;
  if (isEncryptedStore(d.store)) for (const a of q.all<{ storage_key: string }>(d.db, "SELECT storage_key FROM stored_files WHERE purged_at IS NULL")) {
    let raw: Buffer | null; try { raw = await d.store.getRaw(a.storage_key); } catch { unreadable++; continue; } // penyimpanan tak terjangkau ≠ "sudah memakai kunci aktif"
    if (!raw) { missing++; continue; } bump(files, KeyRing.blobKid(raw) ?? "plain");
  }
  const active = d.cfg.keyring.activeKid;
  const stale = Object.entries(fields).filter(([k]) => !k.endsWith(`v2:${active}`)).reduce((a, [, n]) => a + n, 0) + Object.entries(files).filter(([k]) => k !== active).reduce((a, [, n]) => a + n, 0);
  return { activeKid: active, availableKids: d.cfg.keyring.kids(), fields, files, missingFiles: missing, unreadableFiles: unreadable, notOnActiveKey: stale + unreadable,
    note: unreadable ? "Sebagian berkas tidak dapat dibaca dari penyimpanan: status kunci belum lengkap — JANGAN buang kunci lama." : stale ? "Ada data yang belum memakai kunci aktif: jalankan keys:rotate sebelum membuang kunci lama dari DATA_ENC_KEYS." : "Semua data memakai kunci aktif; kunci lama boleh dibuang dari DATA_ENC_KEYS (simpan arsipnya sesuai SOP)." };
}

/**
 * Rotasi: enkripsi ulang NIK/telepon/alamat dan setiap berkas bukti ke kunci AKTIF. rehashNik=true juga menghitung ulang nik_hash
 * dengan HMAC_KEY saat ini (dipakai saat HMAC_KEY diganti; NIK didekripsi lalu di-HMAC ulang). Idempoten: data yang sudah memakai kunci aktif dilewati.
 */
export async function rotateKeys(d: Deps, o: { rehashNik?: boolean; actor: string }) {
  const active = d.cfg.keyring.activeKid; const counts = { fields: 0, nikRehashed: 0, files: 0, filesSkipped: 0, filesFailed: 0 };
  const failures: { key: string; error: string }[] = [];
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
    // Rahasia TOTP (AAD terikat user). Hanya enkripsi ulang; rahasia tidak berubah sehingga aplikasi autentikator tetap berlaku.
    for (const r of q.all<{ user_id: string; secret_enc: string }>(d.db, "SELECT user_id, secret_enc FROM user_mfa")) {
      if (storedKid(r.secret_enc) === `v2:${active}`) continue; const aad = `user_mfa:${r.user_id}`;
      q.run(d.db, "UPDATE user_mfa SET secret_enc = ? WHERE user_id = ?", d.cfg.keyring.encryptField(d.cfg.keyring.decryptField(r.secret_enc, aad), aad), r.user_id); counts.fields++;
    }
  });
  // Per berkas: kegagalan (jaringan, kredensial, objek rusak) dicatat dan DILANJUTKAN; berkas gagal tetap pada kunci lama (tidak dianggap
  // selesai, tidak dihapus). Rotasi idempoten: jalankan ulang sampai filesFailed = 0 sebelum membuang kunci lama.
  if (isEncryptedStore(d.store)) for (const a of q.all<{ storage_key: string }>(d.db, "SELECT storage_key FROM stored_files WHERE purged_at IS NULL")) {
    try { const before = await d.store.reencrypt(a.storage_key); if (before === null) counts.filesSkipped++; else if (before !== active) counts.files++; }
    catch (e) { counts.filesFailed++; if (failures.length < 50) failures.push({ key: a.storage_key, error: storageErrorText(e).slice(0, 160) }); }
  }
  audit(d.db, null, "keys.rotate", "system", null, { actor: o.actor.slice(0, 80), activeKid: active, ...counts, failedKeys: failures.map((f) => f.key) }, d.now());
  return { activeKid: active, ...counts, failures, complete: counts.filesFailed === 0 };
}
