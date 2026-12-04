import { Badge, type Tone } from "@/components/ui/Badge";
import { CYCLE_LABEL, OPERATIONAL_LABEL, SECTOR_LABEL } from "@/features/ipit/business/labels";
import type { CycleStatus, OperationalStatus, UnitSector } from "@/features/ipit/business/types";

const OP_TONE: Record<OperationalStatus, Tone> = { aktif: "success", "belum-beroperasi": "pending", "dihentikan-sementara": "action", "tidak-aktif": "neutral" };
const CYCLE_TONE: Record<CycleStatus, Tone> = { perencanaan: "neutral", berjalan: "pending", selesai: "success", gagal: "danger", dibatalkan: "neutral" };
export const OperationalBadge = ({ status }: { status: OperationalStatus }) => <Badge tone={OP_TONE[status]}>{OPERATIONAL_LABEL[status]}</Badge>;
export const CycleBadge = ({ status }: { status: CycleStatus }) => <Badge tone={CYCLE_TONE[status]}>{CYCLE_LABEL[status]}</Badge>;
export const SectorText = ({ sector }: { sector: UnitSector }) => <span>{SECTOR_LABEL[sector]}</span>;
