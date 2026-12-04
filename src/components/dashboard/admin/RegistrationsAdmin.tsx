"use client";

import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { Gate, Notice, useReview } from "../review/shared";
import { when } from "../governance/shared";
import { adminService } from "@/services/ipit/admin/admin.service";

const STATUS: Record<string, string> = { "menunggu-verifikasi": "Menunggu verifikasi", "perlu-perbaikan": "Perlu perbaikan", ditolak: "Ditolak", aktif: "Aktif" };

/** Pendaftaran pemuda yang masuk (GET /ipit/registrations). NIK hanya tersamar; profil & dokumen tetap terenkripsi di server. */
export function RegistrationsAdmin() {
  const [page, setPage] = useState(1);
  const { result, reload } = useReview(() => adminService.registrations(page), [page]);
  return (
    <div className="space-y-6">
      <PageHeader title="Pendaftaran Pemuda" description="Pendaftaran yang dikirim lewat portal IPIT. Akun pendamping dibuat di menu Pengguna setelah verifikasi." />
      <Notice>Keputusan status pendaftaran (setujui/perbaiki/tolak) dari dalam sistem belum tersedia: alur verifikasinya menunggu keputusan pemilik program. Verifikasi dilakukan di luar sistem, lalu akun dibuat di menu Pengguna.</Notice>
      <Gate result={result} subject="Pendaftaran" onRetry={reload}>
        {(d) => d.items.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">Belum ada pendaftaran masuk.</p> : (
          <div className="space-y-3">
            <p className="text-sm text-muted">{d.total} pendaftaran.</p>
            <ul className="space-y-3">{d.items.map((r) => (
              <li key={r.id} className="rounded-xl border border-mist bg-white p-4 text-sm">
                <p className="font-semibold">{r.fullName} <span className="font-normal text-muted">· {r.registrationNumber}</span></p>
                <p className="text-muted">NIK {r.nikMasked} · {r.regencyName}, {r.provinceName} · dikirim {when(r.submittedAt)}</p>
                <p className="text-muted">Status: {STATUS[r.status] ?? r.status} · dokumen: {r.documents.length ? r.documents.join(", ") : "—"}</p>
              </li>
            ))}</ul>
            {d.total > d.pageSize && (
              <nav aria-label="Halaman pendaftaran" className="flex items-center justify-between text-sm">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-full border border-[#7d8d82] px-4 py-2 font-semibold disabled:opacity-50">Sebelumnya</button>
                <span>Halaman {page} dari {Math.ceil(d.total / d.pageSize)}</span>
                <button type="button" disabled={page * d.pageSize >= d.total} onClick={() => setPage((p) => p + 1)} className="rounded-full border border-[#7d8d82] px-4 py-2 font-semibold disabled:opacity-50">Berikutnya</button>
              </nav>
            )}
          </div>
        )}
      </Gate>
    </div>
  );
}
