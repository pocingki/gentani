// Notifikasi operasional nyata. Dibuat di dalam transaksi peristiwa sumbernya (bila transaksi gagal, notifikasi ikut batal).
// Hanya pemilik notifikasi yang dapat membaca/menandainya. Tidak ada notifikasi buatan/contoh.
import type { Deps } from "./types";
import { q } from "./db";
import { uuid } from "./crypto";
import { require_, type User } from "./auth";
import { notFound } from "./http";

export type NotifyInput = { kind: string; title: string; body: string; link?: string | null; entityType?: string; entityId?: string };
/** Membuat notifikasi untuk setiap penerima unik (aktor sendiri tidak diberi notifikasi atas tindakannya). */
export function notify(d: Pick<Deps, "db" | "now">, recipients: (string | null | undefined)[], n: NotifyInput, actorId?: string) {
  const ids = [...new Set(recipients.filter((x): x is string => !!x && x !== actorId))];
  const at = d.now().toISOString();
  for (const uid of ids) {
    if (!q.one(d.db, "SELECT 1 FROM users WHERE id = ? AND active = 1", uid)) continue;
    q.run(d.db, "INSERT INTO notifications(id,user_id,kind,title,body,link,entity_type,entity_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      uuid(), uid, n.kind, n.title.slice(0, 160), n.body.slice(0, 600), n.link ?? null, n.entityType ?? null, n.entityId ?? null, at);
  }
  return ids.length;
}
type Row = { id: string; kind: string; title: string; body: string; link: string | null; created_at: string; read_at: string | null };
const view = (r: Row) => ({ id: r.id, kind: r.kind, title: r.title, description: r.body, link: r.link, date: r.created_at, read: r.read_at !== null });
export function latestNotifications(d: Pick<Deps, "db">, userId: string, limit = 5) {
  return q.all<Row>(d.db, "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?", userId, limit).map(view);
}
export function listNotifications(d: Deps, user: User | null, p: { page?: number; pageSize?: number; unreadOnly?: boolean }) {
  const u = require_(user, "dashboard:read");
  const pageSize = Math.min(50, Math.max(1, Math.trunc(p.pageSize ?? 20))); const page = Math.max(1, Math.trunc(p.page ?? 1));
  const where = `user_id = ?${p.unreadOnly ? " AND read_at IS NULL" : ""}`;
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM notifications WHERE ${where}`, u.id)!.n;
  const items = q.all<Row>(d.db, `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`, u.id, pageSize, (page - 1) * pageSize).map(view);
  return { items, total, page, pageSize, unread: unreadOf(d, u.id) };
}
const unreadOf = (d: Pick<Deps, "db">, uid: string) => q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", uid)!.n;
export function unreadCount(d: Deps, user: User | null) { const u = require_(user, "dashboard:read"); return { count: unreadOf(d, u.id) }; }
export function markRead(d: Deps, user: User | null, id: string) {
  const u = require_(user, "dashboard:read");
  const r = q.one<Row & { user_id: string }>(d.db, "SELECT * FROM notifications WHERE id = ?", id);
  if (!r || r.user_id !== u.id) throw notFound("Notifikasi"); // milik pengguna lain = tidak ditemukan (tanpa bocoran keberadaan)
  if (!r.read_at) q.run(d.db, "UPDATE notifications SET read_at = ? WHERE id = ?", d.now().toISOString(), id);
  return { ...view({ ...r, read_at: r.read_at ?? d.now().toISOString() }), unread: unreadOf(d, u.id) };
}
export function markAllRead(d: Deps, user: User | null) {
  const u = require_(user, "dashboard:read");
  q.run(d.db, "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", d.now().toISOString(), u.id);
  return { unread: 0 };
}
