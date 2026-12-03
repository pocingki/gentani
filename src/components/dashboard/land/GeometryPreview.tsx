import { bboxCenter, makeProjection } from "@/features/ipit/land/geometry";
import type { Position, SurveyVertex } from "@/features/ipit/land/types";

export type PreviewShape = { ring: Position[]; kind: "active" | "pending" | "draft"; closed: boolean };

const niceLength = (m: number) => {
  const pow = 10 ** Math.floor(Math.log10(m));
  const n = m / pow;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * pow;
};

/**
 * Pratinjau bentuk lahan dalam SVG (tanpa peta dasar dan tanpa jaringan): selalu tersedia, termasuk saat peta
 * belum dikonfigurasi atau offline. Skala dan arah utara ditampilkan; ini BUKAN peta dan tidak menampilkan lokasi geografis.
 */
export function GeometryPreview({ shapes, vertices = [], current, label, height = 320 }: {
  shapes: PreviewShape[]; vertices?: SurveyVertex[]; current?: { lng: number; lat: number; accuracyM: number | null } | null; label: string; height?: number;
}) {
  const pts: Position[] = [...shapes.flatMap((s) => s.ring), ...vertices.map((v) => [v.lng, v.lat] as Position), ...(current ? [[current.lng, current.lat] as Position] : [])];
  if (pts.length === 0) return null;
  const proj = makeProjection(bboxCenter(pts));
  const xy = (p: Position) => proj.toXY(p);
  const all = pts.map(xy);
  let minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
  let minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const span = Math.max(maxX - minX, maxY - minY, 5);
  const pad = span * 0.12;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  minX = cx - span / 2 - pad; maxX = cx + span / 2 + pad; minY = cy - span / 2 - pad; maxY = cy + span / 2 + pad;
  const W = maxX - minX;
  const X = (x: number) => x - minX;
  const Y = (y: number) => maxY - y; // sumbu-y SVG terbalik
  const sw = W / 150;
  const bar = niceLength(W / 4);
  const color = { active: "#176B45", pending: "#B26A00", draft: "#104B34" } as const;
  const d = (ring: Position[], closed: boolean) => ring.map(xy).map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(3)} ${Y(y).toFixed(3)}`).join(" ") + (closed ? " Z" : "");

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${W}`} role="img" aria-label={label} style={{ height }} className="w-full rounded-xl border border-mist bg-paper">
        {shapes.map((s, i) => (
          <path key={i} d={d(s.ring, s.closed)} fill={s.closed ? color[s.kind] : "none"} fillOpacity={s.kind === "pending" ? 0.12 : 0.2} stroke={color[s.kind]} strokeWidth={sw * 1.6}
            strokeDasharray={s.kind === "pending" || !s.closed ? `${sw * 5} ${sw * 3}` : undefined} strokeLinejoin="round" />
        ))}
        {vertices.map((v, i) => {
          const [x, y] = xy([v.lng, v.lat]);
          return (
            <g key={i}>
              <circle cx={X(x)} cy={Y(y)} r={sw * 3.2} fill={v.lowAccuracy ? "#B26A00" : "#176B45"} stroke="#fff" strokeWidth={sw} />
              <text x={X(x) + sw * 4.5} y={Y(y) - sw * 4} fontSize={sw * 8} fill="#17251D" fontWeight={700}>{i + 1}</text>
            </g>
          );
        })}
        {current && (() => {
          const [x, y] = xy([current.lng, current.lat]);
          const r = current.accuracyM ? Math.min(current.accuracyM, W / 3) : 0;
          return (
            <g>
              {r > 0 && <circle cx={X(x)} cy={Y(y)} r={r} fill="#2563eb" fillOpacity={0.12} stroke="#2563eb" strokeOpacity={0.4} strokeWidth={sw} />}
              <circle cx={X(x)} cy={Y(y)} r={sw * 3.2} fill="#2563eb" stroke="#fff" strokeWidth={sw * 1.2} />
            </g>
          );
        })()}
        <g transform={`translate(${W * 0.05} ${W * 0.95})`}>
          <line x1={0} y1={0} x2={bar} y2={0} stroke="#17251D" strokeWidth={sw * 1.5} />
          <line x1={0} y1={-sw * 3} x2={0} y2={sw * 3} stroke="#17251D" strokeWidth={sw * 1.5} />
          <line x1={bar} y1={-sw * 3} x2={bar} y2={sw * 3} stroke="#17251D" strokeWidth={sw * 1.5} />
          <text x={bar + sw * 4} y={sw * 3} fontSize={sw * 9} fill="#17251D">{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</text>
        </g>
        <g transform={`translate(${W * 0.94} ${W * 0.08})`}>
          <path d={`M0 ${-sw * 10} L${sw * 5} ${sw * 4} L0 ${sw} L${-sw * 5} ${sw * 4} Z`} fill="#17251D" />
          <text x={0} y={sw * 15} fontSize={sw * 9} textAnchor="middle" fill="#17251D" fontWeight={700}>U</text>
        </g>
      </svg>
      <figcaption className="mt-1 text-xs text-muted">Pratinjau bentuk tanpa peta dasar. Garis putus-putus: batas tertunda atau belum ditutup. Titik oranye: akurasi rendah.</figcaption>
    </figure>
  );
}
