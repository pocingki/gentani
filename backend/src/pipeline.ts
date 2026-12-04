// Alur pasca-kirim: penilaian bukti deterministik segera, lalu antre AI. Kegagalan tidak menggagalkan pengiriman laporan.
import type { Deps } from "./types";
import { audit, type Actor } from "./audit";
import { assessReport } from "./evidence";
import { enqueueReport } from "./ai/queue";

export function runPostSubmit(d: Deps, reportId: string, actor: Actor) {
  try { assessReport(d, reportId, actor); }
  catch (e) { audit(d.db, actor, "pipeline.assess_failed", "activity_report", reportId, { error: (e as Error).message.slice(0, 200) }, d.now()); }
  try { enqueueReport(d, reportId); }
  catch (e) { audit(d.db, actor, "pipeline.enqueue_failed", "activity_report", reportId, { error: (e as Error).message.slice(0, 200) }, d.now()); }
}
