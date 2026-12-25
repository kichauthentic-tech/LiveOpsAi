import React, { useMemo } from "react";
import { compareWindow } from "../../../lib/report/monthlyReportInsights";
import { signedVnd, whyChain } from "../../../lib/report/story";
import { fmtFixed } from "../../../lib/format";
import { profileOf } from "../../../lib/platforms/profiles";
import type { ReportPlatform } from "../../../lib/reportPlatform";
import { visitTotals, type VisitTotals } from "../../../lib/dashboard/shopVisitors";
import { Card, money } from "../shared";
import { BlockHead, Chg, rangeLabel } from "./ui";
import type { BrandFiles } from "./useBrandFiles";

const num = (x: number) => Math.round(x).toLocaleString("vi-VN");
const pct1 = (x: number) => `${fmtFixed(x * 100, 1)}%`;

/**
 * Doanh thu cả shop đổi bao nhiêu TIỀN do lượt khách, do tỷ lệ mua, do giá trị đơn; cùng số ngày tháng trước.
 * Cùng phép tách với trang "Vì sao" của Report Tháng (lib/report/story.ts). Không có file cả shop thì không hiện.
 */
export const ShopVisitors: React.FC<{ files: BrandFiles; platform: ReportPlatform; month: string }> = ({ files, platform, month }) => {
  const profile = profileOf(platform);
  const byAmount = profile.hasShopAnalytics;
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
  const per100 = (x: number) => fmtFixed(x * 100, 2);
  const factors: { key: "visits" | "orderRate" | "orderValue"; label: string; fmt: (x: number) => string }[] = [
    { key: "visits", label: "Lượt khách vào shop", fmt: num },
    { key: "orderRate", label: "Đơn trên 100 lượt khách", fmt: per100 },
    { key: "orderValue", label: "Giá trị mỗi đơn", fmt: money }
  ];
  const chain = prev && whyChain(prev.gmv, cur.gmv, factors.map((f) => ({ ...f, prev: prev[f.key], cur: cur[f.key] })));
  const top = chain ? Math.max(...chain.factors.map((f) => Math.abs(f.money)), 1) : 1;
  const small: { label: string; key: keyof VisitTotals; inv?: boolean; neutral?: boolean }[] = [
    { label: byAmount ? "Refund rate" : "Đơn huỷ / đơn", key: "lostRate", inv: true },
    byAmount ? { label: "Product card / Total GMV", key: "cardShare", neutral: true } : { label: "Người mua mới", key: "newBuyerShare", neutral: true }
  ];
  return (
    <Card>
      <BlockHead nav="Khách và đơn" title="Doanh thu cả shop đổi vì đâu" sub={prev ? `${v.range} so với ${v.base}` : v.range} />
      {chain && (
        <p className="text-sm text-[var(--text-muted)] mb-3">
          <b className={`text-xl font-black tabular-nums ${chain.delta >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{signedVnd(chain.delta)}</b>{" "}
          <span className="tabular-nums">{money(chain.from)} → {money(chain.to)}</span>
        </p>
      )}
      <ul className="space-y-2">
        {factors.map((f) => {
          const x = chain?.factors.find((c) => c.key === f.key);
          const w = x ? (Math.abs(x.money) / top) * 50 : 0;
          return (
            <li key={f.key} className="grid grid-cols-2 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_6rem] items-center gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="text-sm text-[var(--text)]">{f.label}</p>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">{x ? `${x.prev} → ${x.cur}` : cur[f.key] != null ? f.fmt(cur[f.key]!) : "—"}</p>
              </div>
              {x && (
                <>
                  <div className="relative h-4 col-span-2 order-3 md:order-none md:col-span-1" aria-hidden>
                    <span className="absolute inset-y-0 left-1/2 w-px bg-[var(--border)]" />
                    <span className={`absolute inset-y-0 ${x.money >= 0 ? "bg-emerald-500 rounded-r" : "bg-rose-500 rounded-l"}`} style={x.money >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
                  </div>
                  <p className="text-sm font-bold tabular-nums text-right text-[var(--text)]">{signedVnd(x.money)}</p>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 pt-3 border-t border-[var(--border)] flex flex-wrap gap-x-6 gap-y-1 text-sm text-[var(--text-muted)]">
        {small.filter((t) => cur[t.key] != null).map((t) => (
          <span key={t.key}>{t.label} <b className="text-[var(--text)] tabular-nums">{pct1(cur[t.key]!)}</b> {prev?.[t.key] != null && <Chg cur={cur[t.key]} prev={prev[t.key]} inv={t.inv} points weak={t.neutral} none="" />}</span>
        ))}
      </p>
    </Card>
  );
};
