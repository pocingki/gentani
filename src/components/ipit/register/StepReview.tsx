"use client";

import { Checkbox } from "@/components/ui/form";
import { consents, documentRequirements } from "@/config/ipit";
import { maskNik } from "@/features/ipit/validation";
import type { DocumentFiles, RegistrationValues } from "@/features/ipit/types";
import type { StepProps } from "./steps";

function Summary({
  title,
  onEdit,
  rows,
}: {
  title: string;
  onEdit: () => void;
  rows: [string, string][];
}) {
  return (
    <section className="rounded-2xl border border-mist bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg font-bold text-forest">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          className="rounded-full px-3 py-1.5 text-sm font-semibold text-leaf hover:bg-moss"
        >
          Ubah<span className="sr-only"> {title}</span>
        </button>
      </div>
      <dl className="mt-3 divide-y divide-mist text-[0.95rem]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-0.5 py-2.5 sm:grid-cols-[12rem_1fr] sm:gap-4">
            <dt className="text-muted">{k}</dt>
            <dd className="break-words font-medium text-ink">{v || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

export function StepReview({
  values,
  files,
  errors,
  set,
  onEdit,
}: StepProps & { files: DocumentFiles; onEdit: (step: number) => void }) {
  const v: RegistrationValues = values;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Periksa kembali data Anda. Pilih “Ubah” bila ada yang perlu diperbaiki.
      </p>

      <Summary
        title="Identitas pribadi"
        onEdit={() => onEdit(0)}
        rows={[
          ["Nama lengkap", v.fullName],
          ["NIK", maskNik(v.nik)],
          ["Tempat, tanggal lahir", `${v.birthPlace}, ${formatDate(v.birthDate)}`],
          ["Jenis kelamin", v.gender === "L" ? "Laki-laki" : v.gender === "P" ? "Perempuan" : ""],
          ["WhatsApp", v.whatsapp],
          ["Email", v.email],
        ]}
      />
      <Summary
        title="Domisili"
        onEdit={() => onEdit(1)}
        rows={[
          ["Provinsi", v.provinceName],
          ["Kabupaten/kota", v.regencyName],
          ["Kecamatan", v.districtName],
          ["Desa/kelurahan", v.villageName],
          ["Alamat lengkap", v.address],
          ["Kode pos", v.postalCode],
        ]}
      />
      <Summary
        title="Pendidikan dan aktivitas"
        onEdit={() => onEdit(2)}
        rows={[
          ["Pendidikan terakhir", v.education],
          ["Institusi", v.institution],
          ["Aktivitas saat ini", v.occupation],
          ["Pengalaman", v.experience],
          ["Motivasi", v.motivation],
        ]}
      />
      <Summary
        title="Dokumen"
        onEdit={() => onEdit(3)}
        rows={documentRequirements.map((r) => [r.label, files[r.id]?.name ?? "Tidak diunggah"])}
      />

      <fieldset className="space-y-3 pt-4">
        <legend className="mb-1 font-display text-lg font-bold text-forest">Persetujuan</legend>
        <Checkbox id="consentTruth" checked={v.consentTruth} onChange={(c) => set("consentTruth", c)} error={errors.consentTruth}>
          {consents.truth}
        </Checkbox>
        <Checkbox id="consentData" checked={v.consentData} onChange={(c) => set("consentData", c)} error={errors.consentData}>
          {consents.data}
        </Checkbox>
        <Checkbox id="consentProgram" checked={v.consentProgram} onChange={(c) => set("consentProgram", c)} error={errors.consentProgram}>
          {consents.program}
        </Checkbox>
        <Checkbox id="consentVerification" checked={v.consentVerification} onChange={(c) => set("consentVerification", c)} error={errors.consentVerification}>
          {consents.verification}
        </Checkbox>
      </fieldset>
    </div>
  );
}
