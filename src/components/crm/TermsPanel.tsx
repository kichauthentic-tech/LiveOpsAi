import React, { useMemo, useState } from "react";
import { FileText, Pencil, Trash2, X } from "lucide-react";
import type { Brand, BrandContract, BrandMonthlyCommitment, BrandPlatformRate } from "../../types";
import {
  PERIOD_LABEL,
  currentHourlyRates,
  currentStandard,
  describeTerms,
  feeOf,
  priceWarnings,
  termsFromLegacy,
  termsLabel,
  validateTerms,
  type CommercialTerms,
  type PeriodKind,
  type Platform,
  type TermsPeriod
} from "../../lib/commercial/terms";
import { createTermsPeriod, deleteTermsPeriod, fetchTermsPeriods, updateTermsPeriod } from "../../lib/db/brandTerms";
import { monthCommitmentOf } from "../../lib/performance/brandCommitment";
import { errorMessage } from "../../lib/errorMessage";
import { fmtDateVn, fmtVndShort } from "../../lib/format";
import { useConfirm } from "../../hooks/useConfirm";
import { Field, NumberField, btnCls, btnGhostCls, cardCls, inputCls } from "./fields";
import { TermsEditor } from "./TermsEditor";
import { FeatureOffNote } from "../common/FeatureOffNote";

// HỢP ĐỒNG của một brand × sàn (05/12 — gộp “Điều khoản” + “Hợp đồng” làm một). Hợp đồng = các BẢN theo ngày: mỗi bản mang dịch
// vụ, cách thu phí VÀ giờ + GMV cam kết mỗi tháng. Bản chính nối nhau theo ngày bắt đầu; chiến dịch (11.11…) là bản có ngày kết
// thúc nằm đè lên bản chính. Khi sửa, người sửa chọn rõ “Sửa bản này” (mọi ca của bản tính lại) hay “Bản mới từ ngày…” (ca
// trước ngày đó giữ số cũ) — trước 05/12 nút Sửa mặc định tạo bản mới từ hôm nay ⇒ 2/8 bản trên DB là bản tách do bấm Sửa.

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
  /** Hợp đồng (dựng từ các bản) + dòng cam kết tháng — để hiện cam kết 3 tháng tới. */
  contracts: BrandContract[];
  commitments: BrandMonthlyCommitment[];
  /** Đọc lại hợp đồng + cam kết tháng sau khi lưu (giờ cam kết đổ ra các tháng). */
  onCommitmentsChanged?: () => Promise<void>;
  /** Sang Kế Hoạch Tháng (sửa riêng cam kết một tháng). */
  onOpenMonthPlan?: () => void;
  /** Đóng khung (05/12: khung hợp đồng là MỘT thẻ, nút đóng nằm ngay tiêu đề). */
  onClose?: () => void;
  /** Dòng phụ của kênh (phòng live · tạm dừng kênh) — hiện trong thẻ, dưới lưu ý. */
  channelLine?: React.ReactNode;
}

type SaveMode = "edit" | "new";

interface Draft {
  /** Có id = đang sửa bản này. */
  id?: string;
  kind: PeriodKind;
  label: string;
  /** Ngày bắt đầu khi tạo bản mới / chiến dịch. */
  startDate: string;
  endDate: string;
  note: string;
  terms: CommercialTerms;
  /** Chỉ khi sửa bản chính đã có: sửa tại chỗ hay tạo bản mới từ `newFrom`. */
  mode: SaveMode;
  newFrom: string;
}

const dayBefore = (iso: string): string => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
};
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const addMonths = (m: string, n: number) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
};
const fmtM = (m: string) => `T${Number(m.slice(5, 7))}`;
const clone = (t: CommercialTerms) => JSON.parse(JSON.stringify(t)) as CommercialTerms;

