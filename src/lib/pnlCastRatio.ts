import type { AccountProfit } from "./opsProfit";
import { aggregate, filterRows, prevMonthOf, rowSpan, type PnlData, type PnlFilter, type PnlRow } from "./pnlDashboard";

// CÔNG HOST + TRỢ TRÊN DOANH THU (23/12): sếp đặt mức tối đa 40%. Chỉ gom PnlRow — không công thức tiền mới. Tháng đang chạy =
// ca đã live + dự báo ca còn lại; khoảng dự báo lấy từ sai số thật của chính mô hình ở các tháng trước (forecastErrors).

/** Mức công host + trợ tối đa trên doanh thu agency (sếp chốt, 12/2026). */
export const CAST_LIMIT = 0.4;
/** 1,28σ ≈ khoảng 80%. */
const Z80 = 1.28;

export interface CastRow {
  /** Khoá account; null = cả agency. */
  key: string | null;
  revenue: number;
  host: number;
  coHost: number;
  cost: number;
  /** Giờ theo lịch. */
  hours: number;
  ratio: number | null;
  /** Khoảng dự báo 80% (chỉ tháng đang chạy và còn ca thu theo % doanh số). */
  range: [number, number] | null;
  /** Công vượt (+) hay còn dưới (−) mức 40%. */
  over: number;
  /** Phần còn lại trong lịch. */
  left: { sessions: number; hours: number; revenue: number; cost: number };
  prev: { revenue: number; cost: number; hours: number; ratio: number } | null;
}

const spanHours = (rows: PnlRow[]) => rows.reduce((t, r) => t + rowSpan(r)[1] - rowSpan(r)[0], 0);
const ratioOf = (cost: number, revenue: number) => (revenue > 0 ? cost / revenue : null);

/** Độ lệch của doanh thu phần còn lại: áp sai số từng tháng cũ cho MỌI account cùng lúc (các kênh hay lệch cùng chiều). */
function leftSigma(data: PnlData, left: PnlRow[]): number {
  const rev = new Map<string, number>();
  for (const r of left) if (data.forecastErrors.has(r.key)) rev.set(r.key, (rev.get(r.key) ?? 0) + r.revenue);
  const months = [...new Set([...rev.keys()].flatMap((k) => [...data.forecastErrors.get(k)!.keys()]))];
  if (!months.length) return 0;
  const diffs = months.map((m) => [...rev].reduce((t, [k, v]) => t + v * ((data.forecastErrors.get(k)!.get(m) ?? 1) - 1), 0));
  return Math.sqrt(diffs.reduce((t, d) => t + d * d, 0) / diffs.length);
}

function build(data: PnlData, key: string | null, now: PnlRow[], before: PnlRow[]): CastRow {
  const a = aggregate(now);
  const left = now.filter((r) => r.state === "upcoming");
  const l = aggregate(left);
  const sd = leftSigma(data, left) * Z80;
  const p = aggregate(before);
  return {
    key,
    revenue: a.revenue,
    host: now.reduce((t, r) => t + r.host, 0),
    coHost: now.reduce((t, r) => t + r.coHost, 0),
    cost: a.cost,
    hours: spanHours(now),
    ratio: ratioOf(a.cost, a.revenue),
    range: sd > 0 && a.revenue - sd > 0 ? [a.cost / (a.revenue + sd), a.cost / (a.revenue - sd)] : null,
    over: a.cost - CAST_LIMIT * a.revenue,
    left: { sessions: l.sessions, hours: spanHours(left), revenue: l.revenue, cost: l.cost },
    prev: p.revenue > 0 ? { revenue: p.revenue, cost: p.cost, hours: spanHours(before), ratio: p.cost / p.revenue } : null
  };
}

/** Từng account (tỷ lệ cao nhất trước) + dòng cả agency. Tháng trước luôn là CẢ tháng vì tháng này đã gồm dự báo. */
export function castRatios(data: PnlData, f: PnlFilter): { accounts: CastRow[]; total: CastRow } {
  const all = { ...f, key: null };
  const now = filterRows(data.rows, all).filter((r) => r.state !== "cancelled");
  const before = filterRows(data.rows, all, prevMonthOf(f.month)).filter((r) => r.state === "done");
  const accounts = [...new Set(now.map((r) => r.key))]
    .map((k) => build(data, k, now.filter((r) => r.key === k), before.filter((r) => r.key === k)))
    .sort((x, y) => (y.ratio ?? Infinity) - (x.ratio ?? Infinity));
  return { accounts, total: build(data, null, now, before) };
}

export interface RatioDrivers {
  revPerHour: [number, number];
  costPerHour: [number, number];
  /** Điểm % do doanh thu/giờ đổi và do công/giờ đổi; cộng lại đúng bằng `total`. */
  byRevenue: number;
  byCost: number;
  total: number;
}
/** Tỷ lệ đổi vì đâu so tháng trước: doanh thu mỗi giờ hay công mỗi giờ. */
export function ratioDrivers(r: CastRow): RatioDrivers | null {
  if (!r.prev || !r.prev.hours || !r.hours || r.ratio == null) return null;
  const r0 = r.prev.revenue / r.prev.hours;
  const r1 = r.revenue / r.hours;
  const c0 = r.prev.cost / r.prev.hours;
  const c1 = r.cost / r.hours;
  return { revPerHour: [r0, r1], costPerHour: [c0, c1], byRevenue: c0 / r1 - c0 / r0, byCost: (c1 - c0) / r1, total: r.ratio - r.prev.ratio };
}

/** Tỷ lệ cả agency nếu dừng mọi ca còn lại của account này. */
export const ratioWithoutLeft = (total: CastRow, r: CastRow) => ratioOf(total.cost - r.left.cost, total.revenue - r.left.revenue);

export interface RevenueBasis {
  key: string;
  account: AccountProfit | undefined;
  revenue: number;
  /** Giờ lịch được tính tiền (thu theo giờ). */
  hours: number;
  gmv: number;
  nmv: number;
}
/** Doanh thu từng account tính từ đâu: giờ × đơn giá, hoặc GMV × (1 − % hoàn) × % phí. Tháng đang chạy gồm cả ca dự báo. */
export function revenueBasis(data: PnlData, f: PnlFilter): RevenueBasis[] {
  const rows = filterRows(data.rows, f).filter((r) => r.state !== "cancelled");
  const stats = data.byMonth.get(f.month)?.stats ?? [];
  return [...new Set(rows.map((r) => r.key))]
    .map((key) => {
      const mine = rows.filter((r) => r.key === key);
      const account = stats.find((s) => s.account.key === key)?.account ?? data.accounts.get(key);
      const a = aggregate(mine);
      return { key, account, revenue: a.revenue, hours: spanHours(mine.filter((r) => r.revenue > 0)), gmv: a.gmv, nmv: a.gmv * (1 - (account?.returnRate ?? 0) / 100) };
    })
    .sort((x, y) => y.revenue - x.revenue);
}
