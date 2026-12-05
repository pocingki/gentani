"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ExternalLink, UserCheck } from "lucide-react";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, useReview } from "../review/shared";
import { when } from "../shared/actions";
import { CheckBadge, RegStatusBadge } from "./RegistrationsAdmin";
import { OUTCOME_LABEL, type CheckFinding } from "@/features/ipit/registration-checks";
import type { ImageMetrics } from "@/features/ipit/image-quality";
import { adminService, type DecisionResult, type RegistrationDetail as Detail } from "@/services/ipit/admin/admin.service";
import { DECISION_LABEL, DECISION_NOTE_MAX, DECISION_NOTE_MIN, REVISABLE_GROUPS, revisableLabel, type RegistrationDecision } from "@/features/ipit/registration-review";

const GENDER: Record<string, string> = { L: "Laki-laki", P: "Perempuan" };
const ACTION_TEXT: Record<RegistrationDecision, { label: string; help: string }> = {
  approve: { label: "Setujui", help: "Akun pendamping dibuat otomatis (email, nama, dan provinsi dari formulir). Pendaftar mengaktifkannya sendiri dengan membuat kata sandi di halaman Cek Status — Anda tidak perlu mengirim kata sandi." },
  revise: { label: "Minta perbaikan", help: "Pendaftar memperbaiki isian yang Anda tandai lewat halaman Cek Status (nomor pendaftaran + tanggal lahir), lalu pendaftaran kembali ke antrean verifikasi." },
  reject: { label: "Tolak", help: "Keputusan final: NIK yang sama tidak dapat mendaftar lagi, kecuali admin membuka kembali pendaftaran ini." },
  reopen: { label: "Buka kembali", help: "Membatalkan penolakan dan meminta pendaftar memperbaiki isian yang Anda tandai." },
};

/** Detail pendaftaran + keputusan verifikator (POST /ipit/registrations/:id/decision). Setiap pembukaan detail & dokumen tercatat di audit server. */
export function RegistrationDetail({ id }: { id: string }) {
  const { result, reload } = useReview(() => adminService.registration(id), [id]);
  const [issued, setIssued] = useState<DecisionResult["account"] | null>(null);
  return (
    <div className="space-y-6">
      <Link href="/ipit/dashboard/pendaftaran" className="inline-flex items-center gap-1.5 text-sm font-semibold text-leaf hover:underline"><ArrowLeft aria-hidden className="size-4" /> Kembali ke daftar pendaftaran</Link>
      {issued && <ApprovedNotice email={issued.email} onClose={() => setIssued(null)} />}
      <Gate result={result} subject="Pendaftaran" onRetry={reload}>
        {(r) => (
          <>
            <PageHeader title={r.fullName} description={`${r.registrationNumber} · ${r.regencyName}, ${r.provinceName} · dikirim ${when(r.submittedAt)}`} />
            <div className="flex flex-wrap items-center gap-2"><RegStatusBadge s={r.status} />{r.revisionCount > 0 && <span className="text-sm text-muted">Sudah diperbaiki {r.revisionCount}×</span>}</div>
            {r.publicNote && <p className="rounded-lg bg-paper p-4 text-sm"><span className="font-semibold text-forest">Catatan yang dilihat pendaftar:</span> {r.publicNote}</p>}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <ProfileCard r={r} />
                <CheckCard r={r} onChanged={reload} />
                <DocumentsCard r={r} />
              </div>
              <div className="space-y-6 lg:col-span-5">
                {r.allowedDecisions.length > 0 ? <DecisionCard key={`${r.status}-${r.history.length}`} r={r} onDone={(res) => { if (res.account) setIssued(res.account); reload(); }} /> : (
                  <Card title="Keputusan">{r.status === "disetujui" ? <AccountState r={r} /> : <p className="text-muted">Tidak ada keputusan yang dapat diambil pada status ini.</p>}</Card>
                )}
                <HistoryCard r={r} />
              </div>
            </div>
          </>
        )}
      </Gate>
    </div>
  );
}

