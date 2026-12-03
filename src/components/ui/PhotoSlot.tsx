"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ImageSlot } from "@/content/images";

/**
 * Menampilkan foto bila `slot.src` tersedia dan berhasil dimuat.
 * Jika tidak, tampil placeholder bermerek (dengan keterangan foto yang dibutuhkan)
 * sehingga layout tetap utuh dan mudah diganti.
 */
export function PhotoSlot({
  slot,
  className,
  priority = false,
  tone = "dark",
  captionTop = false,
}: {
  slot: ImageSlot;
  className?: string;
  priority?: boolean;
  tone?: "dark" | "light";
  /** Pindahkan keterangan placeholder ke atas (mis. bila bagian bawah tertutup elemen lain) */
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
        <div role="img" aria-label={slot.alt} className="absolute inset-0">
          <div
            className={cn(
              "absolute inset-0",
              tone === "dark" ? "pattern-rows" : "pattern-rows-dark",
            )}
          />
          <div
            className={cn(
              "absolute left-3 right-3 flex items-center gap-2 text-xs font-medium sm:left-4",
              captionTop ? "top-3 sm:top-4" : "bottom-3 sm:bottom-4",
              tone === "dark" ? "text-white/80" : "text-forest/80",
            )}
          >
            <Camera aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">Foto: {slot.need}</span>
          </div>
        </div>
      )}
    </div>
  );
}
