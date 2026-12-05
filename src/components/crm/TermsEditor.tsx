import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  FEE_LABEL,
  feeOf,
  newFee,
  newRateRule,
  ruleIsUnconditional,
  type CommercialTerms,
  type FeeComponent,
  type FeeKind,
  type RateRule,
  type ServiceKey
} from "../../lib/commercial/terms";
import { fmtVndFull } from "../../lib/format";
import { Field, NumInput, Pill, btnGhostCls, inputCls } from "./fields";

// Form hợp đồng (05/12, bản gọn — 3 hàng): phí live (giờ HOẶC % NMV), phí Ads, thưởng vượt GMV cam kết (cam kết giờ + GMV nhập
// theo tháng ở Kế Hoạch Tháng, không ở đây). Dịch vụ
// (hiếm đổi) gập vào “Khoản khác”, tên mục ghi sẵn dịch vụ đang chọn. Mọi khoản khác (phí cố định, booking creator, luật giá, phụ thu trợ,
// giảm phí khi hụt, xử lý thiếu giờ, mức tối thiểu, trần, thưởng nhiều bậc…) gập trong “Khoản khác” — công thức ở fees.ts giữ
// nguyên (user 05/12: gập, không xoá). Chỉ sửa bản nháp trong bộ nhớ (onChange); lưu / áp dụng từ ngày nào do TermsPanel lo.

interface Props {
  terms: CommercialTerms;
  onChange: (t: CommercialTerms) => void;
  canEdit: boolean;
}

const LIVE_MODES: { key: ServiceKey | "none"; label: string }[] = [
  { key: "live", label: "Live trọn ca" },
  { key: "host_supply", label: "Chỉ cấp host" },
  { key: "studio_rental", label: "Thuê phòng" },
  { key: "none", label: "Không có ca live" }
];
const LIVE_KEYS: ServiceKey[] = ["live", "host_supply", "studio_rental"];
type LiveFee = "per_hour" | "pct_nmv" | "none";

/** Thưởng đơn giản = một bậc, ngưỡng theo % GMV cam kết, không trần — kiểu 4/6 account đang dùng. */
const simpleBonus = (t: CommercialTerms) => !t.gmvBonus || (t.gmvBonus.tiers.length === 1 && t.gmvBonus.tiers[0].fromAmount <= 0 && t.gmvBonus.cap <= 0 && t.gmvBonus.basis === "gmv");

/** Có dùng khoản nào ngoài 8 ô chính không — có thì mở sẵn “Khoản khác” để người sửa không bỏ sót. */
export function usesExtras(t: CommercialTerms): boolean {
  const hour = feeOf(t, "per_hour");
  const pct = feeOf(t, "pct_nmv");
  const ads = feeOf(t, "ads_mgmt");
  return (
    t.fees.some((f) => f.kind === "fixed_monthly" || f.kind === "affiliate_booking") ||
    (!!hour && (hour.coHostExtra > 0 || hour.rules.length > 0)) ||
    (!!pct && pct.basis === "gmv") ||
    (!!hour && !!pct) ||
    (!!ads && ads.minFee > 0) ||
    t.shortfall.mode !== "none" ||
    !!t.gmvPenalty ||
    !simpleBonus(t) ||
    t.adsBudgetBy === "yfb" ||
    t.services.some((s) => s === "host_supply" || s === "studio_rental" || s === "training")
  );
}

/** Một hàng của form gọn: nhãn cột trái cố định, ô nhập nối ngay sau (05/12 — trước mỗi ô một hàng, thẻ cao ~725px). */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <span className="w-20 shrink-0 text-xs font-bold text-[var(--text-muted)]">{label}</span>
      {children}
    </div>
  );
}

