import { createActivityLocalStore } from "@/features/ipit/activity/offline/store";
import type { ActivityLocalStore } from "@/features/ipit/activity/offline/types";

let inst: { store: ActivityLocalStore; persistent: boolean } | null = null;
/** Penyimpanan lokal draf aktivitas (IndexedDB bila ada). Hanya dipanggil dari efek/handler di klien. */
export const getActivityLocal = () => (inst ??= createActivityLocalStore());
