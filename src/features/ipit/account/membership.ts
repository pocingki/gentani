/** KTA anggota GENTANI (desain "Modern Bersih", opsi B pilihan pemilik 2026-12-27). Semua data berasal dari backend. */
export type MemberStatus = "aktif" | "menunggu-aktivasi" | "nonaktif";
export type MemberCard = {
  memberNumber: string; name: string; role: string; roleLabel: string; province: string | null; regency: string | null; joinedAt: string;
  status: MemberStatus; photo: { id: string; updatedAt: string } | null; verifyUrl: string | null; qr: { d: string; size: number } | null;
};
export type MemberVerification = { memberNumber: string; name: string; roleLabel: string; province: string | null; joinedAt: string; status: MemberStatus };

export const STATUS_LABEL: Record<MemberStatus, string> = { aktif: "Aktif", "menunggu-aktivasi": "Menunggu aktivasi", nonaktif: "Nonaktif" };

/** Inisial (maks. 2 huruf) untuk kartu tanpa foto. */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const s = (w.length >= 2 ? w[0]![0]! + w[w.length - 1]![0]! : (w[0] ?? "?").slice(0, 2)).toUpperCase();
  return s || "?";
}

/** Tanggal bergabung dalam WIB, mis. "27 Desember 2026". */
export const joinedDate = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

/**
 * Ukuran huruf nama agar muat di lebar `maxWidth` satuan SVG (perkiraan lebar rata-rata 0,58 em, huruf tebal).
 * Nama sangat panjang dipecah dua baris; tiap baris tetap dikecilkan bila perlu.
 */
export function fitName(name: string, maxWidth: number, maxSize = 38, minSize = 24): { lines: string[]; size: number } {
  const n = name.trim().replace(/\s+/g, " ");
  const sizeFor = (s: string) => Math.max(minSize, Math.min(maxSize, maxWidth / (Math.max(1, s.length) * 0.58)));
  if (sizeFor(n) > minSize || !n.includes(" ")) return { lines: [n], size: Math.floor(sizeFor(n)) };
  // Pecah di spasi yang paling menyeimbangkan dua baris.
  let best = [n, ""]; let bestDiff = Infinity;
  for (let i = n.indexOf(" "); i !== -1; i = n.indexOf(" ", i + 1)) {
    const a = n.slice(0, i), b = n.slice(i + 1); const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) { best = [a, b]; bestDiff = diff; }
  }
  const size = Math.floor(Math.min(sizeFor(best[0]!), sizeFor(best[1]!), 32));
  return { lines: best, size };
}

/** Nama berkas unduhan yang aman. */
export const cardFileName = (memberNumber: string, side: "depan" | "belakang") => `KTA-${memberNumber.replace(/[^A-Za-z0-9-]/g, "")}-${side}.png`;
