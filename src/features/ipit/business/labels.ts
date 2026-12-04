import { commodityCategories, cycleStatusOptions, operationalOptions, sectorOptions } from "@/config/business";
import type { CycleStatus, OperationalStatus, UnitSector } from "./types";

export const SECTOR_LABEL = Object.fromEntries(sectorOptions.map((o) => [o.value, o.label])) as Record<UnitSector, string>;
export const OPERATIONAL_LABEL = Object.fromEntries(operationalOptions.map((o) => [o.value, o.label])) as Record<OperationalStatus, string>;
export const OPERATIONAL_HELP = Object.fromEntries(operationalOptions.map((o) => [o.value, o.help])) as Record<OperationalStatus, string>;
export const CYCLE_LABEL = Object.fromEntries(cycleStatusOptions.map((o) => [o.value, o.label])) as Record<CycleStatus, string>;
export const categoryLabel = (c: string) => commodityCategories.find((x) => x[0] === c)?.[1] ?? c;
export const formatQty = (n: number | null, unit: string) => (n === null ? "—" : `${n.toLocaleString("id-ID")}${unit ? ` ${unit}` : ""}`);
