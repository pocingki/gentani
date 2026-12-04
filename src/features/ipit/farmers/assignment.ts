import { DEFAULT_MAX_ACTIVE_FARMERS } from "@/config/farmers";
import type { AssignmentRecord, CapacityRequestInput, CompanionCapacity, CompanionRef, MutationErrorCode } from "./types";

/**
 * ATURAN PENUGASAN PENDAMPING (cermin untuk UX; server menegakkan).
 * Penegakan sebenarnya WAJIB di backend, dalam transaksi dengan kontrol konkurensi
 * (mis. kunci baris/versi pada pendamping dan petani) sehingga dua permintaan serentak tidak melampaui kapasitas.
 * Fungsi di sini bersifat murni dan tidak menjadi otoritas.
 *
 *  1. Satu petani hanya punya satu pendamping AKTIF pada satu waktu.
 *  2. Riwayat penugasan lama tidak pernah dihapus atau ditimpa.
 *  3. Pendamping default maksimal DEFAULT_MAX_ACTIVE_FARMERS petani aktif; dapat meminta tambahan kapasitas.
 *  4. Setiap perubahan mencatat aktor, waktu, dan alasan.
 */
export { DEFAULT_MAX_ACTIVE_FARMERS };

export const remainingCapacity = (c: CompanionCapacity) => Math.max(0, c.maxActiveFarmers - c.activeFarmers);
export const hasCapacity = (c: CompanionCapacity) => remainingCapacity(c) > 0;

export const activeAssignment = (history: AssignmentRecord[]) => history.find((a) => a.status === "aktif") ?? null;

/** Invarian: paling banyak satu penugasan aktif dan yang aktif tidak punya endedAt. */
export function isHistoryConsistent(history: AssignmentRecord[]): boolean {
  const active = history.filter((a) => a.status === "aktif");
  if (active.length > 1) return false;
  return history.every((a) => (a.status === "aktif") === (a.endedAt === null));
}

type Violation = { ok: false; code: MutationErrorCode; message: string };

export function validateAssignmentChange(
  history: AssignmentRecord[],
  target: CompanionCapacity,
  reason: string,
): { ok: true } | Violation {
  if (reason.trim().length < 5)
    return { ok: false, code: "REASON_REQUIRED", message: "Alasan penugasan wajib diisi (minimal 5 karakter)." };
  if (activeAssignment(history)?.companion.id === target.companionId)
    return { ok: false, code: "SAME_COMPANION", message: "Petani sudah ditugaskan kepada pendamping ini." };
  if (!hasCapacity(target))
    return { ok: false, code: "CAPACITY_FULL", message: "Kapasitas pendamping tujuan sudah penuh. Ajukan tambahan kapasitas terlebih dahulu." };
  return { ok: true };
}

/**
 * Menerapkan penugasan ulang TANPA menghapus riwayat: penugasan aktif ditutup (endedAt, endedReason)
 * dan penugasan baru ditambahkan. Mengembalikan array baru.
 */
export function applyAssignment(
  history: AssignmentRecord[],
  companion: CompanionRef,
  actor: string,
  reason: string,
  now: Date,
  newId: string,
): AssignmentRecord[] {
  const iso = now.toISOString();
  const closed = history.map((a) =>
    a.status === "aktif" ? { ...a, status: "berakhir" as const, endedAt: iso, endedReason: reason } : a,
  );
  return [
    { id: newId, companion, startedAt: iso, endedAt: null, status: "aktif", assignedBy: actor, reason, endedReason: null },
    ...closed,
  ];
}

export function validateCapacityRequest(
  current: CompanionCapacity,
  input: CapacityRequestInput,
): { ok: true } | { ok: false; message: string } {
  if (!Number.isInteger(input.requestedMax) || input.requestedMax <= current.maxActiveFarmers)
    return { ok: false, message: `Kapasitas yang diminta harus lebih besar dari batas saat ini (${current.maxActiveFarmers}).` };
  if (input.reason.trim().length < 10)
    return { ok: false, message: "Jelaskan alasan permintaan tambahan kapasitas (minimal 10 karakter)." };
  if (current.pendingIncreaseRequest)
    return { ok: false, message: "Masih ada permintaan tambahan kapasitas yang menunggu keputusan." };
  return { ok: true };
}
