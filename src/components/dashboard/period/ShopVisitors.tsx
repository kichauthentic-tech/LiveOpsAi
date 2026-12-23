import React, { useMemo } from "react";
import { compareWindow } from "../../../lib/report/monthlyReportInsights";
import { profileOf } from "../../../lib/platforms/profiles";
import type { ReportPlatform } from "../../../lib/reportPlatform";
import { visitTotals, type VisitTotals } from "../../../lib/dashboard/shopVisitors";
import { Card, money } from "../shared";
import { BlockHead, Chg, rangeLabel } from "./ui";
import type { BrandFiles } from "./useBrandFiles";

const num = (x: number) => Math.round(x).toLocaleString("vi-VN");
const pct1 = (x: number, d = 1) => `${(x * 100).toLocaleString("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d })}%`;

/** Khách và đơn của cả shop trong tháng, so cùng số ngày tháng trước. Không có file cả shop thì không hiện. */
export const ShopVisitors: React.FC<{ files: BrandFiles; platform: ReportPlatform; month: string }> = ({ files, platform, month }) => {
  const byAmount = profileOf(platform).hasShopAnalytics;
  const v = useMemo(() => {
    const last = files.visits.filter((d) => d.date.slice(0, 7) <= month).map((d) => d.date).sort().pop() ?? null;
    if (!last) return null;
    // Tháng đang xem chưa có file ⇒ tháng gần nhất có file, khoảng ngày ghi ở tiêu đề.
    const win = compareWindow(last.slice(0, 7), last);
    const lostOf = byAmount ? "gmv" : "orders";
    const cur = visitTotals(files.visits, win.curStart, win.curEnd, lostOf);
    return cur && { cur, prev: visitTotals(files.visits, win.prevStart, win.prevEnd, lostOf), range: rangeLabel(win.curStart, win.curEnd), base: rangeLabel(win.prevStart, win.prevEnd) };
  }, [files.visits, month, byAmount]);
  if (!v) return null;
  const { cur, prev } = v;
  type Tile = { label: string; key: keyof VisitTotals; fmt: (x: number) => string; inv?: boolean; points?: boolean; neutral?: boolean };
  const tiles: Tile[] = [
    { label: "Lượt khách vào shop", key: "visits", fmt: num },
    { label: "Đơn / lượt khách", key: "orderRate", fmt: (x) => pct1(x, 2) },
    { label: "Đơn cả shop", key: "orders", fmt: num },
    { label: "Giá trị mỗi đơn", key: "orderValue", fmt: money },
    byAmount ? { label: "Refund rate", key: "lostRate", fmt: pct1, inv: true, points: true } : { label: "Đơn huỷ / đơn", key: "lostRate", fmt: pct1, inv: true, points: true },
    byAmount ? { label: "Product card / Total GMV", key: "cardShare", fmt: pct1, points: true, neutral: true } : { label: "Người mua mới", key: "newBuyerShare", fmt: pct1, points: true, neutral: true }
  ];
  return (
    <Card>
      <BlockHead nav="Khách và đơn" title="Khách và đơn cả shop" sub={prev ? `${v.range} so với ${v.base}` : v.range} />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        {tiles.filter((t) => cur[t.key] != null).map((t) => (
          <div key={t.key} className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3 min-w-0">
            <p className="text-xs text-[var(--text-muted)]">{t.label}</p>
            <p className="text-lg font-black tabular-nums text-[var(--text)] leading-tight mt-0.5">{t.fmt(cur[t.key]!)}</p>
            <p className="text-xs mt-0.5">{prev && <Chg cur={cur[t.key]} prev={prev[t.key]} inv={t.inv} points={t.points} weak={t.neutral} none="" />}</p>
          </div>
        ))}
      </div>
    </Card>
  );
};
