import React from "react";
import { otHourOf, type AccountProfit, type OpsProfit } from "../lib/opsProfit";
import { fmtVndShort } from "../lib/format";
import { PlatformChip } from "./common/PlatformChip";
import { StatTile } from "./common/StatTile";
import { InfoDot } from "./common/InfoDot";

// LÃI CA LIVE theo account (05/12, user: "CEO chỉ cần biết tiền mang về bao nhiêu"). Số NỘI BỘ, ước chừng: doanh thu agency từng
// ca − công host + trợ. Mỗi account một thanh: phần đậm = lãi các ca đã live, phần nhạt = lãi dự kiến của các ca còn trong lịch
// tháng. Dưới thanh MỘT dòng: hoà vốn (account % NMV) và một giờ OT lời/lỗ ra sao. Không gồm thưởng, phí Ads, studio — Kế Toán.

const C_DONE = "#10b981";
const C_LOSS = "#ef4444";

function modelLabel(a: AccountProfit): string {
  if (a.model === "hourly") return `${fmtVndShort(a.ratePerHour)}/giờ`;
  return `${a.pct}% NMV · hoàn ${a.returnRate}%`;
}

function otLine(a: AccountProfit): string {
  const ot = otHourOf(a);
  if (a.model === "hourly") return `1 giờ OT: công ${fmtVndShort(ot.cost)}, brand trả ${fmtVndShort(ot.revenue)} nếu tính giờ OT`;
  if (!ot.needGmv) return "";
  return `Hoà vốn ${fmtVndShort(ot.needGmv)} GMV/giờ (đang ${fmtVndShort(a.gmvPerHour)}) · 1 giờ OT tốn ${fmtVndShort(ot.cost)}`;
}

export const OpsProfitPanel: React.FC<{ data: OpsProfit; monthLabel: string; hasUpcoming: boolean }> = ({ data, monthLabel, hasUpcoming }) => {
  const max = Math.max(1, ...data.accounts.map((a) => Math.max(a.forecastProfit, a.profit, 0)));
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <section className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-sm space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold text-[var(--text)] text-base">Lãi ca live · {monthLabel}</h3>
        <InfoDot label="Tính thế nào">
          Doanh thu agency từng ca (theo giờ: giá × giờ lịch; % NMV: GMV × % × (1 − % hoàn ở CRM)) trừ công host + trợ. Dự kiến = ca còn trong
          lịch, GMV/giờ 30 ngày gần nhất. Số nội bộ để ước lượng — không gồm thưởng, phí Ads, studio.
        </InfoDot>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile frame="box" label="Doanh thu agency" value={fmtVndShort(data.revenue)} hint={`${data.sessions} ca đã live${data.missing ? ` · ${data.missing} ca thiếu rate` : ""}`} />
        <StatTile frame="box" label="Công host + trợ" value={fmtVndShort(data.cost)} />
        <StatTile frame="box" label="Lãi" value={fmtVndShort(data.profit)} tone={data.profit >= 0 ? "text-emerald-400" : "text-red-400"} />
        <StatTile frame="box" label="Dự kiến cả tháng" value={hasUpcoming ? fmtVndShort(data.forecastProfit) : fmtVndShort(data.profit)} hint={hasUpcoming ? "gồm ca còn trong lịch" : "tháng đã xong"} />
      </div>

      <div className="space-y-3">
        {data.accounts.map((a) => {
          const extra = Math.max(0, a.forecastProfit - Math.max(0, a.profit));
          const line = otLine(a);
          return (
            <div key={a.key} className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <b className="text-[var(--text)]">{a.brandName}</b>
                <PlatformChip platform={a.platform} />
                <span className="text-2xs text-[var(--text-muted)]">{modelLabel(a)}</span>
                <span className="ml-auto tabular-nums">
                  <b className={a.profit >= 0 ? "text-emerald-400" : "text-red-400"}>{fmtVndShort(a.profit)}</b>
                  {hasUpcoming && a.upcoming.sessions > 0 && <span className="text-[var(--text-muted)]"> → {fmtVndShort(a.forecastProfit)}</span>}
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-[var(--surface-base)] overflow-hidden" title={`${a.sessions} ca đã live · ${a.upcoming.sessions} ca còn lại`}>
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(a.profit), background: a.profit >= 0 ? C_DONE : C_LOSS }} />
                {hasUpcoming && extra > 0 && <div className="absolute inset-y-0 rounded-r-full opacity-35" style={{ left: pct(a.profit), width: pct(extra), background: C_DONE }} />}
              </div>
              <p className="text-2xs text-[var(--text-muted)]">
                {line}
                {a.lossSessions > 0 && <span className="text-amber-300"> · {a.lossSessions}/{a.sessions} ca lỗ</span>}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
};
