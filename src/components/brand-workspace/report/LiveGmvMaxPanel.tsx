import React from "react";
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import { Radio } from "lucide-react";
import type { LiveCoverage, LiveGmvMaxMonth, AdsPartStats } from "../../../lib/report/liveGmvMax";
import { fmtDateVn, fmtFixed, fmtVndFull, fmtVndShort } from "../../../lib/format";
import { t } from "../../../lib/displayLang";
import { PAL, alpha, chartTooltipStyle, type Pal } from "./theme";
import { chartNum, fmtInt } from "./format";
import { ChartLegend, Panel, ReportTable } from "./ui";

// Trang Quảng cáo — LIVE GMV Max riêng (30/11/2026). Chỉ hiện khi tháng tải Ads TikTok bằng 2 file Live + Product campaign
// data theo ngày (lib/report/liveGmvMax.ts). 3 khối: LIVE so với Product · chi LIVE theo ngày (tô ngày chi đậm mà ROI thấp) ·
// doanh thu gộp LIVE GMV Max so với Seller LIVE GMV cùng ngày.

const roiX = (v: number | null | undefined) => (v != null ? `${fmtFixed(v, 1)}x` : "—");
const dm = (d: string) => fmtDateVn(d, false);

interface Props {
  cur: LiveGmvMaxMonth;
  /** Cùng số ngày của tháng trước (null = tháng trước không tách LIVE/Product). */
  prev: LiveGmvMaxMonth | null;
  prevLabel: string;
  coverage: LiveCoverage | null;
  month: string;
  P: Pal;
}

