import React from "react";
import type { Brand, BrandChannel, BrandPlatformRate } from "../../types";
import { currentHourlyRates, currentStandard, liveIssues, type TermsPeriod } from "../../lib/commercial/terms";
import { platformsOfBrand } from "../../lib/channels";
import { fmtDateVn } from "../../lib/format";
import { chartColor } from "../dashboard/shared";
import type { ReportPlatform } from "../../lib/reportPlatform";
import { isNmvTerms, liveFeeLabel } from "./TermsPanel";

// BẢNG GIÁ CÁC ACCOUNT (05/12) — mỗi account (brand × sàn) một dòng: thu theo giờ hay % NMV, % hoàn. Đây là đầu vào DUY NHẤT của
// "Lãi ca live" (Finance & P&L) — số nội bộ, ước chừng (user 05/12 tối). Thưởng / phí Ads / cam kết không ở đây. Bấm dòng ⇒ sửa.

interface Props {
  brands: Brand[];
  channels: BrandChannel[];
  periods: TermsPeriod[];
  rates: BrandPlatformRate[];
  today: string;
  selected?: { brandId: string; platform: string } | null;
  onPick: (brandId: string, platform: ReportPlatform) => void;
}

const TH = "px-2 py-1.5 text-left text-2xs font-medium text-[var(--text-muted)] whitespace-nowrap";
const TD = "px-2 py-2 align-top text-xs";

export const ContractsTable: React.FC<Props> = ({ brands, channels, periods, rates, today, selected, onPick }) => {
  const rows = brands
    .filter((b) => b.contractStatus !== "Completed")
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((b) => platformsOfBrand(channels, b.id).map((p) => ({ b, p })));
  if (rows.length === 0) return null;
  return (
    <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold text-[var(--text)] text-base">Giá các account</h3>
        <p className="text-2xs text-[var(--text-faint)]">Để ước tính lãi ca live · bấm dòng để sửa</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className={TH}>Account</th>
              <th className={TH}>Thu phí</th>
              <th className={TH}>% hoàn</th>
              <th className={TH}>Từ ngày</th>
              <th className={TH}>Kiểm tra</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ b, p }) => {
              const cur = currentStandard(periods, b.id, p, today);
              const t = cur?.terms;
              const ret = rates.find((r) => r.brandId === b.id && r.platform === p)?.returnRate ?? 0;
              const issues = t ? liveIssues(t, ret, currentHourlyRates(periods, today, { brandId: b.id, platform: p })) : [];
              const worst = issues.find((i) => i.level === "error") ?? issues[0];
              const errors = issues.filter((i) => i.level === "error").length;
              const on = selected?.brandId === b.id && selected.platform === p;
              return (
                <tr
                  key={`${b.id}|${p}`}
                  tabIndex={0}
                  onClick={() => onPick(b.id, p)}
                  onKeyDown={(e) => e.key === "Enter" && onPick(b.id, p)}
                  aria-selected={on}
                  className={`border-b border-[var(--border)]/60 cursor-pointer transition-colors ${on ? "bg-[var(--accent)]/10" : "hover:bg-[var(--surface-elevated)]"}`}
                >
                  <td className={`${TD} whitespace-nowrap`}>
                    <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: chartColor(b.name) }} />
                    <b className="text-[var(--text)]">{b.name}</b> <span className="text-[var(--text-muted)]">{p}</span>
                  </td>
                  <td className={`${TD} whitespace-nowrap font-bold tabular-nums text-[var(--text)]`}>{t ? liveFeeLabel(t) : "—"}</td>
                  <td className={`${TD} whitespace-nowrap tabular-nums`}>{t && isNmvTerms(t) ? `${ret}%` : <span className="text-[var(--text-faint)]">—</span>}</td>
                  <td className={`${TD} whitespace-nowrap text-[var(--text-muted)]`}>{cur ? fmtDateVn(cur.startDate) : "—"}</td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {!t ? (
                      <span className="rounded-full border px-2 py-0.5 text-2xs font-bold border-amber-500/30 bg-amber-500/15 text-amber-300">chưa có giá</span>
                    ) : worst ? (
                      <span title={issues.map((i) => i.text).join("\n")} className={`rounded-full border px-2 py-0.5 text-2xs font-bold ${worst.level === "error" ? "border-rose-500/30 bg-rose-500/15 text-rose-300" : "border-amber-500/30 bg-amber-500/15 text-amber-300"}`}>
                        {errors > 0 ? (errors > 1 ? `${errors} lỗi` : "lỗi") : issues.length > 1 ? `${issues.length} lưu ý` : "lưu ý"}
                      </span>
                    ) : (
                      <span className="rounded-full border px-2 py-0.5 text-2xs font-bold border-emerald-500/30 bg-emerald-500/15 text-emerald-300">ổn</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
