import { CircleCheck } from "lucide-react";
import { links } from "@/lib/site";
import { Button } from "@/components/ui/Button";
import { DemoBanner } from "@/components/portal/DemoBanner";

export function Confirmation({
  registrationNumber,
  persisted,
}: {
  registrationNumber: string;
  persisted: boolean;
}) {
  return (
    <div className="rounded-3xl border border-mist bg-white p-6 sm:p-10">
      <span className="flex size-14 items-center justify-center rounded-full bg-moss text-leaf">
        <CircleCheck aria-hidden className="size-8" />
      </span>
      <h2 id="konfirmasi-title" tabIndex={-1} className="mt-6 text-3xl font-extrabold text-forest outline-none">
        Pendaftaran Anda sudah dikirim
      </h2>
      <p className="mt-3 max-w-xl text-[1.02rem] text-muted">
        Pendaftaran Anda sedang diperiksa oleh admin GENTANI. Pantau perkembangannya di halaman status
        pendaftaran.
      </p>

      <div className="mt-7 rounded-2xl bg-paper p-5">
        <p className="text-sm text-muted">Nomor registrasi</p>
        <p className="mt-1 font-display text-2xl font-extrabold tracking-wide text-ink" data-testid="reg-number">
          {registrationNumber}
        </p>
        <p className="mt-1 text-sm text-muted">Simpan nomor ini untuk keperluan tindak lanjut.</p>
      </div>

      {!persisted && (
        <div className="mt-5">
          <DemoBanner>
            Pendaftaran ini tidak dikirim ke server dan tidak tersimpan. Nomor di atas hanya contoh.
          </DemoBanner>
        </div>
      )}

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button href={links.ipitStatus}>Lihat Status Pendaftaran</Button>
        <Button href="/" variant="outline" arrow={false}>
          Kembali ke Beranda
        </Button>
      </div>
    </div>
  );
}
