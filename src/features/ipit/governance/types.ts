/**
 * Tipe & helper murni untuk UI keputusan pemilik program (DEC-01..18) — lihat backend/openapi.yaml (/ipit/governance/*, /ipit/auth/mfa*).
 * Semua status berasal dari SERVER (status efektif yang diverifikasi setiap kali dibaca). UI tidak pernah menyimpulkan "approved" sendiri.
 */
export type ValueKind = "days" | "capacity" | "ai" | "consentVersion";
export type EffectiveStatus = "none" | "pending" | "approved" | "rejected" | "superseded" | "revoked" | "invalid" | (string & {});
export type ProposalState = "open" | "approved" | "rejected" | "withdrawn";

export type ApprovalView = { approverUserId: string; approverName: string; approverTitle: string; approvedAt: string };
export type EvidenceInfo = { available: boolean; fileName: string | null; mime: string | null; size: number | null };
export type ProposalView = {
  id: string; decisionId: string; version: number; value: Record<string, unknown>; summary: string; decidedOn: string; evidenceRef: string; evidenceSha256: string;
  contentSha256: string; requiredApprovals: number; proposedBy: string; proposedByName: string | null; proposedAt: string;
  state: ProposalState; closedAt: string | null; closeReason: string | null; closedBy: string | null; evidence: EvidenceInfo; approvals: ApprovalView[];
};
export type DecisionRecordView = {
  id: string; decisionId: string; status: string; value: Record<string, unknown> | null; summary: string | null; approverName: string | null; approverRole: string | null;
  decidedOn: string | null; evidenceRef: string | null; evidenceSha256: string | null; recordedBy: string; recordedAt: string; proposalId?: string | null; contentSha256?: string | null;
};
export type RegisterItem = {
  id: string; title: string; gateB: boolean; question: string; valueKind: ValueKind | null; effectiveStatus: EffectiveStatus; problems: string[];
  current: DecisionRecordView | null; openProposal: ProposalView | null;
};
export type Register = { items: RegisterItem[]; requiredApprovals: number };
export type DecisionDetail = RegisterItem & { history: DecisionRecordView[]; proposals: ProposalView[] };
export type GovernanceMe = {
  userId: string; canRead: boolean; canPropose: boolean; isApprover: boolean; requiredApprovals: number; mfaRequired: boolean;
  designations: { id: string; title: string; decisions: "ALL" | string[]; grantedAt: string }[];
};
/** Respons pendaftaran MFA — SEKALI tampil, hanya di state komponen. qrCodeDataUri = SVG dari backend (bukan dibuat ulang di browser). */
export type MfaEnrollment = { secret: string; otpauthUri: string; qrCodeDataUri?: string; expiresAt?: string };
/** Hanya QR SVG dari server yang diterima sebagai sumber <img> (bukan URL jaringan / skema lain). */
export const isSafeQrDataUri = (v: unknown): v is string => typeof v === "string" && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 200_000;
export type MfaStatus = {
  enrolled: boolean; pending: boolean; activatedAt: string | null; lockedUntil: string | null; recoveryCodesRemaining: number;
  requiredForGovernance: boolean; isApprover: boolean; holdUntil: string | null;
};

/** Label & nada status. Status tak dikenal ditampilkan apa adanya sebagai netral (tidak pernah dianggap disetujui). */
export const STATUS_LABEL: Record<string, { label: string; tone: "neutral" | "pending" | "action" | "success" | "danger" }> = {
  none: { label: "Menunggu keputusan pemilik", tone: "pending" },
  pending: { label: "Menunggu keputusan pemilik", tone: "pending" },
  proposed: { label: "Diajukan — menunggu persetujuan", tone: "action" },
  approved: { label: "Disetujui & terverifikasi", tone: "success" },
  rejected: { label: "Ditolak", tone: "danger" },
  superseded: { label: "Digantikan versi baru", tone: "neutral" },
  revoked: { label: "Dicabut", tone: "danger" },
  invalid: { label: "TIDAK SAH — gagal verifikasi", tone: "danger" },
  withdrawn: { label: "Ditarik pengusul", tone: "neutral" },
  open: { label: "Terbuka", tone: "action" },
};
export const statusInfo = (s: string) => STATUS_LABEL[s] ?? { label: s, tone: "neutral" as const };

/** Status tampilan: keputusan yang belum berlaku tetapi punya proposal terbuka tampil "proposed". Tidak pernah mengubah approved/invalid. */
export function displayStatus(i: Pick<RegisterItem, "effectiveStatus" | "openProposal">): string {
  if (i.effectiveStatus === "approved" || i.effectiveStatus === "invalid") return i.effectiveStatus;
  return i.openProposal ? "proposed" : i.effectiveStatus;
}
export function quorum(p: Pick<ProposalView, "approvals" | "requiredApprovals">) {
  const have = p.approvals.length, need = p.requiredApprovals;
  return { have, need, remaining: Math.max(0, need - have), met: have >= need, label: `${have} dari ${need} persetujuan` };
}
/** Ringkasan register: jumlah per status tampilan dan keputusan wajib Gate B yang belum berlaku. */
export function summarize(items: RegisterItem[]) {
  const by: Record<string, number> = {};
  for (const i of items) { const s = displayStatus(i); by[s] = (by[s] ?? 0) + 1; }
  const gateBOpen = items.filter((i) => i.gateB && i.effectiveStatus !== "approved").map((i) => i.id);
  return { total: items.length, approved: by.approved ?? 0, byStatus: by, gateBOpen };
}
/** Cakupan penunjukan pengguna mencakup keputusan ini? (UI saja — server memeriksa ulang.) */
export const designationCovers = (me: GovernanceMe | null, decisionId: string) =>
  !!me && me.designations.some((d) => d.decisions === "ALL" || d.decisions.includes(decisionId));