export const TermsEditor: React.FC<Props> = ({ terms, onChange, canEdit }) => {
  const set = (patch: Partial<CommercialTerms>) => onChange({ ...terms, ...patch });
  const liveMode: ServiceKey | "none" = LIVE_KEYS.find((k) => terms.services.includes(k)) ?? "none";
  const hour = feeOf(terms, "per_hour");
  const pct = feeOf(terms, "pct_nmv");
  const ads = feeOf(terms, "ads_mgmt");
  const liveFee: LiveFee = hour ? "per_hour" : pct ? "pct_nmv" : "none";
  const tier = terms.gmvBonus?.tiers[0];

  const setLiveMode = (m: ServiceKey | "none") => {
    const rest = terms.services.filter((s) => !LIVE_KEYS.includes(s));
    set({ services: m === "none" ? rest : [m, ...rest], inhouseLive: m === "none" ? false : terms.inhouseLive || m === "host_supply" });
  };
  const toggleService = (k: ServiceKey) => {
    if (k === "live") return setLiveMode(liveMode === "none" ? "live" : "none");
    const on = !terms.services.includes(k);
    const services = on ? [...terms.services, k] : terms.services.filter((s) => s !== k);
    // Bỏ dịch vụ thì bỏ luôn khoản phí đi kèm, tránh phí “mồ côi”.
    const drop: FeeKind | null = !on && k === "ads" ? "ads_mgmt" : !on && k === "affiliate" ? "affiliate_booking" : null;
    set({ services, fees: drop ? terms.fees.filter((f) => f.kind !== drop) : terms.fees });
  };
  const patchFee = (id: string, patch: Partial<FeeComponent>) => set({ fees: terms.fees.map((f) => (f.id === id ? ({ ...f, ...patch } as FeeComponent) : f)) });
  // Đổi cách thu phí live: thay khoản giờ/% bằng khoản mới (giữ nguyên số nếu đổi qua lại trong cùng lần sửa thì phải gõ lại — cố ý,
  // 750.000 đ/giờ không thể thành 750.000%).
  const setLiveFee = (k: LiveFee) => {
    if (k === liveFee) return;
    const rest = terms.fees.filter((f) => f.kind !== "per_hour" && f.kind !== "pct_nmv");
    set({ fees: k === "none" ? rest : [newFee(k), ...rest] });
  };
  const setAdsPct = (v: number) => {
    if (ads) return set({ fees: v > 0 || ads.minFee > 0 ? terms.fees.map((f) => (f.id === ads.id ? { ...ads, pct: v } : f)) : terms.fees.filter((f) => f.id !== ads.id) });
    // Gõ phí Ads > 0 ⇒ tự tick dịch vụ Ads (ô dịch vụ đã gập vào “Khoản khác”). Về 0 KHÔNG bỏ dịch vụ: có account chạy Ads mà
    // phí gồm trong giá (Franklin Shopee).
    if (v > 0) set({ fees: [...terms.fees, { ...(newFee("ads_mgmt") as Extract<FeeComponent, { kind: "ads_mgmt" }>), pct: v }], services: terms.services.includes("ads") ? terms.services : [...terms.services, "ads"] });
  };
  const setBonus = (p: { pct?: number; from?: number }) => {
    const cur = tier ?? { fromPctOfCommit: 100, fromAmount: 0, pct: 0 };
    const next = { ...cur, pct: p.pct ?? cur.pct, fromPctOfCommit: p.from ?? cur.fromPctOfCommit };
    set({ gmvBonus: next.pct > 0 ? { basis: terms.gmvBonus?.basis ?? "gmv", cap: terms.gmvBonus?.cap ?? 0, tiers: [next, ...(terms.gmvBonus?.tiers.slice(1) ?? [])] } : null });
  };

  const extraFees = terms.fees.filter((f) => f.kind === "fixed_monthly" || f.kind === "affiliate_booking");
  const addable: FeeKind[] = ["fixed_monthly", ...(terms.fees.some((f) => f.kind === "affiliate_booking") ? [] : (["affiliate_booking"] as FeeKind[]))];

  // Tóm tắt dịch vụ trên tiêu đề "Khoản khác" — dịch vụ hiếm khi đổi nên gập, nhưng vẫn nhìn thấy đang chọn gì.
  const serviceSummary = [liveMode !== "none" ? "Live" : "", terms.services.includes("ads") ? "Ads" : "", terms.services.includes("affiliate") ? "Affiliate" : "", terms.inhouseLive ? "brand tự live" : ""].filter(Boolean).join(", ");

  return (
    <div className="space-y-3">
      {liveMode !== "none" && (
        <Row label="Phí live">
          <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1" role="radiogroup" aria-label="Cách thu phí live">
            {([["per_hour", "Theo giờ"], ["pct_nmv", "% doanh số"], ["none", "Không thu"]] as [LiveFee, string][]).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={liveFee === k} disabled={!canEdit} onClick={() => setLiveFee(k)} className={`min-h-6 px-3 py-1.5 rounded-lg text-xs font-bold ${liveFee === k ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                {label}
              </button>
            ))}
          </div>
          {hour && <div className="w-40"><NumInput label="Đơn giá mỗi giờ live" value={hour.rate} step={10000} disabled={!canEdit} suffix="/giờ" onChange={(v) => patchFee(hour.id, { rate: v })} /></div>}
          {!hour && pct && <div className="w-24"><NumInput label="Tỷ lệ thu trên doanh số" value={pct.pct} max={100} step={0.1} disabled={!canEdit} suffix="%" onChange={(v) => patchFee(pct.id, { pct: v })} /></div>}
          {!hour && pct && <span className="text-2xs text-[var(--text-muted)]">{pct.basis === "gmv" ? "GMV" : "NMV"}</span>}
        </Row>
      )}
      {hour && pct && <p className="text-2xs text-amber-300">Thu cả giờ lẫn % — số % ở “Khoản khác”.</p>}
      {hour && hour.rules.some(ruleIsUnconditional) && <p className="text-2xs text-rose-300">Có luật giá áp cho mọi giờ — xem “Khoản khác”.</p>}

      <Row label="Phí Ads">
        <div className="w-24"><NumInput label="Phần trăm chi tiêu Ads" value={ads?.pct ?? 0} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={setAdsPct} /></div>
        <span className="text-2xs text-[var(--text-muted)]">chi tiêu Ads (tự lấy theo ngày)</span>
      </Row>

      <Row label="Thưởng">
        {simpleBonus(terms) ? (
          <>
            <div className="w-20"><NumInput label="Phần trăm thưởng trên phần GMV vượt" value={tier?.pct ?? 0} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={(v) => setBonus({ pct: v })} /></div>
            <span className="text-2xs text-[var(--text-muted)]">phần vượt, từ</span>
            <div className="w-20"><NumInput label="Mốc tính thưởng, phần trăm GMV cam kết" value={tier?.fromPctOfCommit ?? 100} step={5} disabled={!canEdit || !tier} suffix="%" onChange={(v) => setBonus({ from: v })} /></div>
            <span className="text-2xs text-[var(--text-muted)]">GMV cam kết tháng</span>
          </>
        ) : (
          <span className="text-2xs text-[var(--text-muted)]">nhiều bậc — sửa ở “Khoản khác”</span>
        )}
      </Row>

      <details className="text-xs" open={usesExtras(terms)}>
        <summary className="cursor-pointer font-bold text-[var(--text-muted)]">Khoản khác{serviceSummary ? <span className="font-normal"> · {serviceSummary}</span> : null}</summary>
        <div className="mt-3 space-y-4">
          <Field label="Dịch vụ YFB làm">
            <div className="flex flex-wrap gap-1.5">
              <Pill on={terms.services.includes("ads")} disabled={!canEdit} onClick={() => toggleService("ads")}>Ads</Pill>
              <Pill on={terms.services.includes("affiliate")} disabled={!canEdit} onClick={() => toggleService("affiliate")}>Affiliate</Pill>
              {liveMode !== "none" && <Pill on={terms.inhouseLive} disabled={!canEdit} onClick={() => set({ inhouseLive: !terms.inhouseLive })} title="Report rút gọn trang Toàn shop, bỏ nhóm đối chứng">Brand cũng tự live</Pill>}
            </div>
          </Field>
          <Field label="Hình thức live">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Hình thức livestream">
              {LIVE_MODES.map((m) => <Pill key={m.key} on={liveMode === m.key} disabled={!canEdit} onClick={() => setLiveMode(m.key)}>{m.label}</Pill>)}
              <Pill on={terms.services.includes("training")} disabled={!canEdit} onClick={() => toggleService("training")}>Đào tạo</Pill>
            </div>
          </Field>
          {terms.services.includes("ads") && (
            <Field label="Ngân sách Ads">
              <div className="flex flex-wrap gap-1.5">
                <Pill on={terms.adsBudgetBy === "brand"} disabled={!canEdit} onClick={() => set({ adsBudgetBy: "brand" })}>Brand trả</Pill>
                <Pill on={terms.adsBudgetBy === "yfb"} disabled={!canEdit} onClick={() => set({ adsBudgetBy: "yfb" })}>YFB ứng</Pill>
              </div>
            </Field>
          )}
          {hour && (
            <div className="space-y-2">
              <Field label="Phụ thu khi có trợ live / giờ" className="sm:max-w-xs"><NumInput label="Phụ thu mỗi giờ khi có trợ live" value={hour.coHostExtra} step={10000} disabled={!canEdit} onChange={(v) => patchFee(hour.id, { coHostExtra: v })} /></Field>
              <RateRules rules={hour.rules} base={hour.rate} canEdit={canEdit} onChange={(rules) => patchFee(hour.id, { rules })} />
            </div>
          )}
          {pct && (
            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              {hour && <Field label="% doanh số"><NumInput label="Tỷ lệ thu trên doanh số" value={pct.pct} max={100} step={0.1} disabled={!canEdit} suffix="%" onChange={(v) => patchFee(pct.id, { pct: v })} /></Field>}
              <Field label="% doanh số tính trên">
                <select value={pct.basis} disabled={!canEdit} onChange={(e) => patchFee(pct.id, { basis: e.target.value as "nmv" | "gmv" })} className={inputCls}>
                  <option value="nmv">NMV (sau hoàn huỷ)</option>
                  <option value="gmv">GMV</option>
                </select>
              </Field>
            </div>
          )}
          {ads && <Field label="Phí Ads tối thiểu / tháng" className="sm:max-w-xs"><NumInput label="Phí quản lý Ads tối thiểu" value={ads.minFee} step={100000} disabled={!canEdit} onChange={(v) => patchFee(ads.id, { minFee: v })} /></Field>}
          {extraFees.map((f) => <FeeRow key={f.id} fee={f} canEdit={canEdit} onPatch={(p) => patchFee(f.id, p)} onRemove={() => set({ fees: terms.fees.filter((x) => x.id !== f.id) })} />)}
          {canEdit && (
            <select
              value=""
              onChange={(e) => {
                const k = e.target.value as FeeKind;
                if (!k) return;
                const services = new Set(terms.services);
                if (k === "affiliate_booking") services.add("affiliate");
                set({ fees: [...terms.fees, newFee(k)], services: [...services] });
              }}
              className={`${inputCls} sm:max-w-xs`}
              aria-label="Thêm khoản phí"
            >
              <option value="">+ Thêm khoản phí…</option>
              {addable.map((k) => <option key={k} value={k}>{FEE_LABEL[k]}</option>)}
            </select>
          )}

          <Field label="Thiếu giờ cam kết">
            <select
              value={terms.shortfall.mode}
              disabled={!canEdit}
              onChange={(e) => {
                const m = e.target.value;
                set({ shortfall: m === "makeup" ? { mode: "makeup", months: 1 } : m === "credit" ? { mode: "credit", perHour: 0 } : m === "prorate" ? { mode: "prorate" } : { mode: "none" } });
              }}
              className={`${inputCls} sm:max-w-xs`}
            >
              <option value="none">Chỉ báo thiếu</option>
              <option value="makeup">Bù giờ tháng sau</option>
              <option value="prorate">Giảm phí cố định theo giờ thiếu</option>
              <option value="credit">Trừ tiền mỗi giờ thiếu</option>
            </select>
          </Field>
          {terms.shortfall.mode === "makeup" && (
            <Field label="Bù trong (tháng)" className="sm:max-w-xs"><NumInput label="Số tháng được bù" value={terms.shortfall.months} min={1} max={12} disabled={!canEdit} onChange={(v) => set({ shortfall: { mode: "makeup", months: Math.max(1, Math.round(v)) } })} /></Field>
          )}
          {terms.shortfall.mode === "credit" && (
            <Field label="Trừ mỗi giờ thiếu" className="sm:max-w-xs"><NumInput label="Số tiền trừ mỗi giờ thiếu" value={terms.shortfall.perHour} step={10000} disabled={!canEdit} onChange={(v) => set({ shortfall: { mode: "credit", perHour: v } })} /></Field>
          )}
          {terms.shortfall.mode === "prorate" && !terms.fees.some((f) => f.kind === "fixed_monthly") && <p className="text-2xs text-amber-300">Cần có “Phí cố định hằng tháng”.</p>}

          <div className="flex flex-wrap gap-1.5">
            <Pill on={!!terms.gmvPenalty} disabled={!canEdit} onClick={() => set({ gmvPenalty: terms.gmvPenalty ? null : { belowPctOfCommit: 80, discountPct: 10 } })}>Giảm phí khi hụt GMV</Pill>
            {!terms.gmvBonus && <Pill on={false} disabled={!canEdit} onClick={() => set({ gmvBonus: { basis: "gmv", cap: 0, tiers: [{ fromPctOfCommit: 100, fromAmount: 0, pct: 3 }] } })}>Thưởng nhiều bậc</Pill>}
          </div>
          {terms.gmvBonus && <BonusEditor bonus={terms.gmvBonus} canEdit={canEdit} onChange={(b) => set({ gmvBonus: b })} />}
          {terms.gmvPenalty && (
            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              <Field label="GMV dưới (% cam kết)"><NumInput label="Ngưỡng % GMV cam kết" value={terms.gmvPenalty.belowPctOfCommit} max={100} disabled={!canEdit} suffix="%" onChange={(v) => set({ gmvPenalty: { ...terms.gmvPenalty!, belowPctOfCommit: v } })} /></Field>
              <Field label="Giảm phí"><NumInput label="Phần trăm giảm phí" value={terms.gmvPenalty.discountPct} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={(v) => set({ gmvPenalty: { ...terms.gmvPenalty!, discountPct: v } })} /></Field>
            </div>
          )}
        </div>
      </details>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
function FeeRow({ fee, canEdit, onPatch, onRemove }: { fee: FeeComponent; canEdit: boolean; onPatch: (p: Partial<FeeComponent>) => void; onRemove: () => void }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h6 className="text-xs font-black text-[var(--text)]">{fee.kind === "fixed_monthly" && fee.label ? fee.label : FEE_LABEL[fee.kind]}</h6>
        {canEdit && (
          <button type="button" onClick={onRemove} className="p-1 rounded-lg text-[var(--text-faint)] hover:text-rose-400" title="Bỏ khoản này" aria-label={`Bỏ ${FEE_LABEL[fee.kind]}`}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {fee.kind === "per_hour" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Đơn giá / giờ"><NumInput label="Đơn giá mỗi giờ live" value={fee.rate} step={10000} disabled={!canEdit} onChange={(v) => onPatch({ rate: v })} /></Field>
            <Field label="Phụ thu trợ live / giờ"><NumInput label="Phụ thu mỗi giờ khi có trợ live" value={fee.coHostExtra} step={10000} disabled={!canEdit} onChange={(v) => onPatch({ coHostExtra: v })} /></Field>
          </div>
          <RateRules rules={fee.rules} base={fee.rate} canEdit={canEdit} onChange={(rules) => onPatch({ rules })} />
        </>
      )}

      {fee.kind === "pct_nmv" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tỷ lệ"><NumInput label="Tỷ lệ thu" value={fee.pct} max={100} step={0.1} disabled={!canEdit} suffix="%" onChange={(v) => onPatch({ pct: v })} /></Field>
          <Field label="Tính trên">
            <select value={fee.basis} disabled={!canEdit} onChange={(e) => onPatch({ basis: e.target.value as "nmv" | "gmv" })} className={inputCls}>
              <option value="nmv">NMV (sau hoàn huỷ)</option>
              <option value="gmv">GMV</option>
            </select>
          </Field>
        </div>
      )}

      {fee.kind === "fixed_monthly" && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Tên (tuỳ chọn)" className="col-span-2 sm:col-span-1"><input value={fee.label ?? ""} disabled={!canEdit} onChange={(e) => onPatch({ label: e.target.value || undefined })} placeholder="Retainer" className={inputCls} /></Field>
          <Field label="Số tiền / tháng"><NumInput label="Phí cố định mỗi tháng" value={fee.amount} step={100000} disabled={!canEdit} onChange={(v) => onPatch({ amount: v })} /></Field>
          <Field label="Giờ đã gồm"><NumInput label="Số giờ live đã gồm" value={fee.includedHours} disabled={!canEdit} onChange={(v) => onPatch({ includedHours: v })} /></Field>
          <Field label="Giá giờ vượt"><NumInput label="Giá mỗi giờ vượt gói" value={fee.overageRate} step={10000} disabled={!canEdit || fee.includedHours <= 0} onChange={(v) => onPatch({ overageRate: v })} /></Field>
        </div>
      )}

      {fee.kind === "ads_mgmt" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="% chi tiêu Ads"><NumInput label="Phần trăm chi tiêu Ads" value={fee.pct} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={(v) => onPatch({ pct: v })} /></Field>
          <Field label="Tối thiểu / tháng"><NumInput label="Phí quản lý Ads tối thiểu" value={fee.minFee} step={100000} disabled={!canEdit} onChange={(v) => onPatch({ minFee: v })} /></Field>
        </div>
      )}

      {fee.kind === "affiliate_booking" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phí / creator"><NumInput label="Phí mỗi creator đã book" value={fee.perCreator} step={50000} disabled={!canEdit} onChange={(v) => onPatch({ perCreator: v })} /></Field>
          <Field label="% GMV affiliate"><NumInput label="Phần trăm GMV affiliate" value={fee.pctOfAffiliateGmv} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={(v) => onPatch({ pctOfAffiliateGmv: v })} /></Field>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
type DayMode = "all" | "weekday" | "weekend" | "dates";
const DAY_LABEL: Record<DayMode, string> = { all: "Mọi ngày", weekday: "T2–T6", weekend: "T7, CN", dates: "Ngày cụ thể" };

/** Giá khác theo khung giờ / ngày — gập sẵn, mỗi luật một hàng. Luật khớp đầu tiên (từ trên xuống) thắng. */
function RateRules({ rules, base, canEdit, onChange }: { rules: RateRule[]; base: number; canEdit: boolean; onChange: (r: RateRule[]) => void }) {
  const patch = (id: string, p: Partial<RateRule>) => onChange(rules.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <details className="text-xs" open={rules.length > 0}>
      <summary className="cursor-pointer text-2xs font-bold text-[var(--text-muted)]">Giá khác theo giờ vàng / cuối tuần / ngày sale ({rules.length})</summary>
      <div className="mt-2 space-y-2">
        {rules.map((r) => <RuleRow key={r.id} rule={r} base={base} canEdit={canEdit} onPatch={(p) => patch(r.id, p)} onRemove={() => onChange(rules.filter((x) => x.id !== r.id))} />)}
        {canEdit && (
          <button type="button" onClick={() => onChange([...rules, newRateRule()])} className={`${btnGhostCls} flex items-center gap-1`}>
            <Plus className="w-3 h-3" /> Thêm luật giá
          </button>
        )}
        {rules.length > 1 && <p className="text-2xs text-[var(--text-faint)]">Luật ở trên được xét trước.</p>}
      </div>
    </details>
  );
}

function RuleRow({ rule: r, base, canEdit, onPatch, onRemove }: { rule: RateRule; base: number; canEdit: boolean; onPatch: (p: Partial<RateRule>) => void; onRemove: () => void }) {
  const [dayMode, setDayMode] = useState<DayMode>(r.dates.length > 0 ? "dates" : r.weekdays);
  const [datesText, setDatesText] = useState(r.dates.join(", "));
  const price = r.mode === "rate" ? r.value : r.mode === "multiplier" ? base * r.value : base + r.value;
  return (
    <div className={`rounded-lg border p-2.5 space-y-2 ${ruleIsUnconditional(r) ? "border-rose-700" : "border-[var(--border)]"}`}>
      {ruleIsUnconditional(r) && <p className="text-2xs text-rose-300">Luật này áp cho MỌI giờ — chọn ngày / khung giờ, hoặc xoá.</p>}
      <div className="grid grid-cols-2 sm:grid-cols-[1.2fr_1fr_0.8fr_0.8fr] gap-2">
        <Field label="Tên luật" className="col-span-2 sm:col-span-1"><input value={r.label} disabled={!canEdit} placeholder="Giờ vàng" aria-label="Tên luật giá" onChange={(e) => onPatch({ label: e.target.value })} className={inputCls} /></Field>
        <Field label="Ngày">
          <select
            value={dayMode}
            disabled={!canEdit}
            onChange={(e) => {
              const m = e.target.value as DayMode;
              setDayMode(m);
              if (m === "dates") onPatch({ weekdays: "all" });
              else onPatch({ weekdays: m, dates: [] });
            }}
            className={inputCls}
          >
            {(Object.keys(DAY_LABEL) as DayMode[]).map((k) => <option key={k} value={k}>{DAY_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Từ giờ"><input type="time" value={r.from} disabled={!canEdit} onChange={(e) => onPatch({ from: e.target.value })} className={inputCls} /></Field>
        <Field label="Đến giờ"><input type="time" value={r.to} disabled={!canEdit} onChange={(e) => onPatch({ to: e.target.value })} className={inputCls} /></Field>
      </div>
      {dayMode === "dates" && (
        <Field label="Các ngày (năm-tháng-ngày, cách nhau dấu phẩy)">
          <input
            value={datesText}
            disabled={!canEdit}
            placeholder="2026-11-11, 2026-12-12"
            onChange={(e) => {
              setDatesText(e.target.value);
              onPatch({ dates: e.target.value.split(/[,\s]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) });
            }}
            className={inputCls}
          />
        </Field>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Cách tính" className="w-44">
          <select value={r.mode} disabled={!canEdit} onChange={(e) => onPatch({ mode: e.target.value as RateRule["mode"], value: e.target.value === "multiplier" ? 1 : 0 })} className={inputCls}>
            <option value="multiplier">Nhân đơn giá</option>
            <option value="add">Cộng thêm</option>
            <option value="rate">Đơn giá riêng</option>
          </select>
        </Field>
        <Field label={r.mode === "multiplier" ? "Hệ số" : "Số tiền / giờ"} className="w-36">
          <NumInput label={r.mode === "multiplier" ? "Hệ số nhân" : "Số tiền mỗi giờ"} value={r.value} step={r.mode === "multiplier" ? 0.05 : 10000} disabled={!canEdit} onChange={(v) => onPatch({ value: v })} />
        </Field>
        {base > 0 && <span className="pb-2 text-2xs text-[var(--text-muted)]">= {fmtVndFull(price)}/giờ</span>}
        {canEdit && (
          <button type="button" onClick={onRemove} className="ml-auto mb-1 p-1 text-[var(--text-faint)] hover:text-rose-400" aria-label="Xoá luật giá"><Trash2 className="w-3.5 h-3.5" /></button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
function BonusEditor({ bonus, canEdit, onChange }: { bonus: NonNullable<CommercialTerms["gmvBonus"]>; canEdit: boolean; onChange: (b: NonNullable<CommercialTerms["gmvBonus"]>) => void }) {
  const setTier = (i: number, p: Partial<(typeof bonus.tiers)[number]>) => onChange({ ...bonus, tiers: bonus.tiers.map((t, k) => (k === i ? { ...t, ...p } : t)) });
  return (
    <div className="rounded-lg border border-[var(--border)] p-3 space-y-2.5">
      <p className="text-2xs font-bold text-[var(--text-muted)]">Thưởng vượt GMV — luỹ tiến theo bậc</p>
      {bonus.tiers.map((t, i) => {
        const byAmount = t.fromAmount > 0;
        return (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
            <Field label="Ngưỡng theo">
              <select value={byAmount ? "amount" : "pct"} disabled={!canEdit} onChange={(e) => setTier(i, e.target.value === "amount" ? { fromAmount: 1, fromPctOfCommit: 0 } : { fromAmount: 0, fromPctOfCommit: 100 })} className={inputCls}>
                <option value="pct">% GMV cam kết</option>
                <option value="amount">Số tiền</option>
              </select>
            </Field>
            <Field label={byAmount ? "Từ GMV" : "Từ (% cam kết)"}>
              {byAmount ? (
                <NumInput label="Ngưỡng GMV" value={t.fromAmount} step={1000000} disabled={!canEdit} onChange={(v) => setTier(i, { fromAmount: v })} />
              ) : (
                <NumInput label="Ngưỡng % cam kết" value={t.fromPctOfCommit} step={5} disabled={!canEdit} suffix="%" onChange={(v) => setTier(i, { fromPctOfCommit: v })} />
              )}
            </Field>
            <Field label="Thưởng"><NumInput label="Phần trăm thưởng" value={t.pct} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={(v) => setTier(i, { pct: v })} /></Field>
            {canEdit && bonus.tiers.length > 1 && (
              <button type="button" onClick={() => onChange({ ...bonus, tiers: bonus.tiers.filter((_, k) => k !== i) })} className="p-1.5 mb-1 text-[var(--text-faint)] hover:text-rose-400" aria-label={`Bỏ bậc ${i + 1}`}><Trash2 className="w-3.5 h-3.5" /></button>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-end gap-3">
        {canEdit && (
          <button type="button" onClick={() => onChange({ ...bonus, tiers: [...bonus.tiers, { fromPctOfCommit: Math.max(...bonus.tiers.map((t) => t.fromPctOfCommit), 100) + 20, fromAmount: 0, pct: 5 }] })} className={`${btnGhostCls} flex items-center gap-1`}>
            <Plus className="w-3 h-3" /> Thêm bậc
          </button>
        )}
        <Field label="Trần / tháng (0 = không giới hạn)" className="w-48"><NumInput label="Trần thưởng mỗi tháng" value={bonus.cap} step={100000} disabled={!canEdit} onChange={(v) => onChange({ ...bonus, cap: v })} /></Field>
      </div>
    </div>
  );
}