export const LiveGmvMaxPanel: React.FC<Props> = ({ cur, prev, prevLabel, coverage, month, P }) => {
  const rowStyle = (idx: number) => ({ borderBottom: `1px solid ${PAL.line}`, background: idx % 2 ? `${alpha(PAL.panel2, 33)}` : "transparent" });
  const parts: [string, AdsPartStats, AdsPartStats | undefined][] = [
    ["LIVE GMV Max", cur.live, prev?.live],
    ["Product GMV Max", cur.product, prev?.product]
  ];
  const hl = cur.heavyLow;
  const chartData = cur.days.map((d) => ({ day: Number(d.date.slice(8)), cost: d.cost, roi: d.roi, heavyLow: d.heavyLow }));
  const covData = coverage?.days.map((d) => ({ day: Number(d.date.slice(8)), live: d.live, ads: d.ads })) ?? [];
  const tip = { contentStyle: chartTooltipStyle, labelFormatter: (d: unknown) => `${t("Ngày", "Day")} ${d}/${month.slice(5)}` };

  return (
    <Panel
      title={t("Riêng LIVE GMV Max", "LIVE GMV Max on its own")}
      icon={<Radio className="w-4 h-4" />}
      sub={t(`Tách từ 2 file Live + Product campaign data · so với ${prevLabel}`, `Split from the Live + Product campaign data files · vs ${prevLabel}`)}
    >
      {/* (1) LIVE so với Product */}
      <ReportTable head={["", t("Chi phí", "Cost"), t("% chi Ads", "% of Ads cost"), t("Doanh thu gộp", "Gross revenue"), "ROI", `ROI ${prevLabel}`, t("Chi phí / đơn SKU", "Cost / SKU order"), t("Lượt xem phiên LIVE", "LIVE views")]}>
        {parts.map(([label, s, p], idx) => (
          <tr key={label} style={rowStyle(idx)}>
            <td className="py-2 px-3 font-semibold" style={{ color: PAL.gold }}>{label}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.cream }}>{fmtVndShort(s.cost)}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.muted }}>{s.costShare != null ? `${fmtFixed(s.costShare, 0)}%` : "—"}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.muted }}>{fmtVndShort(s.revenue)}</td>
            <td className="py-2 px-3 text-right font-mono font-bold" style={{ color: PAL.cream }}>{roiX(s.roi)}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.muted }}>{p && p.cost > 0 ? roiX(p.roi) : "—"}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.muted }}>{s.costPerOrder != null ? fmtVndFull(s.costPerOrder) : "—"}</td>
            <td className="py-2 px-3 text-right font-mono" style={{ color: PAL.muted }}>{s.views != null ? fmtInt(s.views) : "—"}</td>
          </tr>
        ))}
      </ReportTable>

      {/* (2) Chi LIVE theo ngày — ngày chi đậm mà ROI thấp tô đỏ */}
      {chartData.length > 0 && (
        <>
          <div style={{ height: 220 }} className="mt-5">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ left: 4, right: 4 }}>
                <CartesianGrid stroke={P.line} strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="day" stroke={P.muted} fontSize={11} />
                <YAxis yAxisId="cost" stroke={P.muted} fontSize={11} tickFormatter={(v) => fmtVndShort(v)} width={52} />
                <YAxis yAxisId="roi" orientation="right" stroke={P.muted} fontSize={11} tickFormatter={(v) => `${v}x`} width={40} />
                <Tooltip {...tip} formatter={(v, name) => (name === "ROI" ? `${fmtFixed(chartNum(v), 1)}x` : fmtVndFull(chartNum(v)))} />
                <Bar yAxisId="cost" dataKey="cost" name={t("Chi phí LIVE GMV Max", "LIVE GMV Max cost")} radius={[3, 3, 0, 0]}>
                  {chartData.map((d) => <Cell key={d.day} fill={d.heavyLow ? P.red : P.blue} />)}
                </Bar>
                <Line yAxisId="roi" dataKey="roi" name="ROI" stroke={P.gold} dot={false} strokeWidth={2} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <ChartLegend
            items={[
              [t("Chi phí LIVE GMV Max theo ngày", "Daily LIVE GMV Max cost"), PAL.blue],
              [t("Ngày chi cao, ROI thấp", "Heavy spend, low ROI"), PAL.red],
              [t("ROI theo ngày (trục phải)", "Daily ROI (right axis)"), PAL.gold]
            ]}
          />
          <p className="mt-2 text-xs" style={{ color: PAL.cream }}>
            {hl
              ? t(
                  `${hl.dates.length} ngày chi cao nhưng ROI thấp (${hl.dates.map(dm).join(", ")}): ${fmtVndShort(hl.cost)} = ${fmtFixed(hl.costShare, 0)}% chi LIVE, ROI ${roiX(hl.roi)} — các ngày còn lại ${roiX(hl.restRoi)}.`,
                  `${hl.dates.length} heavy-spend days with low ROI (${hl.dates.map(dm).join(", ")}): ${fmtVndShort(hl.cost)} = ${fmtFixed(hl.costShare, 0)}% of LIVE cost, ROI ${roiX(hl.roi)} — other days ${roiX(hl.restRoi)}.`
                )
              : t("Không ngày nào vừa chi cao vừa có ROI thấp hơn ROI LIVE cả tháng quá 10%.", "No day combined heavy spend with ROI more than 10% below the month's LIVE ROI.")}
          </p>
        </>
      )}

      {/* (3) Doanh thu gộp LIVE GMV Max so với Seller LIVE GMV cùng ngày */}
      {coverage && (
        <div className="mt-5">
          <div className="text-xs font-bold mb-1" style={{ color: PAL.gold }}>
            {t("Doanh thu gộp LIVE GMV Max so với toàn bộ LIVE GMV của shop cùng ngày", "LIVE GMV Max gross revenue vs all LIVE GMV of the shop on the same days")}
          </div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={covData} margin={{ left: 4, right: 4 }}>
                <CartesianGrid stroke={P.line} strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="day" stroke={P.muted} fontSize={11} />
                <YAxis stroke={P.muted} fontSize={11} tickFormatter={(v) => fmtVndShort(v)} width={52} />
                <Tooltip {...tip} formatter={(v) => fmtVndFull(chartNum(v))} />
                <Bar dataKey="live" name={t("Tổng LIVE GMV", "Total LIVE GMV")} fill={P.muted} fillOpacity={0.45} radius={[3, 3, 0, 0]} />
                <Line dataKey="ads" name={t("Doanh thu gộp LIVE GMV Max", "LIVE GMV Max gross revenue")} stroke={P.gold} dot={false} strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <ChartLegend items={[[t("Tổng LIVE GMV: tài khoản shop + creator affiliate (Shop Analytics)", "Total LIVE GMV: shop account + affiliate creators (Shop Analytics)"), PAL.muted], [t("Doanh thu gộp LIVE GMV Max", "LIVE GMV Max gross revenue"), PAL.gold]]} />
          <p className="mt-2 text-xs" style={{ color: PAL.cream }}>
            {coverage.verdict === "most"
              ? t(
                  `${coverage.days.length} ngày có cả hai số: doanh thu gộp LIVE GMV Max ${fmtVndShort(coverage.ads)} = ${fmtFixed(coverage.pct, 0)}% toàn bộ LIVE GMV của shop (tài khoản shop ${fmtVndShort(coverage.sellerLive)} + creator affiliate ${fmtVndShort(coverage.affiliateLive)}) — TikTok ghi gần như mọi doanh thu live vào Ads, cả phiên của creator affiliate. ROI LIVE GMV Max là GMV live ÷ chi phí, không đo được phần doanh thu tăng thêm nhờ Ads.`,
                  `${coverage.days.length} days with both figures: LIVE GMV Max gross revenue ${fmtVndShort(coverage.ads)} = ${fmtFixed(coverage.pct, 0)}% of all shop LIVE GMV (shop account ${fmtVndShort(coverage.sellerLive)} + affiliate creators ${fmtVndShort(coverage.affiliateLive)}) — TikTok credits almost all LIVE revenue to Ads, affiliate sessions included. LIVE GMV Max ROI is LIVE GMV ÷ cost; it cannot show how much Ads added.`
                )
              : t(
                  `${coverage.days.length} ngày có cả hai số: doanh thu gộp LIVE GMV Max ${fmtVndShort(coverage.ads)} = ${fmtFixed(coverage.pct, 0)}% toàn bộ LIVE GMV của shop (${fmtVndShort(coverage.live)}); ${coverage.nearAllDays} ngày Ads ghi ≥ 90% doanh thu live.`,
                  `${coverage.days.length} days with both figures: LIVE GMV Max gross revenue ${fmtVndShort(coverage.ads)} = ${fmtFixed(coverage.pct, 0)}% of all shop LIVE GMV (${fmtVndShort(coverage.live)}); on ${coverage.nearAllDays} days Ads recorded ≥ 90% of LIVE revenue.`
                )}
            {coverage.shopPct != null && t(` Cả LIVE + Product GMV Max ghi nhận ${fmtVndShort(coverage.adsAll)} = ${fmtFixed(coverage.shopPct, 0)}% Total GMV cùng các ngày.`, ` LIVE + Product GMV Max together recorded ${fmtVndShort(coverage.adsAll)} = ${fmtFixed(coverage.shopPct, 0)}% of shop GMV on the same days.`)}
            {coverage.yfb > 0 && t(` Phiên YFB cùng các ngày: ${fmtVndShort(coverage.yfb)}.`, ` YFB sessions on the same days: ${fmtVndShort(coverage.yfb)}.`)}
          </p>
        </div>
      )}
    </Panel>
  );
};
