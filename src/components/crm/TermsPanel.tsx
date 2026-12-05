import React, { useMemo, useState } from "react";
import { FileText, Pencil, Trash2, X } from "lucide-react";
import type { Brand, BrandPlatformRate } from "../../types";
import {
  PERIOD_LABEL,
  currentHourlyRates,
  currentStandard,
  feeOf,
  liveIssues,
  termsFromLegacy,
  type CommercialTerms,
  type PeriodKind,
  type Platform,
  type TermsPeriod
} from "../../lib/commercial/terms";
import { createTermsPeriod, deleteTermsPeriod, fetchTermsPeriods, updateTermsPeriod } from "../../lib/db/brandTerms";
import { errorMessage } from "../../lib/errorMessage";
import { fmtDateVn, fmtVndShort } from "../../lib/format";
import { useConfirm } from "../../hooks/useConfirm";
import { Field, btnCls, btnGhostCls, cardCls, inputCls } from "./fields";
import { TermsEditor } from "./TermsEditor";
import { FeatureOffNote } from "../common/FeatureOffNote";

// GIÁ của một brand × sàn (05/12 tối, user: "CRM chỉ để ước tính lãi từng ca live — cấu hình nhẹ nhàng"). Xem: một dòng giá
// (750K/giờ hoặc 16% NMV · hoàn 15%) + lưu ý + phòng live. Sửa: thu theo giờ / % NMV, % hoàn, dịch vụ; lưu “Sửa bản này” (mọi ca
// tính lại — sửa số nhập sai) hay “Bản mới từ ngày…” (brand đổi giá, ca trước giữ số cũ). Cam kết giờ / GMV là số của tháng (Kế
// Hoạch Tháng); thưởng, phí Ads… là việc kế toán — không ở đây.

interface Props {
  brand: Brand;
  platform: Platform;
  canEdit: boolean;
  today: string;
  /** false = DB chưa có bảng điều khoản — nói rõ, không cho sửa. */
  available: boolean;
  periods: TermsPeriod[];
  rate?: BrandPlatformRate;
  onPeriodsChanged: (next: TermsPeriod[]) => void;
  /** Bản chính đang chạy vừa đổi ⇒ chép đơn giá / % / phạm vi sang chỗ các màn cũ còn đọc (một người ghi duy nhất). */
  onMirrorLegacy: (terms: CommercialTerms) => Promise<void>;
  onSaveReturnRate: (v: number) => Promise<boolean>;
  /** Đọc lại "hợp đồng" (dựng từ các bản) sau khi lưu / xoá. */
  onContractsChanged?: () => Promise<void>;
  onClose?: () => void;
  /** Dòng phụ của kênh (phòng live · tạm dừng kênh). */
  channelLine?: React.ReactNode;
}

type SaveMode = "edit" | "new";

interface Draft {
  id?: string;
  kind: PeriodKind;
  label: string;
  startDate: string;
  endDate: string;
  note: string;
  terms: CommercialTerms;
  mode: SaveMode;
  newFrom: string;
  returnRate: number;
}

const dayBefore = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
};
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const clone = (t: CommercialTerms) => JSON.parse(JSON.stringify(t)) as CommercialTerms;

/** Nhãn giá ngắn ("750K/giờ", "16% NMV"). */
export function liveFeeLabel(t: CommercialTerms): string {
  const h = feeOf(t, "per_hour");
  const p = feeOf(t, "pct_nmv");
  return [h ? `${fmtVndShort(h.rate)}/giờ` : "", p ? `${p.pct}% ${p.basis === "gmv" ? "GMV" : "NMV"}` : ""].filter(Boolean).join(" + ") || "—";
}

/** Account thu theo % NMV (cần % hoàn). */
export const isNmvTerms = (t: CommercialTerms) => !feeOf(t, "per_hour") && feeOf(t, "pct_nmv")?.basis === "nmv";

