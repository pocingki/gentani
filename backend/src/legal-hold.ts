// Legal hold: menahan berkas/data dari purge retensi selama sengketa/pemeriksaan. Dipasang/dilepas operator lewat CLI, selalu dengan alasan
// dan tercatat di audit. Tabel legal_holds tidak dapat dihapus (trigger DB); pelepasan = catatan released_at.
import type { Db } from "./db";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";

export class HoldError extends Error {}
export type HoldScope = "farmer" | "land" | "report" | "registration" | "file";
export function placeHold(db: Db, i: { scope: HoldScope; scopeId: string; reason: string; reference?: string }, actor: string, now = new Date()) {
  if (!["farmer", "land", "report", "registration", "file"].includes(i.scope)) throw new HoldError("scope: farmer|land|report|registration|file");
  if (!i.scopeId || i.scopeId.length > 80) throw new HoldError("ID cakupan wajib.");
  if (!i.reason || i.reason.trim().length < 5) throw new HoldError("Alasan wajib (min. 5 karakter).");
  return tx(db, () => {
    const id = uuid();
    q.run(db, "INSERT INTO legal_holds(id,scope_type,scope_id,reason,reference,placed_by,placed_at) VALUES (?,?,?,?,?,?,?)", id, i.scope, i.scopeId, i.reason.trim().slice(0, 500), i.reference?.slice(0, 200) ?? null, actor.slice(0, 80), now.toISOString());
    audit(db, null, "legal_hold.place", "legal_hold", id, { scope: i.scope, scopeId: i.scopeId, reference: i.reference ?? null, actor: actor.slice(0, 80) }, now);
    return id;
  });
}
export function releaseHold(db: Db, holdId: string, reason: string, actor: string, now = new Date()) {
  if (!reason || reason.trim().length < 5) throw new HoldError("Alasan pelepasan wajib.");
  return tx(db, () => {
    const n = Number(q.run(db, "UPDATE legal_holds SET released_by = ?, released_at = ?, release_reason = ? WHERE id = ? AND released_at IS NULL", actor.slice(0, 80), now.toISOString(), reason.trim().slice(0, 500), holdId).changes);
    if (!n) throw new HoldError("Hold tidak ditemukan atau sudah dilepas.");
    audit(db, null, "legal_hold.release", "legal_hold", holdId, { reason: reason.trim().slice(0, 500), actor: actor.slice(0, 80) }, now);
  });
}
export const activeHolds = (db: Db) => q.all<{ id: string; scope_type: string; scope_id: string; reason: string; placed_at: string }>(db, "SELECT id, scope_type, scope_id, reason, placed_at FROM legal_holds WHERE released_at IS NULL ORDER BY placed_at");

/** Kondisi SQL "tidak sedang di bawah legal hold" per sumber berkas (alias tabel berkas = f). */
const H = (scope: HoldScope, expr: string) => `EXISTS (SELECT 1 FROM legal_holds h WHERE h.released_at IS NULL AND h.scope_type = '${scope}' AND h.scope_id = ${expr})`;
export const NOT_HELD: Record<"land_photo" | "activity_attachment" | "consent_evidence" | "registration_document" | "contribution_photo", string> = {
  activity_attachment: `NOT (${H("file", "f.id")} OR ${H("report", "f.report_id")} OR ${H("farmer", "(SELECT r2.farmer_id FROM activity_reports r2 WHERE r2.id = f.report_id)")})`,
  land_photo: `NOT (${H("file", "f.id")} OR ${H("land", "f.land_id")} OR ${H("farmer", "(SELECT l2.farmer_id FROM lands l2 WHERE l2.id = f.land_id)")})`,
  consent_evidence: `NOT (${H("file", "f.id")} OR ${H("farmer", "f.farmer_id")})`,
  contribution_photo: `NOT (${H("file", "f.id")} OR ${H("farmer", "(CASE WHEN f.source_type = 'farmer' THEN f.source_id ELSE (SELECT b2.farmer_id FROM business_units b2 WHERE b2.id = f.source_id) END)")})`,
  registration_document: `NOT (${H("file", "f.id")} OR ${H("registration", "f.registration_id")})`,
};