function ProfileCard({ r }: { r: Detail }) {
  const flagged = new Set(r.revisionFields);
  const show = (id: string, v: string | undefined) => (id === "gender" ? GENDER[v ?? ""] ?? v : v) || "—";
  return (
    <Card title="Data pendaftar" id="reg-profile">
      <p className="text-sm text-muted">NIK <span className="font-semibold text-ink">{r.nikMasked}</span> (tersamar; NIK lengkap tidak ditampilkan).</p>
      {REVISABLE_GROUPS.filter((g) => g.fields.some((f) => f.kind !== "document")).map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3 className="mt-2 text-sm font-bold uppercase tracking-wide text-muted">{g.title}</h3>
          <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {g.fields.map((f) => (
              <div key={f.id} className={flagged.has(f.id) ? "rounded-md bg-[#fbe5d3] px-2 py-1" : undefined}>
                <dt className="font-semibold text-muted">{f.label}{flagged.has(f.id) && " · diminta diperbaiki"}</dt>
                <dd className="mt-0.5 whitespace-pre-line break-words">{show(f.id, r.profile[f.id])}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Card>
  );
}

function DocumentsCard({ r }: { r: Detail }) {
  return (
    <Card title="Dokumen" id="reg-docs">
      {r.documents.length === 0 ? <p className="text-muted">Tidak ada dokumen.</p> : (
        <ul className="divide-y divide-mist">
          {r.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><span className="font-semibold">{revisableLabel(d.docType)}</span> <span className="text-muted">· {d.fileName} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB · {when(d.uploadedAt)}</span></span>
              <a href={adminService.documentUrl(r.id, d.id)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-leaf hover:underline">Buka <ExternalLink aria-hidden className="size-3.5" /><span className="sr-only"> (tab baru)</span></a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">Setiap pembukaan dokumen tercatat di jejak audit.</p>
    </Card>
  );
}

function DecisionCard({ r, onDone }: { r: Detail; onDone: (res: DecisionResult) => void }) {
  const [decision, setDecision] = useState<RegistrationDecision>(r.allowedDecisions[0]!);
  const [note, setNote] = useState(""); const [fields, setFields] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const needsFields = decision === "revise" || decision === "reopen";
  const needsNote = decision !== "approve";
  const toggle = (f: string) => setFields((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]));
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (needsNote && note.trim().length < DECISION_NOTE_MIN) return setErr(`Catatan untuk pendaftar wajib diisi (min. ${DECISION_NOTE_MIN} karakter).`);
    if (needsFields && fields.length === 0) return setErr("Tandai minimal satu isian yang perlu diperbaiki.");
    if (decision === "reject" && !window.confirm("Tolak pendaftaran ini? NIK yang sama tidak dapat mendaftar lagi kecuali dibuka kembali.")) return;
    setBusy(true);
    const res = await adminService.decide(r.id, { decision, note: note.trim(), expectedStatus: r.status, ...(needsFields ? { fields } : {}) });
    setBusy(false);
    if (res.kind === "ok") { setNote(""); setFields([]); onDone(res.data); return; }
    setErr(res.kind === "unauthenticated" ? "Sesi Anda telah berakhir. Silakan login kembali." : res.kind === "unconfigured" ? "Server IPIT belum dikonfigurasi." : res.message);
  }
  return (
    <Card title="Keputusan" id="reg-decision">
      <form onSubmit={submit} noValidate className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Pilih keputusan</legend>
          <div className="space-y-2">
            {r.allowedDecisions.map((d) => (
              <label key={d} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${decision === d ? "border-leaf bg-paper" : "border-mist"}`}>
                <input type="radio" name="decision" value={d} checked={decision === d} onChange={() => { setDecision(d); setErr(null); }} className="mt-1" />
                <span><span className="font-semibold">{ACTION_TEXT[d].label}</span><span className="mt-0.5 block text-muted">{ACTION_TEXT[d].help}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {needsFields && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Isian yang perlu diperbaiki</legend>
            {REVISABLE_GROUPS.map((g) => (
              <div key={g.title} className="mb-2">
                <p className="text-xs font-bold uppercase tracking-wide text-muted">{g.title}</p>
                <div className="mt-1 grid gap-1 sm:grid-cols-2">
                  {g.fields.map((f) => (
                    <label key={f.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fields.includes(f.id)} onChange={() => toggle(f.id)} /> {f.label}</label>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">NIK tidak dapat diperbaiki pendaftar. NIK yang keliru: tolak pendaftaran ini.</p>
          </fieldset>
        )}
        <div>
          <label htmlFor="reg-note" className="mb-1 block text-sm font-semibold">Catatan untuk pendaftar {needsNote ? "(wajib)" : "(opsional)"}</label>
          <textarea id="reg-note" rows={4} maxLength={DECISION_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass}
            placeholder={decision === "approve" ? "Kosongkan untuk memakai pesan bawaan." : "Jelaskan apa yang perlu diperbaiki atau alasan keputusan."} />
          <p className="mt-1 text-xs text-muted">Catatan ini terlihat oleh pendaftar di halaman Cek Status dan tercatat di riwayat.</p>
        </div>
        {err && <p role="alert" className="text-sm font-medium text-[#a1301f]">{err}</p>}
        <button type="submit" disabled={busy} className={`min-h-11 rounded-full px-5 text-sm font-semibold text-white disabled:opacity-60 ${decision === "reject" ? "bg-[#a1301f] hover:bg-[#7f2618]" : "bg-leaf hover:bg-forest"}`}>
          {busy ? "Menyimpan…" : `Konfirmasi: ${ACTION_TEXT[decision].label}`}
        </button>
      </form>
    </Card>
  );
}

const SEV: Record<CheckFinding["severity"], { label: string; cls: string }> = {
  hard: { label: "Aturan pasti", cls: "border-[#e7b4ab] bg-[#f6dcd7] text-[#8a2a1c]" },
  fix: { label: "Perlu diperbaiki", cls: "border-[#f0c9a8] bg-[#fdf3ea] text-[#7a3a0b]" },
  review: { label: "Perlu dicek admin", cls: "border-mist bg-paper text-ink" },
  ok: { label: "Sesuai", cls: "border-[#cfe3c7] bg-[#eef6ea] text-forest" },
};
const fmt = (m: ImageMetrics) => `${m.width}×${m.height} px · ketajaman ${m.sharpness} · kecerahan ${m.brightness} · kontras ${m.contrast} · silau ${Math.round(m.glare * 100)}%`;

/** Hasil pemeriksaan otomatis terakhir (aturan NIK/isian, kualitas foto, OCR lokal foto KTP; tanpa AI). Keputusan akhir tetap admin. */
function CheckCard({ r, onChanged }: { r: Detail; onChanged: () => void }) {
  const c = r.check; const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function recheck() {
    setBusy(true); setErr(null);
    const res = await adminService.recheck(r.id); setBusy(false);
    if (res.kind === "ok") onChanged(); else setErr(res.kind === "unauthenticated" ? "Sesi Anda telah berakhir." : res.kind === "unconfigured" ? "Server IPIT belum dikonfigurasi." : res.message);
  }
  const order: CheckFinding["severity"][] = ["hard", "fix", "review", "ok"];
  return (
    <Card title="Pemeriksaan otomatis" id="reg-check">
      {r.checkJob && (r.checkJob.status === "pending" || r.checkJob.status === "processing") && (
        <p role="status" data-testid="check-job" className="mb-3 rounded-md border border-mist bg-paper px-3 py-2 text-sm">
          Pemeriksaan otomatis putaran ini {r.checkJob.status === "processing" ? "sedang berjalan" : "dalam antrean"}{r.checkJob.attempts > 0 ? ` (percobaan ke-${r.checkJob.attempts + (r.checkJob.status === "pending" ? 1 : 0)})` : ""}. Hasilnya muncul di sini setelah selesai; muat ulang halaman untuk memperbarui.
        </p>
      )}
      {r.checkJob?.status === "failed" && (
        <p role="alert" data-testid="check-job" className="mb-3 rounded-md border border-[#e3b3ab] bg-[#fbeeeb] px-3 py-2 text-sm text-[#5c1d14]">
          Pemeriksaan otomatis gagal setelah {r.checkJob.attempts} percobaan{r.checkJob.lastError ? ` (${r.checkJob.lastError})` : ""}. Periksa dokumen secara manual atau jalankan Periksa ulang.
        </p>
      )}
      {!c ? <p className="text-muted">{r.checkJob ? "Belum ada hasil pemeriksaan otomatis untuk pendaftaran ini." : "Belum ada pemeriksaan otomatis untuk pendaftaran ini (dikirim sebelum fitur ini aktif)."}</p> : (
        <div className="space-y-3 text-sm">
          <p className="flex flex-wrap items-center gap-2" data-testid="check-outcome">
            <CheckBadge o={c.outcome} />
            <span className="text-muted">· {when(c.createdAt)}{c.trigger === "resubmit" ? " · setelah perbaikan" : c.trigger === "recheck" ? " · diperiksa ulang" : ""}</span>
          </p>
          <p>{c.reason || OUTCOME_LABEL[c.outcome]}{!c.applied && c.note ? ` (${c.note})` : ""}</p>
          {c.findings.length > 0 && (
            <ul className="space-y-1.5">
              {[...c.findings].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity)).map((f, i) => (
                <li key={`${f.code}-${i}`} className={`rounded-md border px-3 py-2 ${SEV[f.severity].cls}`}>
                  <span className="font-semibold">{SEV[f.severity].label}:</span> {f.message}
                </li>
              ))}
            </ul>
          )}
          {c.ocr && (
            <p className="text-muted" data-testid="check-ocr">
              {c.ocr.ran
                ? `Pembacaan tulisan KTP (OCR di server): ${c.ocr.keywords.length} kata khas KTP terbaca · NIK ${c.ocr.nikMatch ? "terbaca dan sama dengan isian" : c.ocr.nikRead ? "terbaca tetapi berbeda" : "tidak terbaca"}.`
                : "Pembacaan tulisan KTP (OCR) tidak dapat dijalankan."}
            </p>
          )}
          {(c.metrics.idPhoto || c.metrics.profilePhoto) && (
            <details className="rounded-md border border-mist p-3">
              <summary className="cursor-pointer font-semibold">Nilai kualitas foto</summary>
              <dl className="mt-2 space-y-1">
                {c.metrics.idPhoto && <div><dt className="text-muted">Foto KTP</dt><dd>{fmt(c.metrics.idPhoto)}</dd></div>}
                {c.metrics.profilePhoto && <div><dt className="text-muted">Foto profil</dt><dd>{fmt(c.metrics.profilePhoto)}</dd></div>}
              </dl>
            </details>
          )}
        </div>
      )}
      {r.status === "menunggu-verifikasi" && (
        <div className="mt-3">
          <button type="button" onClick={recheck} disabled={busy} className="min-h-11 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-60">{busy ? "Memeriksa…" : "Periksa ulang"}</button>
          {err && <p role="alert" className="mt-2 text-sm font-medium text-[#a1301f]">{err}</p>}
        </div>
      )}
    </Card>
  );
}

function HistoryCard({ r }: { r: Detail }) {
  return (
    <Card title="Riwayat" id="reg-history">
      <ol className="space-y-3 text-sm">
        <li><span className="font-semibold">Pendaftaran dikirim</span> <span className="text-muted">· {when(r.submittedAt)}</span></li>
        {r.history.map((h) => (
          <li key={h.id}>
            <span className="font-semibold">{DECISION_LABEL[h.action as keyof typeof DECISION_LABEL] ?? h.action}</span> <span className="text-muted">· {h.actorName} · {when(h.at)}</span>
            {h.fields.length > 0 && <span className="block text-muted">Isian: {h.fields.map(revisableLabel).join(", ")}</span>}
            {h.note && <span className="block">“{h.note}”</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

const ACCOUNT_STATE = {
  pending: "Menunggu aktivasi oleh pendaftar. Pendaftar membuat kata sandinya sendiri di halaman Cek Status (nomor pendaftaran + tanggal lahir).",
  active: "Akun sudah diaktifkan pendaftar dan dapat dipakai masuk.",
  inactive: "Akun dinonaktifkan. Kelola di menu Pengguna.",
} as const;

/** Status akun pendamping dari pendaftaran yang disetujui. Admin tidak pernah melihat kata sandi pendaftar. */
function AccountState({ r }: { r: Detail }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted">Pendaftaran sudah disetujui dan akun pendamping sudah dibuat.</p>
      {r.accountActivation && <p data-testid="account-activation"><span className="font-semibold">Status akun:</span> {ACCOUNT_STATE[r.accountActivation]}</p>}
      {r.accountActivation === "pending" && <p className="text-muted">Pendaftar lupa nomor pendaftarannya? Setelah verifikasi identitas, atur ulang kata sandinya di menu Pengguna (aktivasi lewat Cek Status otomatis ditutup).</p>}
    </div>
  );
}

/** Pemberitahuan sesaat setelah menyetujui. Tidak ada kata sandi: pendaftar mengaktifkan akun sendiri. */
function ApprovedNotice({ email, onClose }: { email: string; onClose: () => void }) {
  return (
    <section role="status" aria-labelledby="acc-h" className="rounded-xl border-2 border-leaf bg-white p-5">
      <h2 id="acc-h" className="flex items-center gap-2 font-display text-lg font-bold text-forest"><UserCheck aria-hidden className="size-5" /> Disetujui — akun pendamping dibuat</h2>
      <p className="mt-2 text-sm">Akun <span className="font-semibold break-all">{email}</span> menunggu aktivasi. Beri tahu pendaftar untuk membuka <strong>Cek Status</strong>, memasukkan nomor pendaftaran dan tanggal lahir, lalu membuat kata sandinya sendiri. Anda tidak perlu mengirim kata sandi apa pun.</p>
      <button type="button" onClick={onClose} className="mt-4 min-h-11 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Tutup</button>
    </section>
  );
}
