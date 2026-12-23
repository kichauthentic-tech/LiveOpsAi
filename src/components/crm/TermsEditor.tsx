import React from "react";
import { feeOf, newFee, type CommercialTerms, type ServiceKey } from "../../lib/commercial/terms";
import { NumInput, Pill } from "./fields";

// Form giá của một account (05/12 tối, user: "CRM chỉ để ước tính lãi từng ca live, cấu hình nhẹ nhàng thôi"): thu theo giờ HOẶC
// % NMV, + % hoàn (account % NMV) + dịch vụ (Report Tháng chọn trang theo đây). Bỏ khỏi form: phí Ads, thưởng, cam kết, luật giá,
// phụ thu, phí cố định… — đó là việc kế toán. Bản đã có những khoản đó thì giữ nguyên trong dữ liệu (Kế Toán vẫn đọc), form không
// đụng tới. Chỉ sửa bản nháp trong bộ nhớ; lưu do TermsPanel lo.

interface Props {
  terms: CommercialTerms;
  onChange: (t: CommercialTerms) => void;
  canEdit: boolean;
  returnRate: number;
  onReturnRate: (v: number) => void;
}

type LiveFee = "per_hour" | "pct_nmv";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <span className="w-20 shrink-0 text-xs font-bold text-[var(--text-muted)]">{label}</span>
      {children}
    </div>
  );
}

export const TermsEditor: React.FC<Props> = ({ terms, onChange, canEdit, returnRate, onReturnRate }) => {
  const set = (patch: Partial<CommercialTerms>) => onChange({ ...terms, ...patch });
  const hour = feeOf(terms, "per_hour");
  const pct = feeOf(terms, "pct_nmv");
  const liveFee: LiveFee = hour ? "per_hour" : "pct_nmv";

  const setLiveFee = (k: LiveFee) => {
    if (k === liveFee && (hour || pct)) return;
    const rest = terms.fees.filter((f) => f.kind !== "per_hour" && f.kind !== "pct_nmv");
    set({ fees: [newFee(k), ...rest] });
  };
  const patchHour = (rate: number) => hour && set({ fees: terms.fees.map((f) => (f.id === hour.id ? { ...hour, rate } : f)) });
  const patchPct = (v: number) => pct && set({ fees: terms.fees.map((f) => (f.id === pct.id ? { ...pct, pct: v } : f)) });
  const toggle = (k: ServiceKey) => set({ services: terms.services.includes(k) ? terms.services.filter((s) => s !== k) : [...terms.services, k] });

  return (
    <div className="space-y-3">
      <Row label="Thu phí">
        <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1" role="radiogroup" aria-label="Cách thu phí">
          {([["per_hour", "Theo giờ"], ["pct_nmv", "% NMV"]] as [LiveFee, string][]).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={liveFee === k && !!(hour || pct)} disabled={!canEdit} onClick={() => setLiveFee(k)} className={`min-h-6 px-3 py-1.5 rounded-lg text-xs font-bold ${liveFee === k && (hour || pct) ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {label}
            </button>
          ))}
        </div>
        {hour && <div className="w-40"><NumInput label="Đơn giá mỗi giờ live" value={hour.rate} step={10000} disabled={!canEdit} suffix="/giờ" onChange={patchHour} /></div>}
        {!hour && pct && <div className="w-24"><NumInput label="Tỷ lệ thu trên NMV" value={pct.pct} max={100} step={0.1} disabled={!canEdit} suffix="%" onChange={patchPct} /></div>}
      </Row>
      {!hour && pct && (
        <Row label="% hoàn">
          <div className="w-24"><NumInput label="Phần trăm hoàn huỷ của account" value={returnRate} max={100} step={0.5} disabled={!canEdit} suffix="%" onChange={onReturnRate} /></div>
          <span className="text-2xs text-[var(--text-muted)]">GMV → NMV, một số cho mọi ca</span>
        </Row>
      )}
      <Row label="Dịch vụ">
        <div className="flex flex-wrap gap-1.5">
          <Pill on={terms.services.includes("ads")} disabled={!canEdit} onClick={() => toggle("ads")}>Ads</Pill>
          <Pill on={terms.services.includes("affiliate")} disabled={!canEdit} onClick={() => toggle("affiliate")}>Affiliate</Pill>
          <Pill on={terms.services.includes("shop_ops")} disabled={!canEdit} onClick={() => toggle("shop_ops")} title="Report gọn thêm trang Kênh bán và Khách, khuyến mãi">Vận hành shop</Pill>
          <Pill on={terms.inhouseLive} disabled={!canEdit} onClick={() => set({ inhouseLive: !terms.inhouseLive })} title="Report rút gọn trang Toàn shop">Brand cũng tự live</Pill>
        </div>
      </Row>
    </div>
  );
};
