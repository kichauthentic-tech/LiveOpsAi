import React from "react";
import type { Brand, BrandChannel } from "../../types";
import { currentHourlyRates, currentStandard, feeOf, priceWarnings, validateTerms, type TermsPeriod } from "../../lib/commercial/terms";
import { platformsOfBrand } from "../../lib/channels";
import { fmtDateVn, fmtVndShort } from "../../lib/format";
import { chartColor } from "../dashboard/shared";
import type { ReportPlatform } from "../../lib/reportPlatform";
import { liveFeeLabel } from "./TermsPanel";

// BẢNG HỢP ĐỒNG CẢ AGENCY (05/12) — mỗi account (brand × sàn) một dòng, đọc thẳng bản hợp đồng đang chạy hôm nay. Nhìn một
// lượt thấy ngay số lệch (giá gấp 10 lần account khác, luật giá trống, chọn Ads mà không thu phí). Cam kết giờ / GMV là số
// từng tháng ở Kế Hoạch Tháng — không ở bảng này. Bấm dòng ⇒ mở form của account đó bên dưới. Là nền cho P&L cả agency: doanh thu mọi account đọc cùng nguồn này.

interface Props {
  brands: Brand[];
  channels: BrandChannel[];
  periods: TermsPeriod[];
  today: string;
  selected?: { brandId: string; platform: string } | null;
  onPick: (brandId: string, platform: ReportPlatform) => void;
}

const TH = "px-2 py-1.5 text-left text-2xs font-medium text-[var(--text-muted)] whitespace-nowrap";
const TD = "px-2 py-2 align-top text-xs";

export const ContractsTable: React.FC<Props> = ({ brands, channels, periods, today, selected, onPick }) => {
  const rows = brands
    .filter((b) => b.contractStatus !== "Completed")
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((b) => platformsOfBrand(channels, b.id).map((p) => ({ b, p })));
  if (rows.length === 0) return null;
  return (
    <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-4 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold text-[var(--text)] text-base">Hợp đồng các account</h3>
        <p className="text-2xs text-[var(--text-faint)]">Bản đang chạy hôm nay · bấm dòng để sửa</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className={TH}>Account</th>
              <th className={TH}>Phí live</th>
              <th className={TH}>Phí Ads</th>
              <th className={TH}>Thưởng</th>
              <th className={TH}>Từ ngày</th>
              <th className={TH}>Kiểm</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ b, p }) => {
              const cur = currentStandard(periods, b.id, p, today);
              const t = cur?.terms;
              const issues = t ? [...validateTerms(t), ...priceWarnings(t, currentHourlyRates(periods, today, { brandId: b.id, platform: p })).map((text) => ({ level: "warn" as const, text }))] : [];
              const worst = issues.find((i) => i.level === "error") ?? issues[0];
              const errors = issues.filter((i) => i.level === "error").length;
              const ads = t ? feeOf(t, "ads_mgmt") : undefined;
              const bonus = t?.gmvBonus?.tiers[0];
              const hasRule = !!t && !!feeOf(t, "per_hour")?.rules.length;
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
                  <td className={`${TD} whitespace-nowrap font-bold tabular-nums text-[var(--text)]`}>{t ? liveFeeLabel(t) : "—"}{hasRule && <span className="ml-1 text-2xs font-normal text-[var(--text-muted)]">+ luật giá</span>}</td>
                  <td className={`${TD} whitespace-nowrap`}>{ads ? `${ads.pct}% Ads` : t?.services.includes("ads") ? <span className="text-[var(--text-faint)]">không thu</span> : "—"}</td>
                  <td className={`${TD} whitespace-nowrap`}>{bonus ? (bonus.fromAmount > 0 ? `${bonus.pct}% từ ${fmtVndShort(bonus.fromAmount)}` : `${bonus.pct}% vượt ${bonus.fromPctOfCommit}%`) : "—"}</td>
                  <td className={`${TD} whitespace-nowrap text-[var(--text-muted)]`}>{cur ? fmtDateVn(cur.startDate) : "—"}</td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {!t ? (
                      <span className="rounded-full border px-2 py-0.5 text-2xs font-bold border-amber-500/30 bg-amber-500/15 text-amber-300">chưa có hợp đồng</span>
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
