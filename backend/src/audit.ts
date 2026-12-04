import { createHash } from "node:crypto";
import type { Db } from "./db";
import { q } from "./db";
import { uuid } from "./crypto";

export type Actor = { id: string; role: string } | null;
/** Audit log append-only dengan rantai hash (deteksi perubahan). Ditulis dalam transaksi pemanggil. */
export function audit(db: Db, actor: Actor, action: string, entityType: string, entityId: string | null, detail: Record<string, unknown> = {}, now = new Date()) {
  const last = q.one<{ hash: string }>(db, "SELECT hash FROM audit_logs ORDER BY seq DESC LIMIT 1");
  const prev = last?.hash ?? "GENESIS";
  const id = uuid(); const at = now.toISOString(); const d = JSON.stringify(detail);
  const hash = createHash("sha256").update([prev, id, at, actor?.id ?? "", action, entityType, entityId ?? "", d].join("|")).digest("hex");
  q.run(db, "INSERT INTO audit_logs(id, at, actor_id, actor_role, action, entity_type, entity_id, detail_json, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?,?,?)", id, at, actor?.id ?? null, actor?.role ?? null, action, entityType, entityId, d, prev, hash);
  return id;
}
/** Memverifikasi rantai hash. Mengembalikan seq pertama yang tidak cocok, atau null bila utuh. */
/** Status rantai + kepala rantai (untuk dijangkarkan di luar basis data; pemotongan ekor rantai hanya terdeteksi dengan jangkar ini). */
export function auditChainStatus(db: Db) {
  const firstBrokenSeq = verifyAuditChain(db);
  const head = db.prepare("SELECT seq, hash FROM audit_logs ORDER BY seq DESC LIMIT 1").get() as { seq: number; hash: string } | undefined;
  const entries = (db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as { n: number }).n;
  return { intact: firstBrokenSeq === null, firstBrokenSeq, entries, headSeq: head?.seq ?? null, headHash: head?.hash ?? null };
}
export function verifyAuditChain(db: Db): number | null {
  const rows = q.all<{ seq: number; id: string; at: string; actor_id: string | null; action: string; entity_type: string; entity_id: string | null; detail_json: string; prev_hash: string; hash: string }>(db, "SELECT * FROM audit_logs ORDER BY seq");
  let prev = "GENESIS";
  for (const r of rows) {
    const h = createHash("sha256").update([prev, r.id, r.at, r.actor_id ?? "", r.action, r.entity_type, r.entity_id ?? "", r.detail_json].join("|")).digest("hex");
    if (r.prev_hash !== prev || r.hash !== h) return r.seq;
    prev = r.hash;
  }
  return null;
}