export const TermsPanel: React.FC<Props> = ({ brand, platform, canEdit, today, available, periods, rate, onPeriodsChanged, onMirrorLegacy, onSaveReturnRate, onContractsChanged, onClose, channelLine }) => {
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const mine = useMemo(() => periods.filter((p) => p.brandId === brand.id && p.platform === platform), [periods, brand.id, platform]);
  const cur = currentStandard(periods, brand.id, platform, today);
  const versions = [...mine].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const legacyTerms = useMemo(() => termsFromLegacy(brand.billingModel, rate), [brand.billingModel, rate]);
  const otherRates = useMemo(() => currentHourlyRates(periods, today, { brandId: brand.id, platform }), [periods, today, brand.id, platform]);
  const savedReturn = rate?.returnRate ?? 0;

  const effectiveStart = !draft ? "" : draft.id && draft.kind === "standard" && draft.mode === "new" ? draft.newFrom : draft.startDate;
  const issues = draft ? liveIssues(draft.terms, draft.returnRate, otherRates) : [];
  const editing = draft?.id ? mine.find((p) => p.id === draft.id) : undefined;
  const dateProblem =
    !draft ? null
    : !effectiveStart ? "Chọn ngày bắt đầu."
    : editing && draft.mode === "new" && effectiveStart <= editing.startDate ? `Bản mới phải bắt đầu sau ${fmtDateVn(editing.startDate)} — hoặc chọn “Sửa bản này”.`
    : null;
  const blocking = issues.some((i) => i.level === "error") || !!dateProblem;

  const startNew = (terms: CommercialTerms) =>
    setDraft({ kind: "standard", label: "", startDate: monthStart(today), endDate: "", note: "", terms, mode: "edit", newFrom: today, returnRate: savedReturn });
  const startEdit = (p: TermsPeriod) => {
    setDraft({ id: p.id, kind: p.kind, label: p.label, startDate: p.startDate, endDate: p.endDate ?? "", note: p.note ?? "", terms: clone(p.terms), mode: "edit", newFrom: today > p.startDate ? today : "", returnRate: savedReturn });
    setError(null);
    setNote(null);
  };

  async function save() {
    if (!draft || blocking) return;
    const warns = issues.filter((i) => i.level === "warn").map((i) => i.text);
    if (warns.length > 0 && !(await confirm(`${warns.join("\n")}\n\nVẫn lưu?`))) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const input = { brandId: brand.id, platform, kind: draft.kind, label: draft.label, startDate: draft.startDate, endDate: draft.endDate || undefined, terms: draft.terms, note: draft.note };
      let message: string;
      let start = draft.startDate;
      let end = draft.endDate || undefined;
      if (editing && draft.mode === "new" && draft.kind === "standard") {
        start = draft.newFrom;
        end = editing.endDate;
        await createTermsPeriod({ ...input, startDate: start, endDate: end });
        await updateTermsPeriod(editing.id, { ...editing, endDate: dayBefore(start) });
        message = `Đã lưu giá mới từ ${fmtDateVn(start)}; ca trước đó giữ số cũ.`;
      } else if (editing) {
        await updateTermsPeriod(editing.id, input);
        message = "Đã sửa — mọi ca của bản này tính lại.";
      } else {
        await createTermsPeriod(input);
        message = `Đã lưu giá, áp dụng từ ${fmtDateVn(draft.startDate)}.`;
      }
      if (isNmvTerms(draft.terms) && draft.returnRate !== savedReturn) await onSaveReturnRate(draft.returnRate);
      const next = await fetchTermsPeriods();
      onPeriodsChanged(next ?? []);
      if (draft.kind === "standard") {
        await onContractsChanged?.();
        const active = start <= today && (!end || end >= today);
        if (active) await onMirrorLegacy(draft.terms);
      }
      setDraft(null);
      setNote(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: TermsPeriod) {
    if (!(await confirm(`Xoá ${p.kind === "campaign" ? `chiến dịch ${p.label}` : `bản từ ${fmtDateVn(p.startDate)}`}?\n\nCa trong khoảng này tính theo bản khác phủ ngày đó (nếu có).`, { danger: true }))) return;
    setBusy(true);
    setError(null);
    try {
      await deleteTermsPeriod(p.id);
      const next = await fetchTermsPeriods();
      onPeriodsChanged(next ?? []);
      await onContractsChanged?.();
      setNote("Đã xoá.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={onClose ? "bg-[var(--surface)] border border-blue-500/40 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm" : cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-[var(--text)] flex items-center gap-2"><FileText className="w-4 h-4 text-blue-400" /> {brand.name} · {platform}</h3>
        <div className="flex items-center gap-1">
          {canEdit && available && !draft && cur && <button type="button" onClick={() => startEdit(cur)} className={`${btnGhostCls} flex items-center gap-1`}><Pencil className="w-3 h-3" /> Sửa</button>}
          {onClose && <button type="button" onClick={onClose} className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded" title="Đóng" aria-label="Đóng"><X className="w-4 h-4" /></button>}
        </div>
      </div>

      {!available && <FeatureOffNote what={`lưu giá (tiền đang tính ${brand.billingModel === "hourly" ? "theo giờ" : "theo %"})`} />}
      {error && <p className="text-xs text-rose-300">{error}</p>}
      {note && <p className="text-xs text-emerald-300">{note}</p>}

      {!draft && available && (
        <>
          {cur ? (
            <div className="space-y-1.5">
              <p className="text-sm font-black text-[var(--text)]">
                {liveFeeLabel(cur.terms)}
                {isNmvTerms(cur.terms) && <span className="font-bold"> · hoàn {savedReturn}%</span>}
                <span className="ml-2 text-2xs font-normal text-[var(--text-muted)]">từ {fmtDateVn(cur.startDate)}</span>
              </p>
              {liveIssues(cur.terms, savedReturn, otherRates).map((i, k) => <p key={k} className={`text-2xs ${i.level === "error" ? "text-rose-300" : "text-amber-300"}`}>{i.text}</p>)}
              {channelLine}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[var(--text-muted)]">Chưa có giá — ca kênh này chưa ra doanh thu.</p>
              {canEdit && <button type="button" onClick={() => startNew(legacyTerms)} className={btnCls}>Nhập giá</button>}
              {channelLine}
            </div>
          )}

          {versions.length > 1 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-2xs font-bold text-[var(--text-muted)]">Các bản giá ({versions.length})</summary>
              <div className="mt-2 space-y-1.5">
                {versions.map((p) => {
                  const isCur = p.id === cur?.id;
                  return (
                    <div key={p.id} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 ${isCur ? "border-[var(--accent)]/45" : "border-[var(--border)]"}`}>
                      <p className="text-xs text-[var(--text)] min-w-0">
                        <b>{fmtDateVn(p.startDate)} → {p.endDate ? fmtDateVn(p.endDate) : "nay"}</b>
                        {p.kind !== "standard" && <span className="text-amber-300"> · {PERIOD_LABEL[p.kind]}{p.label ? ` ${p.label}` : ""}</span>}
                        {p.kind === "standard" && p.label && <span className="text-[var(--text-muted)]"> · {p.label}</span>}
                        <span className="text-[var(--text-muted)]"> · {liveFeeLabel(p.terms)}</span>
                      </p>
                      {canEdit && (
                        <div className="flex items-center shrink-0">
                          <button type="button" onClick={() => startEdit(p)} disabled={busy} className="p-1.5 text-[var(--text-faint)] hover:text-[var(--text)]" aria-label="Sửa bản"><Pencil className="w-3.5 h-3.5" /></button>
                          <button type="button" onClick={() => remove(p)} disabled={busy} className="p-1.5 text-[var(--text-faint)] hover:text-rose-400" aria-label="Xoá bản"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>
          )}
        </>
      )}

      {draft && (
        <div className="space-y-4">
          <TermsEditor terms={draft.terms} onChange={(terms) => setDraft({ ...draft, terms })} canEdit={canEdit} returnRate={draft.returnRate} onReturnRate={(v) => setDraft({ ...draft, returnRate: v })} />

          {editing ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="w-20 shrink-0 text-xs font-bold text-[var(--text-muted)]">Áp dụng</span>
              <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1" role="radiogroup" aria-label="Cách lưu">
                {([["edit", "Sửa bản này", "Mọi ca của bản tính lại theo số mới — dùng khi sửa số nhập sai"], ["new", "Giá mới", "Ca trước ngày áp dụng giữ số cũ — dùng khi brand đổi giá"]] as [SaveMode, string, string][]).map(([k, label, hint]) => (
                  <button key={k} type="button" role="radio" aria-checked={draft.mode === k} title={hint} onClick={() => setDraft({ ...draft, mode: k })} className={`min-h-6 px-3 py-1.5 rounded-lg text-xs font-bold ${draft.mode === k ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {draft.mode === "new" && (
                <>
                  <span className="text-2xs text-[var(--text-muted)]">từ</span>
                  <div className="w-40"><input type="date" aria-label="Giá mới áp dụng từ ngày" value={draft.newFrom} min={editing.startDate} onChange={(e) => setDraft({ ...draft, newFrom: e.target.value })} className={inputCls} /></div>
                </>
              )}
            </div>
          ) : (
            <Field label="Áp dụng từ ngày" className="sm:max-w-xs"><input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} /></Field>
          )}

          {(issues.length > 0 || dateProblem) && (
            <div className="space-y-0.5">
              {issues.map((i, k) => <p key={k} className={`text-2xs ${i.level === "error" ? "text-rose-300" : "text-amber-300"}`}>{i.text}</p>)}
              {dateProblem && <p className="text-2xs text-rose-300">{dateProblem}</p>}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={busy || blocking} className={btnCls}>{busy ? "Đang lưu…" : "Lưu"}</button>
            <button type="button" onClick={() => setDraft(null)} disabled={busy} className={btnGhostCls}>Huỷ</button>
          </div>
        </div>
      )}
    </div>
  );
};