/** Aksi yang DITAMPILKAN untuk pengguna pada sebuah proposal. Server tetap memutuskan; ini hanya menghindari tombol yang pasti ditolak. */
export function proposalActions(me: GovernanceMe | null, p: ProposalView) {
  const open = p.state === "open"; const mine = !!me && p.proposedBy === me.userId;
  const approvedByMe = !!me && p.approvals.some((a) => a.approverUserId === me.userId);
  const approver = designationCovers(me, p.decisionId);
  return {
    canApprove: open && approver && !mine && !approvedByMe,
    canReject: open && approver,
    canWithdraw: open && mine,
    reason: !open ? "Proposal sudah ditutup." : !approver ? "Akun Anda tidak ditunjuk sebagai approver untuk keputusan ini." : mine ? "Pengusul tidak dapat menyetujui proposalnya sendiri." : approvedByMe ? "Anda sudah menyetujui proposal ini." : null,
  };
}

export function buildValue(kind: ValueKind | null | undefined, raw: string): { value: Record<string, unknown>; error?: string } {
  const t = raw.trim();
  switch (kind) {
    case "days": { const n = Number(t); return Number.isInteger(n) && n >= 1 && n <= 36500 ? { value: { days: n } } : { value: {}, error: "Isi jumlah hari 1–36500." }; }
    case "capacity": { const n = Number(t); return Number.isInteger(n) && n >= 1 && n <= 10000 ? { value: { maxActiveFarmers: n } } : { value: {}, error: "Isi jumlah petani aktif maksimum (bilangan bulat ≥ 1)." }; }
    case "ai": return t === "none" || t === "openai" ? { value: { provider: t } } : { value: {}, error: "Pilih penyedia AI: none atau openai." };
    case "consentVersion": return t && !/draft/i.test(t) ? { value: { noticeVersion: t } } : { value: {}, error: "Isi versi pemberitahuan persetujuan yang final (bukan draft)." };
    default: return { value: {} };
  }
}
export function formatValue(v: Record<string, unknown> | null | undefined): string {
  if (!v || !Object.keys(v).length) return "— (keputusan tanpa nilai terstruktur)";
  if (typeof v.days === "number") return `${v.days} hari`;
  if (typeof v.maxActiveFarmers === "number") return `Maks. ${v.maxActiveFarmers} petani aktif per pendamping`;
  if (typeof v.provider === "string") return `Penyedia AI: ${v.provider}`;
  if (typeof v.noticeVersion === "string") return `Versi pemberitahuan: ${v.noticeVersion}`;
  return JSON.stringify(v);
}
/** Hash disingkat untuk tampilan; nilai lengkap selalu tersedia (title/salin). */
export const shortHash = (h: string | null | undefined) => (h ? `${h.slice(0, 12)}…${h.slice(-6)}` : "—");
export const isOtp = (s: string) => /^\d{6}$/.test(s.replace(/\s/g, ""));
export const formatBytes = (n: number | null | undefined) => (n == null ? "—" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Pesan pengguna untuk kode galat governance/MFA (kode mesin tidak ditampilkan mentah). */
export const ERROR_TEXT: Record<string, string> = {
  NOT_DESIGNATED_APPROVER: "Akun Anda tidak ditunjuk sebagai approver untuk keputusan ini.",
  SELF_APPROVAL: "Pengusul tidak dapat menyetujui proposalnya sendiri.",
  CONTENT_MISMATCH: "Isi proposal telah berubah sejak Anda membacanya. Muat ulang dan periksa kembali sebelum menyetujui.",
  PROPOSAL_CLOSED: "Proposal sudah ditutup (disetujui, ditolak, atau ditarik). Muat ulang halaman.",
  ALREADY_APPROVED: "Anda sudah menyetujui proposal ini.",
  REAUTH_FAILED: "Kata sandi salah.",
  MFA_INVALID: "Kode MFA salah atau sudah dipakai. Tunggu kode berikutnya di aplikasi autentikator.",
  MFA_LOCKED: "Terlalu banyak kode MFA salah. Coba lagi setelah 15 menit.",
  MFA_ENROLLMENT_REQUIRED: "MFA belum aktif. Daftarkan aplikasi autentikator di menu Keamanan Akun (MFA).",
  MFA_RECOVERY_HOLD: "MFA baru dipulihkan/direset. Tindakan persetujuan ditahan sementara demi keamanan.",
  RATE_LIMITED: "Terlalu banyak percobaan. Tunggu sebentar.",
  ACCOUNT_LOCKED: "Akun dikunci sementara karena terlalu banyak percobaan gagal.",
  PROPOSAL_OPEN: "Masih ada proposal terbuka untuk keputusan ini.",
  EVIDENCE_REUSED: "Dokumen bukti ini sudah dipakai untuk keputusan/versi lain.",
  NOT_APPROVED: "Keputusan tidak sedang berstatus disetujui.",
  EMERGENCY_STOP: "Sistem dalam mode darurat (hanya-baca). Persetujuan tidak dapat dilakukan saat ini.",
};
export const errorText = (code: string | undefined, fallback: string) => (code && ERROR_TEXT[code]) || fallback;

/** SHA-256 hex dokumen yang DIUNDUH (dibandingkan dengan hash tercatat di proposal). */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