export const TermsPanel: React.FC<Props> = ({ brand, platform, canEdit, today, available, periods, rate, onPeriodsChanged, onMirrorLegacy, onSaveReturnRate, contracts, commitments, onCommitmentsChanged, onOpenMonthPlan, onClose, channelLine }) => {
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const mine = useMemo(() => periods.filter((p) => p.brandId === brand.id && p.platform === platform), [periods, brand.id, platform]);
  const cur = currentStandard(periods, brand.id, platform, today);
  const versions = [...mine].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const liveCampaign = mine.find((p) => p.kind === "campaign" && p.startDate <= today && (!p.endDate || p.endDate >= today));
  const legacyTerms = useMemo(() => termsFromLegacy(brand.billingModel, rate), [brand.billingModel, rate]);
  const otherRates = useMemo(() => currentHourlyRates(periods, today, { brandId: brand.id, platform }), [periods, today, brand.id, platform]);

  // Ngày bắt đầu thật của bản sẽ lưu.
  const effectiveStart = !draft ? "" : draft.id && draft.kind === "standard" && draft.mode === "new" ? draft.newFrom : draft.startDate;
  const issues = draft ? validateTerms(draft.terms) : [];
  const priceIssues = draft ? priceWarnings(draft.terms, otherRates) : [];
  const editing = draft?.id ? mine.find((p) => p.id === draft.id) : undefined;
  const dateProblem =
    !draft ? null
    : !effectiveStart ? "Chọn ngày bắt đầu."
    : draft.endDate && draft.endDate < effectiveStart ? "Ngày kết thúc không được trước ngày bắt đầu."
    : draft.kind === "campaign" && !draft.endDate ? "Chiến dịch cần ngày kết thúc."
    : draft.kind === "campaign" && !draft.label.trim() ? "Đặt tên chiến dịch (vd 11.11)."
    : editing && draft.mode === "new" && effectiveStart <= editing.startDate ? `Bản mới phải bắt đầu sau ${fmtDateVn(editing.startDate)} — hoặc chọn “Sửa bản này”.`
    : null;
  const blocking = issues.some((i) => i.level === "error") || !!dateProblem;
  const needsReturn = !!draft && (draft.terms.fees.some((f) => f.kind === "pct_nmv" && f.basis === "nmv") || draft.terms.gmvBonus?.basis === "nmv");

  const startNew = (kind: PeriodKind, terms: CommercialTerms, label = "") =>
    setDraft({ kind, label, startDate: kind === "standard" ? monthStart(today) : today, endDate: "", note: "", terms, mode: "edit", newFrom: today });
  const startEdit = (p: TermsPeriod) => {
    setDraft({ id: p.id, kind: p.kind, label: p.label, startDate: p.startDate, endDate: p.endDate ?? "", note: p.note ?? "", terms: clone(p.terms), mode: "edit", newFrom: today > p.startDate ? today : "" });
    setError(null);
    setNote(null);
  };

  async function save() {
    if (!draft || blocking) return;
    if (priceIssues.length > 0 && !(await confirm(`${priceIssues.join("\n")}\n\nVẫn lưu?`))) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const input = { brandId: brand.id, platform, kind: draft.kind, label: draft.label, startDate: draft.startDate, endDate: draft.endDate || undefined, terms: draft.terms, note: draft.note };
      let message: string;
      let start = draft.startDate;
      let end = draft.endDate || undefined;
      if (editing && draft.mode === "new" && draft.kind === "standard") {
        // Bản mới từ ngày sau ngày bắt đầu cũ: tạo bản mới, khép bản cũ lại ngày hôm trước (giữ ngày kết thúc cũ cho bản mới).
        start = draft.newFrom;
        end = editing.endDate;
        await createTermsPeriod({ ...input, startDate: start, endDate: end });
        await updateTermsPeriod(editing.id, { ...editing, endDate: dayBefore(start) });
        message = `Đã lưu bản mới từ ${fmtDateVn(start)}; ca trước đó giữ số cũ.`;
      } else if (editing) {
        await updateTermsPeriod(editing.id, input);
        message = `Đã sửa bản từ ${fmtDateVn(draft.startDate)} — mọi ca của bản tính lại.`;
      } else {
        await createTermsPeriod(input);
        message = draft.kind === "standard" ? `Đã lưu hợp đồng, áp dụng từ ${fmtDateVn(draft.startDate)}.` : `Đã lưu chiến dịch ${draft.label}.`;
      }
      const next = await fetchTermsPeriods();
      onPeriodsChanged(next ?? []);
      if (draft.kind === "standard") {
        await onCommitmentsChanged?.(); // "hợp đồng" dựng từ các bản — đọc lại để Kế Hoạch Tháng / Kế Toán thấy bản mới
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
      await onCommitmentsChanged?.();
      setNote("Đã xoá.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const problems = (t: CommercialTerms) => [...validateTerms(t), ...priceWarnings(t, otherRates).map((text) => ({ level: "warn" as const, text }))];
  // Cam kết tháng này + 2 tháng tới — số của từng tháng, nhập ở Kế Hoạch Tháng (05/12: không nằm trong hợp đồng). Chỉ để xem:
  // thưởng theo % cam kết cần GMV cam kết của tháng.
  const months = [0, 1, 2].map((n) => addMonths(monthStart(today), n));
  // Thưởng / giảm phí tính theo % GMV cam kết ⇒ tháng đó phải có GMV cam kết (Kế Toán cũng báo khi chốt tháng).
  const needsMonthGmv = (t: CommercialTerms) => !!t.gmvBonus?.tiers.some((x) => x.fromAmount <= 0) || !!t.gmvPenalty;
  const commitLine = months.map((m) => ({ m, c: monthCommitmentOf(commitments, contracts, brand.id, platform, m) }));

  return (
    <div className={onClose ? "bg-[var(--surface)] border border-blue-500/40 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm" : cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-[var(--text)] flex items-center gap-2"><FileText className="w-4 h-4 text-blue-400" /> {brand.name} · {platform}</h3>
        <div className="flex items-center gap-1">
          {canEdit && available && !draft && cur && <button type="button" onClick={() => startEdit(cur)} className={`${btnGhostCls} flex items-center gap-1`}><Pencil className="w-3 h-3" /> Sửa</button>}
          {onClose && <button type="button" onClick={onClose} className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded" title="Đóng" aria-label="Đóng"><X className="w-4 h-4" /></button>}
        </div>
      </div>

      {!available && <FeatureOffNote what={`lưu hợp đồng (tiền đang tính ${brand.billingModel === "hourly" ? "theo giờ" : "theo %"})`} />}
      {error && <p className="text-xs text-rose-300">{error}</p>}
      {note && <p className="text-xs text-emerald-300">{note}</p>}

      {!draft && available && (
        <>
          {cur ? (
            // Khung xem gọn (05/12, user "thấy có gì thay đổi đâu"): 3 dòng — giá, cam kết, lưu ý. Đọc bằng lời (có dịch vụ),
            // các bản cũ và chiến dịch gập vào một nút; chiến dịch đang chạy thì vẫn hiện ngay dòng giá.
            <div className="space-y-1.5">
              <p className="text-sm font-black text-[var(--text)]">
                {termsLabel(cur.terms)}
                <span className="ml-2 text-2xs font-normal text-[var(--text-muted)]">từ {fmtDateVn(cur.startDate)}</span>
                {liveCampaign && <span className="ml-2 text-2xs font-bold text-amber-300">· đang chạy chiến dịch {liveCampaign.label || ""}{liveCampaign.endDate ? ` tới ${fmtDateVn(liveCampaign.endDate)}` : ""}</span>}
              </p>
              <p className="text-2xs text-[var(--text-muted)]">
                Cam kết:{" "}
                {commitLine.map(({ m, c }, i) => (
                  <span key={m}>
                    {i > 0 && " · "}
                    {fmtM(m)} <b className="text-[var(--text)]">{c.hours > 0 ? `${c.hours}h` : "—"}</b>
                    {c.gmv ? ` / ${fmtVndShort(c.gmv)}` : ""}
                  </span>
                ))}
                {onOpenMonthPlan && <button type="button" onClick={onOpenMonthPlan} className="ml-2 font-bold text-[var(--accent-text)] hover:underline">Nhập ở Kế Hoạch Tháng →</button>}
              </p>
              {problems(cur.terms).map((i, k) => <p key={k} className={`text-2xs ${i.level === "error" ? "text-rose-300" : "text-amber-300"}`}>{i.text}</p>)}
              {needsMonthGmv(cur.terms) && !commitLine[0].c.gmv && <p className="text-2xs text-amber-300">Thưởng theo % cam kết cần GMV cam kết {fmtM(commitLine[0].m)} — chưa nhập.</p>}
              {commitLine.filter(({ c }) => !!c.gmv && c.gmv < 1_000_000).map(({ m, c }) => <p key={m} className="text-2xs text-rose-300">GMV cam kết {fmtM(m)} = {c.gmv!.toLocaleString("vi-VN")} — thiếu số 0? Sửa ở Kế Hoạch Tháng.</p>)}
              {channelLine}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[var(--text-muted)]">Chưa có hợp đồng — ca kênh này chưa ra doanh thu.</p>
              {canEdit && <button type="button" onClick={() => startNew("standard", legacyTerms)} className={btnCls}>Khai hợp đồng</button>}
              {channelLine}
            </div>
          )}

          {(versions.length > 0 || (canEdit && cur)) && (
            <details className="text-xs">
              <summary className="cursor-pointer text-2xs font-bold text-[var(--text-muted)]">Lịch sử & chiến dịch{versions.length > 1 ? ` (${versions.length} bản)` : ""}</summary>
              <div className="mt-2 space-y-1.5">
                {cur && (
                  <ul className="space-y-0.5 text-2xs text-[var(--text-muted)] list-disc pl-4">
                    {describeTerms(cur.terms).map((l, i) => <li key={i}>{l}</li>)}
                  </ul>
                )}
                {versions.map((p) => {
                  const isCur = p.id === cur?.id;
                  return (
                    <div key={p.id} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 ${isCur ? "border-[var(--accent)]/45" : "border-[var(--border)]"}`}>
                      <p className="text-xs text-[var(--text)] min-w-0">
                        <b>{fmtDateVn(p.startDate)} → {p.endDate ? fmtDateVn(p.endDate) : "nay"}</b>
                        {p.kind !== "standard" && <span className="text-amber-300"> · {PERIOD_LABEL[p.kind]}{p.label ? ` ${p.label}` : ""}</span>}
                        {p.kind === "standard" && p.label && <span className="text-[var(--text-muted)]"> · {p.label}</span>}
                        <span className="text-[var(--text-muted)]"> · {termsLabel(p.terms)}</span>
                        {isCur && <span className="text-[var(--accent-text)]"> · đang chạy</span>}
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
                {canEdit && cur && (
                  <button type="button" onClick={() => startNew("campaign", clone(cur.terms))} className="text-2xs font-bold text-[var(--accent-text)] hover:underline">+ Chiến dịch (11.11…)</button>
                )}
              </div>
            </details>
          )}
        </>
      )}

      {draft && (
        <div className="space-y-4">
          <TermsEditor terms={draft.terms} onChange={(terms) => setDraft({ ...draft, terms })} canEdit={canEdit} />

          {needsReturn && (
            <NumberField
              key={`ret-${platform}`}
              label="% hoàn huỷ dự kiến (để ra NMV)"
              current={rate && rate.returnRate > 0 ? `${rate.returnRate}%` : "chưa nhập"}
              placeholder="% mới"
              max={100}
              step={0.1}
              canEdit={canEdit}
              hint="Hết tháng + 15 ngày thì Kế Toán thay bằng % hoàn thật của shop."
              onSave={onSaveReturnRate}
            />
          )}

          {/* Áp dụng từ ngày nào */}
          {draft.kind === "campaign" ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Tên chiến dịch"><input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="vd 11.11" className={inputCls} /></Field>
              <Field label="Từ ngày"><input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} /></Field>
              <Field label="Đến ngày"><input type="date" value={draft.endDate} min={draft.startDate || undefined} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} className={inputCls} /></Field>
            </div>
          ) : editing ? (
            // Một hàng (05/12): Áp dụng [Sửa bản này | Bản mới] từ [ngày]. Giải thích ở title — sửa bản này = mọi ca của bản tính
            // lại (sửa số nhập sai); bản mới = ca trước ngày đó giữ số cũ (brand đổi giá).
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="w-20 shrink-0 text-xs font-bold text-[var(--text-muted)]">Áp dụng</span>
              <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1" role="radiogroup" aria-label="Cách lưu">
                {([["edit", "Sửa bản này", "Mọi ca của bản tính lại theo số mới — dùng khi sửa số nhập sai"], ["new", "Bản mới", "Ca trước ngày áp dụng giữ số cũ — dùng khi brand đổi giá"]] as [SaveMode, string, string][]).map(([k, label, hint]) => (
                  <button key={k} type="button" role="radio" aria-checked={draft.mode === k} title={hint} onClick={() => setDraft({ ...draft, mode: k })} className={`min-h-6 px-3 py-1.5 rounded-lg text-xs font-bold ${draft.mode === k ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-2xs text-[var(--text-muted)]">từ</span>
              {draft.mode === "edit" ? (
                <div className="w-40"><input type="date" aria-label="Bản này bắt đầu từ ngày" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} /></div>
              ) : (
                <div className="w-40"><input type="date" aria-label="Bản mới áp dụng từ ngày" value={draft.newFrom} min={editing.startDate} onChange={(e) => setDraft({ ...draft, newFrom: e.target.value })} className={inputCls} /></div>
              )}
            </div>
          ) : (
            <Field label="Áp dụng từ ngày" className="sm:max-w-xs"><input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} /></Field>
          )}

          {(issues.some((i) => i.level === "error") || dateProblem || priceIssues.length > 0) && (
            <div className="space-y-0.5">
              {issues.filter((i) => i.level === "error").map((i, k) => <p key={k} className="text-2xs text-rose-300">{i.text}</p>)}
              {dateProblem && <p className="text-2xs text-rose-300">{dateProblem}</p>}
              {priceIssues.map((t, k) => <p key={`p${k}`} className="text-2xs text-amber-300">{t}</p>)}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={busy || blocking} className={btnCls}>{busy ? "Đang lưu…" : "Lưu"}</button>
            <button type="button" onClick={() => setDraft(null)} disabled={busy} className={btnGhostCls}>Huỷ</button>
            {!blocking && issues.some((i) => i.level === "warn") && <span className="text-2xs text-amber-300">{issues.filter((i) => i.level === "warn").length} lưu ý — xem sau khi lưu</span>}
          </div>
        </div>
      )}
    </div>
  );
};

/** Nhãn phí live ngắn cho bảng hợp đồng ("750K/giờ", "16% NMV"). */
export function liveFeeLabel(t: CommercialTerms): string {
  const h = feeOf(t, "per_hour");
  const p = feeOf(t, "pct_nmv");
  return [h ? `${fmtVndShort(h.rate)}/giờ` : "", p ? `${p.pct}% ${p.basis === "gmv" ? "GMV" : "NMV"}` : ""].filter(Boolean).join(" + ") || "—";
}
