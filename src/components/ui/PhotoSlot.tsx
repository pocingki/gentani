"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type { ImageSlot } from "@/content/images";

/**
 * Menampilkan foto bila `slot.src` tersedia dan berhasil dimuat.
 * Jika tidak, tampil latar pola bermerek yang murni dekoratif (tanpa teks, aria-hidden) sehingga layout tetap utuh.
 * Tidak ada foto stok atau foto kegiatan yang dikarang.
 */
export function PhotoSlot({
  slot,
  className,
  priority = false,
  tone = "dark",
}: {
  slot: ImageSlot;
  className?: string;
  priority?: boolean;
  tone?: "dark" | "light";
  /** Tidak dipakai lagi (dipertahankan agar pemanggil lama tetap valid). */
  captionTop?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(slot.src) && !failed;

  return (
    <div
      className={cn(
        // `relative` hanya bila pemakai tidak memosisikan sendiri (absolute)
        !className?.includes("absolute") && "relative",
        "isolate overflow-hidden",
        tone === "dark"
          ? "bg-gradient-to-br from-[#2b8a5c] via-leaf to-[#0f4a33] ring-1 ring-white/10"
          : "bg-gradient-to-br from-moss via-[#cfdfc7] to-[#b9d1b0]",
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={slot.src as string}
          alt={slot.alt}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div aria-hidden className="absolute inset-0">
          <div className={cn("absolute inset-0", tone === "dark" ? "pattern-rows" : "pattern-rows-dark")} />
        </div>
      )}
    </div>
  );
}
