import { forwardRef } from "react";
import type { MemberCard } from "@/features/ipit/account/membership";
import { STATUS_LABEL, fitName, initials, joinedDate } from "@/features/ipit/account/membership";

/**
 * KTA GENTANI desain "Modern Bersih" (opsi B). Digambar sebagai SVG murni (tanpa foreignObject) berukuran kartu ID-1
 * 85,6 × 54 mm (viewBox 856 × 540) sehingga sama persis saat ditampilkan, diunduh sebagai PNG, dan dicetak.
 * Gambar (logo, foto) harus data URI agar ikut ter-render saat SVG dijadikan PNG.
 */
export const KTA_W = 856, KTA_H = 540;
const C = { leaf: "#176b45", forest: "#104b34", sprout: "#75a96b", gold: "#d4a93a", ink: "#17251d", muted: "#55625a", moss: "#dfe9d9", paper: "#f7f8f4", mist: "#e6ebe2" };
export const FONT_HEAD = "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif";
export const FONT_BODY = "'DM Sans', 'Segoe UI', Arial, sans-serif";
const FONT_MONO = "'DM Mono', Consolas, 'Courier New', monospace";
const STATUS_FILL: Record<MemberCard["status"], string> = { aktif: C.leaf, "menunggu-aktivasi": "#8a5a00", nonaktif: "#a1301f" };

type Props = { card: MemberCard; logo: string | null; photo?: string | null; title?: string };

function Stripe({ y }: { y: number }) {
  return (
    <g>
      <rect x={0} y={y} width={KTA_W * 0.6} height={KTA_H - y} fill={C.forest} />
      <rect x={KTA_W * 0.6} y={y} width={KTA_W * 0.2} height={KTA_H - y} fill={C.sprout} />
      <rect x={KTA_W * 0.8} y={y} width={KTA_W * 0.2} height={KTA_H - y} fill={C.gold} />
    </g>
  );
}
function Logo({ x, y, s, logo, id }: { x: number; y: number; s: number; logo: string | null; id: string }) {
  if (!logo) return <rect x={x} y={y} width={s} height={s} rx={s * 0.22} fill={C.forest} />;
  return (
    <g>
      <clipPath id={id}><rect x={x} y={y} width={s} height={s} rx={s * 0.22} /></clipPath>
      <image href={logo} x={x} y={y} width={s} height={s} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
    </g>
  );
}

