"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { commodityCategories, cycleStatusOptions, unitSuggestions } from "@/config/business";
import { CYCLE_LABEL, categoryLabel, formatQty } from "@/features/ipit/business/labels";
import { canAddCycle, canDeleteCommodity, cyclesOf, cycleAddBlockReason, needsActualEnd, nextCycleStatuses } from "@/features/ipit/business/rules";
import type { BusinessCommodity, BusinessMutationResult, BusinessUnit, BusinessUnitLand, CommodityInput, ProductionCycle } from "@/features/ipit/business/types";
import { buildCycleInput, todayIso, validateCommodity, validateCycle, validateCycleStatusChange, type CycleFormValues } from "@/features/ipit/business/validation";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import type { FieldErrors } from "@/features/ipit/types";
import { businessService } from "@/services/ipit/business";
import { Dialog } from "@/components/ui/Dialog";
import { Field, FieldError, inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { LandIdText, LandStatusBadge, VerificationBadge } from "../land/badges";
import { CycleBadge } from "./badges";
import { LandPicker } from "./LandPicker";

type Props = { unit: BusinessUnit; onChange: (u: BusinessUnit) => void; readOnly?: boolean };
const outline = "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-leaf px-4 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white disabled:opacity-50";
const solid = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-leaf px-6 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60";
const ghost = "inline-flex min-h-11 items-center justify-center rounded-full border border-[#7d8d82] px-5 text-sm font-semibold hover:border-leaf";
const danger = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#a1301f] px-6 text-sm font-semibold text-white hover:bg-[#8a2718] disabled:opacity-60";
const rowAct = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist";

/** Memetakan hasil mutasi ke pesan/galat bidang. Mengembalikan true bila sukses. */
function useRunner(onChange: (u: BusinessUnit) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  async function run(p: Promise<BusinessMutationResult<BusinessUnit>>, success: string): Promise<boolean> {
    setBusy(true); setError(null); setFieldErrors({});
    const r = await p;
    setBusy(false);
    if (r.kind === "ok") { onChange(r.data); toast.push(success); return true; }
    if (r.kind === "invalid") { setError(r.message); setFieldErrors(r.fieldErrors ?? {}); }
    else if (r.kind === "rejected") setError(r.message);
    else if (r.kind === "unauthenticated") setError("Sesi Anda telah berakhir. Silakan login kembali.");
    else if (r.kind === "forbidden") setError("Akun Anda tidak berhak melakukan perubahan ini.");
    else setError(r.message);
    return false;
  }
  const reset = () => { setError(null); setFieldErrors({}); };
  return { busy, error, fieldErrors, setFieldErrors, run, reset };
}
const ErrorBox = ({ message }: { message: string | null }) => (message ? <div role="alert" className="mt-3"><FieldError>{message}</FieldError></div> : null);

/* ───────── Komoditas ───────── */
const emptyCommodity: CommodityInput = { name: "", category: "", variety: "", productionUnit: "", notes: "" };

export function CommodityManager({ unit, onChange, readOnly }: Props) {
  const r = useRunner(onChange);
  const [edit, setEdit] = useState<{ id: string | null; form: CommodityInput } | null>(null);
  const [del, setDel] = useState<BusinessCommodity | null>(null);
  const close = () => { setEdit(null); setDel(null); r.reset(); };

  async function save() {
    if (!edit) return;
    const errs = validateCommodity(edit.form, unit.commodities, edit.id ?? undefined);
    r.setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    const ok = await r.run(edit.id ? businessService.updateCommodity(unit.id, edit.id, edit.form) : businessService.addCommodity(unit.id, edit.form), edit.id ? "Komoditas diperbarui." : "Komoditas ditambahkan.");
    if (ok) close();
  }
  async function remove() {
    if (!del) return;
    const ok = await r.run(businessService.deleteCommodity(unit.id, del.id), "Komoditas dihapus.");
    if (ok) close();
  }
  const set = (k: keyof CommodityInput, v: string) => { setEdit((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e)); r.setFieldErrors((x) => { const { [k]: _d, ...rest } = x; void _d; return rest; }); };
  const fe = r.fieldErrors;

  return (
    <div className="space-y-3" data-testid="commodity-manager">
      {!readOnly && <button type="button" className={outline} onClick={() => { r.reset(); setEdit({ id: null, form: emptyCommodity }); }}><Plus aria-hidden className="size-4" /> Tambah komoditas</button>}
      {unit.commodities.length === 0 ? (
        <p className="text-sm text-muted">Belum ada komoditas. Satu unit usaha dapat memiliki lebih dari satu komoditas.</p>
      ) : (
        <ul className="divide-y divide-mist rounded-xl border border-mist">
          {unit.commodities.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm" data-testid="commodity-row">
              <span className="min-w-0"><strong>{c.name}</strong>{c.variety && <span className="text-muted"> · {c.variety}</span>}
                <span className="block text-xs text-muted">{categoryLabel(c.category)} · satuan {c.productionUnit} · {cyclesOf(unit, c.id).length} siklus{c.notes && ` · ${c.notes}`}</span></span>
              {!readOnly && (
                <span className="flex gap-1">
                  <button type="button" className={rowAct} onClick={() => { r.reset(); setEdit({ id: c.id, form: { name: c.name, category: c.category, variety: c.variety, productionUnit: c.productionUnit, notes: c.notes } }); }}><Pencil aria-hidden className="size-3.5" /> Ubah<span className="sr-only"> {c.name}</span></button>
                  <button type="button" className={cn(rowAct, "text-[#a1301f]")} onClick={() => { r.reset(); setDel(c); }}><Trash2 aria-hidden className="size-3.5" /> Hapus<span className="sr-only"> {c.name}</span></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={edit !== null} onClose={close} title={edit?.id ? "Ubah komoditas" : "Tambah komoditas"} description="Satu unit usaha dapat memiliki beberapa komoditas.">
        {edit && (
          <div className="space-y-4">
            <Field id="cm-name" label="Nama komoditas" required error={fe.name}>{(p) => <input {...p} className={inputClass} value={edit.form.name} onChange={(e) => set("name", e.target.value)} />}</Field>
            <Field id="cm-category" label="Kategori" required error={fe.category}>
              {(p) => (<select {...p} className={inputClass} value={edit.form.category} onChange={(e) => set("category", e.target.value)}><option value="">Pilih kategori</option>{commodityCategories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)}
            </Field>
            <Field id="cm-variety" label="Varietas atau jenis" optional>{(p) => <input {...p} className={inputClass} value={edit.form.variety} onChange={(e) => set("variety", e.target.value)} />}</Field>
            <Field id="cm-unit" label="Satuan produksi" required error={fe.productionUnit} hint="Misalnya: kg, ekor.">
              {(p) => <><input {...p} list="cm-units" className={inputClass} value={edit.form.productionUnit} onChange={(e) => set("productionUnit", e.target.value)} /><datalist id="cm-units">{unitSuggestions.map((u) => <option key={u} value={u} />)}</datalist></>}
            </Field>
            <Field id="cm-notes" label="Catatan" optional>{(p) => <textarea {...p} rows={2} className={inputClass} value={edit.form.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
            <ErrorBox message={r.error} />
            <div className="flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={solid} disabled={r.busy} onClick={() => void save()}>{r.busy ? "Menyimpan…" : "Simpan komoditas"}</button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={del !== null} onClose={close} title="Hapus komoditas?" description={del ? `Komoditas "${del.name}" akan dihapus dari unit usaha ini.` : ""}>
        {del && (
          <div className="space-y-3">
            {!canDeleteCommodity(unit, del)
              ? <p role="alert" className="rounded-lg bg-[#fbeeeb] p-3 text-sm text-[#7a2517]">Komoditas ini memiliki {cyclesOf(unit, del.id).length} siklus produksi. Siklus adalah riwayat dan tidak dapat dihapus, jadi komoditas ini juga tidak dapat dihapus.</p>
              : <p className="text-sm">Tindakan ini tidak dapat dibatalkan.</p>}
            <ErrorBox message={r.error} />
            <div className="flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={danger} disabled={r.busy || !canDeleteCommodity(unit, del)} onClick={() => void remove()}>{r.busy ? "Menghapus…" : "Ya, hapus komoditas"}</button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/* ───────── Relasi lahan ───────── */
export function LandLinksManager({ unit, onChange, readOnly }: Props) {
  const r = useRunner(onChange);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [detach, setDetach] = useState<BusinessUnitLand | null>(null);
  const [working, setWorking] = useState(false);
  const close = () => { setAdding(false); setDetach(null); setPicked([]); setNotes(""); r.reset(); };

  async function attach() {
    if (picked.length === 0) { r.setFieldErrors({}); return; }
    let cur = unit;
    setWorking(true);
    for (const id of picked) {
      const res = await businessService.attachLand(unit.id, id, notes);
      if (res.kind !== "ok") { setWorking(false); await r.run(Promise.resolve(res), ""); return; }
      cur = res.data;
    }
    setWorking(false);
    onChange(cur);
    close();
  }
  async function doDetach() {
    if (!detach) return;
    const ok = await r.run(businessService.detachLand(unit.id, detach.landParcelId), "Hubungan lahan dilepas.");
    if (ok) close();
  }

  return (
    <div className="space-y-3" data-testid="land-links">
      {!readOnly && <button type="button" className={outline} onClick={() => { r.reset(); setAdding(true); }}><Plus aria-hidden className="size-4" /> Hubungkan lahan</button>}
      {unit.lands.length === 0 ? <p className="text-sm text-muted">Belum ada lahan terhubung. Relasi lahan bersifat opsional; unit usaha tetap sah tanpa lahan.</p> : (
        <ul className="divide-y divide-mist rounded-xl border border-mist">
          {unit.lands.map((l) => (
            <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm" data-testid="land-link-row">
              {l.land ? (
                <span className="min-w-0">
                  <Link href={`/ipit/dashboard/lahan/${encodeURIComponent(l.landParcelId)}`} className="font-semibold text-forest hover:underline">{l.land.name}</Link> <LandIdText id={l.land.landId} />
                  <span className="block text-xs text-muted">{l.land.locationLabel} · {l.land.areaM2 === null ? "belum diukur" : formatAreaBoth(l.land.areaM2)}{l.relationshipNotes && ` · ${l.relationshipNotes}`}</span>
                  <span className="mt-1 flex flex-wrap gap-1"><LandStatusBadge status={l.land.status} /><VerificationBadge status={l.land.verification} /></span>
                </span>
              ) : <span className="text-muted">Lahan tidak dapat dibaca (tidak ditemukan atau Anda tidak berwenang). ID: {l.landParcelId}</span>}
              {!readOnly && <button type="button" className={cn(rowAct, "text-[#a1301f]")} onClick={() => { r.reset(); setDetach(l); }}>Lepas<span className="sr-only"> {l.land?.name ?? l.landParcelId}</span></button>}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={adding} onClose={close} title="Hubungkan lahan" description="Pilih lahan petani yang sudah terdaftar. Data lahan tidak disalin atau diubah.">
        <div className="space-y-4">
          <LandPicker farmerId={unit.farmerId} selected={picked} exclude={unit.lands.map((l) => l.landParcelId)} name="al" onToggle={(id, on) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)))} />
          <Field id="al-notes" label="Catatan hubungan" optional>{(p) => <input {...p} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <ErrorBox message={r.error} />
          <div className="flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={solid} disabled={r.busy || working || picked.length === 0} onClick={() => void attach()}>{r.busy || working ? "Menghubungkan…" : `Hubungkan${picked.length ? ` (${picked.length})` : ""}`}</button></div>
        </div>
      </Dialog>

      <Dialog open={detach !== null} onClose={close} title="Lepas hubungan lahan?" description="Hubungan antara lahan dan unit usaha dilepas. Data lahan tidak dihapus dan tidak berubah.">
        <ErrorBox message={r.error} />
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={danger} disabled={r.busy} onClick={() => void doDetach()}>{r.busy ? "Melepas…" : "Ya, lepas hubungan"}</button></div>
      </Dialog>
    </div>
  );
}

/* ───────── Siklus produksi ───────── */
const emptyCycle = (commodityId: string): CycleFormValues => ({ commodityId, label: "", startDate: "", estimatedEndDate: "", quantity: "", unit: "", targetProduction: "", targetUnit: "", notes: "" });
const cycleForm = (c: ProductionCycle): CycleFormValues => ({ commodityId: c.commodityId, label: c.label, startDate: c.startDate, estimatedEndDate: c.estimatedEndDate ?? "", quantity: c.quantity === null ? "" : String(c.quantity), unit: c.unit, targetProduction: c.targetProduction === null ? "" : String(c.targetProduction), targetUnit: c.targetUnit, notes: c.notes });

export function CyclesPanel({ unit, onChange, readOnly }: Props) {
  const r = useRunner(onChange);
  const [edit, setEdit] = useState<{ id: string | null; form: CycleFormValues } | null>(null);
  const [status, setStatus] = useState<{ cycle: ProductionCycle; to: string; actualEnd: string; note: string } | null>(null);
  const close = () => { setEdit(null); setStatus(null); r.reset(); };
  const block = cycleAddBlockReason(unit);
  const fe = r.fieldErrors;

  async function save() {
    if (!edit) return;
    const errs = validateCycle(edit.form, unit, edit.id ?? undefined);
    r.setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    const input = buildCycleInput(edit.form);
    const ok = await r.run(edit.id ? businessService.updateCycle(unit.id, edit.id, input) : businessService.addCycle(unit.id, input), edit.id ? "Siklus diperbarui." : "Siklus ditambahkan dengan status Perencanaan.");
    if (ok) close();
  }
  async function changeStatus() {
    if (!status) return;
    const input = { status: status.to as ProductionCycle["status"], actualEndDate: needsActualEnd(status.to as ProductionCycle["status"]) ? status.actualEnd || null : null, note: status.note };
    const errs = validateCycleStatusChange(status.cycle, input, todayIso());
    r.setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    const ok = await r.run(businessService.updateCycleStatus(unit.id, status.cycle.id, input), `Status siklus menjadi ${CYCLE_LABEL[input.status]}.`);
    if (ok) close();
  }
  const set = (k: keyof CycleFormValues, v: string) => { setEdit((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e)); r.setFieldErrors((x) => { const { [k]: _d, ...rest } = x; void _d; return rest; }); };
  const text = (k: keyof CycleFormValues, label: string, o: { type?: string; required?: boolean; hint?: string; list?: boolean } = {}) => (
    <Field id={`cy-${k}`} label={label} required={o.required} optional={!o.required} error={fe[k]} hint={o.hint}>
      {(p) => <><input {...p} type={o.type ?? "text"} list={o.list ? "cy-units" : undefined} className={inputClass} value={edit?.form[k] ?? ""} onChange={(e) => set(k, e.target.value)} />{o.list && <datalist id="cy-units">{unitSuggestions.map((u) => <option key={u} value={u} />)}</datalist>}</>}
    </Field>
  );

  return (
    <div className="space-y-4" data-testid="cycles-panel">
      <p className="text-xs text-muted">Siklus adalah riwayat produksi: tidak dihapus, hanya diubah statusnya atau dibatalkan. Siklus berikutnya dibuat sebagai catatan baru. Fase ini hanya mencatat siklus, bukan aktivitas harian, panen, penjualan, atau keuangan.</p>
      {!readOnly && (
        <div>
          <button type="button" className={outline} disabled={!canAddCycle(unit)} onClick={() => { r.reset(); setEdit({ id: null, form: emptyCycle(unit.commodities[0]?.id ?? "") }); }}><Plus aria-hidden className="size-4" /> Tambah siklus produksi</button>
          {block && <p className="mt-1 text-xs text-muted" data-testid="cycle-block">{block}</p>}
        </div>
      )}
      {unit.commodities.length === 0 ? <p className="text-sm text-muted">Belum ada komoditas, jadi belum ada siklus produksi.</p> : unit.commodities.map((c) => {
        const list = cyclesOf(unit, c.id);
        return (
          <section key={c.id} aria-label={`Siklus ${c.name}`} className="rounded-xl border border-mist p-3">
            <h4 className="font-display text-sm font-bold text-forest">{c.name}{c.variety && ` (${c.variety})`}</h4>
            {list.length === 0 ? <p className="mt-1 text-sm text-muted">Belum ada siklus untuk komoditas ini.</p> : (
              <ul className="mt-2 divide-y divide-mist">
                {[...list].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((cy) => (
                  <li key={cy.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm" data-testid="cycle-row">
                    <span className="min-w-0"><strong>{cy.label}</strong> <CycleBadge status={cy.status} />
                      <span className="block text-xs text-muted">Mulai {formatShortDate(cy.startDate)}{cy.estimatedEndDate && ` · perkiraan selesai ${formatShortDate(cy.estimatedEndDate)}`}{cy.actualEndDate && ` · selesai aktual ${formatShortDate(cy.actualEndDate)}`}</span>
                      {(cy.quantity !== null || cy.targetProduction !== null) && <span className="block text-xs text-muted">{cy.quantity !== null && `Luas/jumlah ${formatQty(cy.quantity, cy.unit)}`}{cy.quantity !== null && cy.targetProduction !== null && " · "}{cy.targetProduction !== null && `Target ${formatQty(cy.targetProduction, cy.targetUnit)}`}</span>}
                      {cy.notes && <span className="block whitespace-pre-line text-xs text-muted">{cy.notes}</span>}</span>
                    {!readOnly && (
                      <span className="flex flex-wrap gap-1">
                        <button type="button" className={rowAct} onClick={() => { r.reset(); setEdit({ id: cy.id, form: cycleForm(cy) }); }}><Pencil aria-hidden className="size-3.5" /> Ubah<span className="sr-only"> {cy.label}</span></button>
                        {nextCycleStatuses(cy.status).length > 0 && <button type="button" className={rowAct} onClick={() => { r.reset(); setStatus({ cycle: cy, to: nextCycleStatuses(cy.status)[0], actualEnd: "", note: "" }); }}>Ubah status<span className="sr-only"> {cy.label}</span></button>}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <Dialog open={edit !== null} onClose={close} title={edit?.id ? "Ubah siklus produksi" : "Tambah siklus produksi"} description={edit?.id ? "Status diubah lewat tombol Ubah status." : "Siklus baru dimulai dengan status Perencanaan."}>
        {edit && (
          <div className="space-y-4">
            <Field id="cy-commodityId" label="Komoditas" required error={fe.commodityId}>
              {(p) => (<select {...p} className={inputClass} disabled={edit.id !== null} value={edit.form.commodityId} onChange={(e) => set("commodityId", e.target.value)}>{unit.commodities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.variety ? ` (${c.variety})` : ""}</option>)}</select>)}
            </Field>
            {text("label", "Label siklus", { required: true, hint: "Misalnya: Musim tanam 1 2026." })}
            <div className="grid gap-4 sm:grid-cols-2">{text("startDate", "Tanggal mulai", { type: "date", required: true })}{text("estimatedEndDate", "Perkiraan selesai", { type: "date" })}</div>
            <div className="grid gap-4 sm:grid-cols-2">{text("quantity", "Luas atau jumlah unit produksi")}{text("unit", "Satuan", { list: true })}</div>
            <div className="grid gap-4 sm:grid-cols-2">{text("targetProduction", "Target produksi")}{text("targetUnit", "Satuan target", { list: true })}</div>
            <Field id="cy-notes" label="Catatan" optional>{(p) => <textarea {...p} rows={2} className={inputClass} value={edit.form.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
            <ErrorBox message={r.error} />
            <div className="flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={solid} disabled={r.busy} onClick={() => void save()}>{r.busy ? "Menyimpan…" : "Simpan siklus"}</button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={status !== null} onClose={close} title="Ubah status siklus" description={status ? `Siklus "${status.cycle.label}" saat ini ${CYCLE_LABEL[status.cycle.status]}.` : ""}>
        {status && (
          <div className="space-y-4">
            <Field id="cs-status" label="Status baru" required error={fe.status}>
              {(p) => (<select {...p} className={inputClass} value={status.to} onChange={(e) => setStatus({ ...status, to: e.target.value })}>{cycleStatusOptions.filter((o) => nextCycleStatuses(status.cycle.status).includes(o.value)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>)}
            </Field>
            {needsActualEnd(status.to as ProductionCycle["status"]) && (
              <Field id="cs-end" label="Tanggal selesai aktual" required error={fe.actualEndDate}>{(p) => <input {...p} type="date" className={inputClass} value={status.actualEnd} onChange={(e) => setStatus({ ...status, actualEnd: e.target.value })} />}</Field>
            )}
            <Field id="cs-note" label={status.to === "dibatalkan" ? "Alasan pembatalan" : "Catatan"} required={status.to === "dibatalkan"} optional={status.to !== "dibatalkan"} error={fe.note}>{(p) => <textarea {...p} rows={2} className={inputClass} value={status.note} onChange={(e) => setStatus({ ...status, note: e.target.value })} />}</Field>
            <p className="text-xs text-muted">Status Selesai, Gagal, dan Dibatalkan bersifat akhir. Untuk siklus berikutnya, buat siklus baru.</p>
            <ErrorBox message={r.error} />
            <div className="flex justify-end gap-2"><button type="button" className={ghost} onClick={close}>Batal</button><button type="button" className={solid} disabled={r.busy} onClick={() => void changeStatus()}>{r.busy ? "Menyimpan…" : "Simpan status"}</button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