export const KtaFront = forwardRef<SVGSVGElement, Props>(function KtaFront({ card, logo, photo, title }, ref) {
  const name = fitName(card.name, 600);
  const nameY = name.lines.length > 1 ? 176 : 192;
  const pillY = name.lines.length > 1 ? 218 : 212;
  const numW = card.memberNumber.length * 12.2 + 30;
  const status = STATUS_LABEL[card.status].toUpperCase(); const statusW = status.length * 9.6 + 28;
  const cells: [string, string][] = [
    ["Provinsi", card.province || "Nasional"],
    card.regency ? ["Kabupaten/Kota", card.regency] : ["Status", STATUS_LABEL[card.status]],
    ["Peran", card.roleLabel],
    ["Anggota sejak", joinedDate(card.joinedAt)],
  ];
  const ini = initials(card.name);
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${KTA_W} ${KTA_H}`} width={KTA_W} height={KTA_H} role="img" aria-label={title ?? `KTA GENTANI sisi depan: ${card.name}, nomor anggota ${card.memberNumber}`} className="h-auto w-full">
      <defs>
        <clipPath id="kta-f-card"><rect width={KTA_W} height={KTA_H} rx={28} /></clipPath>
        <clipPath id="kta-f-photo"><rect x={35} y={146} width={156} height={196} rx={18} /></clipPath>
      </defs>
      <g clipPath="url(#kta-f-card)">
        <rect width={KTA_W} height={KTA_H} fill="#ffffff" />
        <rect width={KTA_W} height={116} fill={C.leaf} />
        <Logo x={35} y={25} s={66} logo={logo} id="kta-f-logo" />
        <text x={118} y={60} fill="#ffffff" fontFamily={FONT_HEAD} fontWeight={800} fontSize={28} letterSpacing={1.7}>GENTANI</text>
        <text x={118} y={86} fill="#ffffff" fillOpacity={0.88} fontFamily={FONT_BODY} fontSize={16}>Generasi Tani Indonesia Raya</text>
        <rect x={632} y={38} width={190} height={40} rx={20} fill="none" stroke="#ffffff" strokeOpacity={0.75} strokeWidth={2} />
        <text x={727} y={64} textAnchor="middle" fill="#ffffff" fontFamily={FONT_HEAD} fontWeight={700} fontSize={15} letterSpacing={2.2}>KARTU ANGGOTA</text>

        {photo ? (
          <image href={photo} x={35} y={146} width={156} height={196} preserveAspectRatio="xMidYMid slice" clipPath="url(#kta-f-photo)" />
        ) : (
          <g>
            <rect x={35} y={146} width={156} height={196} rx={18} fill={C.moss} />
            <text x={113} y={262} textAnchor="middle" fill={C.forest} fontFamily={FONT_HEAD} fontWeight={800} fontSize={56}>{ini}</text>
          </g>
        )}

        {name.lines.map((l, i) => (
          <text key={i} x={221} y={nameY + i * (name.size + 4)} fill={C.ink} fontFamily={FONT_HEAD} fontWeight={800} fontSize={name.size}>{l}</text>
        ))}
        <rect x={221} y={pillY + (name.lines.length > 1 ? name.size : 0)} width={numW} height={40} rx={10} fill={C.moss} />
        <text x={236} y={pillY + 27 + (name.lines.length > 1 ? name.size : 0)} fill={C.forest} fontFamily={FONT_MONO} fontWeight={500} fontSize={20}>{card.memberNumber}</text>
        <rect x={221 + numW + 12} y={pillY + 6 + (name.lines.length > 1 ? name.size : 0)} width={statusW} height={28} rx={14} fill={STATUS_FILL[card.status]} />
        <text x={221 + numW + 12 + statusW / 2} y={pillY + 25 + (name.lines.length > 1 ? name.size : 0)} textAnchor="middle" fill="#ffffff" fontFamily={FONT_BODY} fontWeight={700} fontSize={13} letterSpacing={1}>{status}</text>

        {cells.map(([label, value], i) => {
          const x = i % 2 === 0 ? 221 : 531; const y = (i < 2 ? 300 : 360) + (name.lines.length > 1 ? 14 : 0);
          return (
            <g key={label}>
              <text x={x} y={y} fill={C.muted} fontFamily={FONT_BODY} fontSize={15}>{label}</text>
              <text x={x} y={y + 25} fill={C.ink} fontFamily={FONT_BODY} fontWeight={700} fontSize={value.length > 24 ? 16 : 19}>{value}</text>
            </g>
          );
        })}
        <Stripe y={530} />
      </g>
    </svg>
  );
});

export const KtaBack = forwardRef<SVGSVGElement, Props>(function KtaBack({ card, logo, title }, ref) {
  const qr = card.qr;
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${KTA_W} ${KTA_H}`} width={KTA_W} height={KTA_H} role="img" aria-label={title ?? "KTA GENTANI sisi belakang: kode QR verifikasi keanggotaan"} className="h-auto w-full">
      <defs><clipPath id="kta-b-card"><rect width={KTA_W} height={KTA_H} rx={28} /></clipPath></defs>
      <g clipPath="url(#kta-b-card)">
        <rect width={KTA_W} height={KTA_H} fill={C.paper} />
        <rect x={38} y={38} width={244} height={244} rx={20} fill="#ffffff" stroke={C.mist} strokeWidth={2} />
        {qr ? (
          <svg x={48} y={48} width={224} height={224} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges">
            <path d={qr.d} fill={C.ink} />
          </svg>
        ) : (
          <text x={160} y={166} textAnchor="middle" fill={C.muted} fontFamily={FONT_BODY} fontSize={15}>QR belum tersedia</text>
        )}
        <text x={160} y={314} textAnchor="middle" fill={C.muted} fontFamily={FONT_BODY} fontSize={15}>Pindai untuk verifikasi</text>

        <text x={322} y={76} fill={C.forest} fontFamily={FONT_HEAD} fontWeight={800} fontSize={26}>Anggota GENTANI</text>
        {["Kartu ini tanda keanggotaan resmi Generasi Tani", "Indonesia Raya. Tidak dapat dipindahtangankan", "dan berlaku selama keanggotaan aktif."].map((l, i) => (
          <text key={l} x={322} y={120 + i * 27} fill={C.ink} fontFamily={FONT_BODY} fontSize={17.5}>{l}</text>
        ))}
        {["Bila menemukan kartu ini, harap serahkan ke", "pengurus GENTANI terdekat."].map((l, i) => (
          <text key={l} x={322} y={218 + i * 27} fill={C.ink} fontFamily={FONT_BODY} fontSize={17.5}>{l}</text>
        ))}

        <Logo x={322} y={404} s={72} logo={logo} id="kta-b-logo" />
        <text x={818} y={436} textAnchor="end" fill={C.muted} fontFamily={FONT_BODY} fontSize={14}>Nomor anggota</text>
        <text x={818} y={466} textAnchor="end" fill={C.ink} fontFamily={FONT_MONO} fontWeight={500} fontSize={20}>{card.memberNumber}</text>
        <Stripe y={530} />
      </g>
    </svg>
  );
});
