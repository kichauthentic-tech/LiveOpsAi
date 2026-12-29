import type { BrandMonthPlan, LiveSession } from "../types";
import { netProfit, type MonthOverhead } from "./pnlOverhead";
import type { PnlMissingInput, SessionPnl } from "./pnl";
import { isPnlSession, sessionDurationHours } from "./pnl";
import { isUnconfirmedPast } from "./sessionStatus";
import { buildOpsProfit, estimateSession, type AccountProfit, type OpsProfit } from "./opsProfit";
import { GmvForecaster } from "./gmvForecast";
import type { TermsPeriod } from "./commercial/terms";
import { brandPlatformKey, isScheduleOnly, platformOf, type ReportPlatform } from "./reportPlatform";
import { effectiveCamp, resolveCampBucketType, type CampDayBucket } from "./campaignDays";

// MÀN P&L (menu riêng, CEO + admin, 06/12). Chỉ LÃI GỘP: doanh thu agency − công host + trợ. Không có công thức tiền mới:
// ca đã live = computeSessionPnl, account/tháng + dự báo = buildOpsProfit, ca chưa live / ca huỷ = estimateSession — nên tổng
// ở đây luôn khớp Finance (Lãi ca live cũ) từng đồng. File này chỉ GOM: theo ca, ngày, tuần, khung giờ, campaign, account.

export type PnlState = "done" | "upcoming" | "cancelled";

/** Một ca trên màn P&L. done = số thật; upcoming = ước theo lịch (dự báo); cancelled = lãi mất ước tính. */
export interface PnlRow {
  id: string;
  date: string;
  start: string;
  end: string;
  /** Khoá account `brandId|sàn` (giống AccountProfit.key). */
  key: string;
  state: PnlState;
  camp: CampDayBucket;
  hours: number;
  gmv: number;
  revenue: number;
  host: number;
  coHost: number;
  profit: number;
  hostName: string;
  coHostName: string;
  otMinutes: number;
}

export interface PnlAccountMonth {
  month: string;
  account: AccountProfit;
  /** Target GMV tháng của Kế Hoạch Tháng (0 = chưa đặt). */
  targetGmv: number;
  /** Lãi nếu đạt kế hoạch: % NMV = target × % × (1 − % hoàn) − công mọi ca trong lịch; theo giờ = giá × giờ mọi ca − công. null = chưa có target. */
  planProfit: number | null;
  cancelled: number;
  cancelledProfit: number;
}

export interface PnlMonth {
  month: string;
  ops: OpsProfit;
  stats: PnlAccountMonth[];
  /** Vì sao tiền tháng chưa đủ (chuyển từ Finance 07/12): ca đã live nhưng thiếu rate/giá, và ca đã qua giờ chưa có bằng chứng diễn ra. */
  gaps: { missing: { key: string; kinds: PnlMissingInput[] }[]; unconfirmed: PnlUnconfirmed[] };
  /** Ca sàn chỉ lịch (Website): có công host/trợ, CRM không có giá thu ⇒ đứng ngoài mọi tổng, chỉ để nhắc. */
  scheduleOnly: { sessions: number; cost: number };
}

/** Ca Completed đã qua giờ nhưng không có số/report/giờ live ⇒ chưa vào lương lẫn doanh thu (isUnconfirmedPast). */
export interface PnlUnconfirmed {
  id: string;
  key: string;
  date: string;
  start: string;
  brandName: string;
  hostName: string;
}

export interface PnlData {
  months: string[];
  today: string;
  /** Tháng đang chạy (theo hôm nay) — chỉ tháng này có ca dự báo. */
  liveMonth: string;
  /** Ngày cuối có ca đã live của tháng đang chạy (để so cùng số ngày tháng trước). */
  cutDay: number;
  rows: PnlRow[];
  byMonth: Map<string, PnlMonth>;
  /** Thông tin account (bản mới nhất) theo khoá. */
  accounts: Map<string, AccountProfit>;
  /** Phí quản lý account theo tháng (lib/pnlOverhead) — màn gắn thêm sau khi đọc; không có = chỉ lãi gộp. */
  overheads?: Map<string, MonthOverhead>;
  /** Thử lại dự báo GMV ở cùng ngày các tháng trước: account → tháng → thực tế ÷ dự báo (lib/gmvForecast). */
  forecastErrors: Map<string, Map<string, number>>;
}

export interface PnlDataInput {
  months: string[];
  today: string;
  sessions: LiveSession[];
  /** computeSessionPnl đã buộc sẵn dữ liệu rate. */
  calc: (s: LiveSession) => SessionPnl;
  termPeriods: TermsPeriod[];
  returnRateOf: (brandId: string, platform: ReportPlatform) => number;
  /** Kế Hoạch Tháng theo tháng → brandPlatformKey. */
  plans?: Map<string, Map<string, BrandMonthPlan>>;
}

export const accountKeyOf = (s: Pick<LiveSession, "brandId" | "platform">) => `${s.brandId}|${platformOf(s)}`;

const isoAddDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysInMonth = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
const nextMonthStart = (month: string) => isoAddDays(`${month}-${String(daysInMonth(month)).padStart(2, "0")}`, 1);
export const prevMonthOf = (month: string) => {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export function buildPnlData(input: PnlDataInput): PnlData {
  const cache = new Map<string, SessionPnl>();
  const calc = (s: LiveSession) => {
    let r = cache.get(s.id);
    if (!r) cache.set(s.id, (r = input.calc(s)));
    return r;
  };
  const liveMonth = input.today.slice(0, 7);
  const rows: PnlRow[] = [];
  const byMonth = new Map<string, PnlMonth>();
  const accounts = new Map<string, AccountProfit>();
  const months = [...input.months].sort();
  // Ca nạp bù vẫn có GMV thật nên dùng được để học hệ số ngày sale (không dùng cho tiền).
  const forecaster = new GmvForecaster(
    input.sessions
      .filter((s) => !isScheduleOnly(s) && !s.excludedFromReports && isPnlSession(s, { includeBackfill: true }))
      .map((s) => ({ key: accountKeyOf(s), platform: platformOf(s), date: s.date, hours: sessionDurationHours(s.startTime, s.endTime), gmv: s.actualGmv || 0 }))
  );

  for (const month of months) {
    // Tháng đã qua: "hôm nay" của tháng = ngày đầu tháng sau (GMV/giờ 30 ngày cuối tháng đó cho ca huỷ).
    const today = month < liveMonth ? nextMonthStart(month) : input.today;
    const inMonth = input.sessions.filter((s) => s.date.startsWith(month) && !isScheduleOnly(s));
    const done = inMonth.filter((s) => isPnlSession(s, { includeBackfill: false })).map(calc);
    const fromIso = isoAddDays(today, -30);
    const recent = input.sessions.filter((s) => s.date >= fromIso && s.date < today && isPnlSession(s, { includeBackfill: false })).map(calc);
    const upcoming = inMonth.filter((s) => s.status === "Upcoming" && s.date >= input.today).map(calc);
    const ops = buildOpsProfit({ month, today, done, recent, upcoming, termPeriods: input.termPeriods, returnRateOf: input.returnRateOf, forecaster });
    const acc = new Map(ops.accounts.map((a) => [a.key, a]));
    for (const a of ops.accounts) accounts.set(a.key, a);
    const plans = input.plans?.get(month);
    const campOf = (s: LiveSession) => resolveCampBucketType(s.date, platformOf(s), effectiveCamp(plans?.get(brandPlatformKey(s.brandId, platformOf(s)))?.campRanges));
    const base = (s: LiveSession) => ({ id: s.id, date: s.date, start: s.startTime.slice(0, 5), end: s.endTime.slice(0, 5), key: accountKeyOf(s), camp: campOf(s) });

    for (const r of done) {
      if (r.missingInputs.length > 0) continue;
      const s = r.session;
      rows.push({
        ...base(s), state: "done", hours: r.billableHours, gmv: r.excluded ? 0 : s.actualGmv || 0,
        revenue: r.grossAgencyRev, host: r.hostPayout, coHost: r.coHostPayout, profit: r.grossAgencyRev - r.hostPayout - r.coHostPayout,
        hostName: r.talent?.name ?? s.hostName ?? "", coHostName: r.coHost?.name ?? s.coHostName ?? "", otMinutes: r.otMinutes
      });
    }
    const estRow = (r: SessionPnl, a: AccountProfit, state: PnlState): PnlRow => {
      const e = estimateSession(r, a);
      const s = r.session;
      return { ...base(s), state, hours: e.hours, gmv: e.gmv, revenue: e.revenue, host: e.host, coHost: e.coHost, profit: e.revenue - e.cost, hostName: s.hostName ?? "", coHostName: s.coHostName ?? "", otMinutes: 0 };
    };
    for (const r of upcoming) {
      const a = acc.get(accountKeyOf(r.session));
      if (a) rows.push(estRow(r, a, "upcoming"));
    }
    // Ca huỷ: lãi mất ước như ca chưa live (account theo giờ: coi như brand không trả ca huỷ).
    for (const s of inMonth.filter((x) => x.status === "Cancelled")) {
      const a = acc.get(accountKeyOf(s)) ?? accounts.get(accountKeyOf(s));
      if (a) rows.push(estRow(calc(s), a, "cancelled"));
    }

    const stats: PnlAccountMonth[] = ops.accounts.map((a) => {
      const mine = rows.filter((r) => r.key === a.key && r.date.startsWith(month));
      const canc = mine.filter((r) => r.state === "cancelled");
      const cost = mine.reduce((t, r) => t + r.host + r.coHost, 0);
      const targetGmv = plans?.get(brandPlatformKey(a.brandId, a.platform))?.targetGmv ?? 0;
      let planProfit: number | null = null;
      if (a.model === "hourly" && a.ratePerHour > 0) planProfit = a.ratePerHour * mine.reduce((t, r) => t + r.hours, 0) - cost;
      else if (a.model === "nmv" && targetGmv > 0) planProfit = targetGmv * a.revPerGmv - cost;
      const lost = aggregate(canc);
      return { month, account: a, targetGmv, planProfit, cancelled: lost.sessions, cancelledProfit: lost.profit };
    });
    const gaps: PnlMonth["gaps"] = {
      missing: done.filter((r) => r.missingInputs.length > 0).map((r) => ({ key: accountKeyOf(r.session), kinds: r.missingInputs })),
      unconfirmed: inMonth
        .filter((s) => !s.isBackfill && isUnconfirmedPast(s))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
        .map((s) => ({ id: s.id, key: accountKeyOf(s), date: s.date, start: s.startTime.slice(0, 5), brandName: s.brandName, hostName: s.hostName ?? "" }))
    };
    const web = input.sessions.filter((s) => s.date.startsWith(month) && isScheduleOnly(s) && s.status !== "Cancelled").map(calc);
    byMonth.set(month, { month, ops, stats, gaps, scheduleOnly: { sessions: web.length, cost: web.reduce((t, r) => t + r.hostPayout + r.coHostPayout, 0) } });
  }

  const liveDone = rows.filter((r) => r.state === "done" && r.date.startsWith(liveMonth));
  const cutDay = liveDone.length ? Math.max(...liveDone.map((r) => +r.date.slice(8))) : Math.max(0, +input.today.slice(8) - 1);
  rows.sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start));
  const forecastErrors = new Map([...accounts].filter(([, a]) => a.model === "nmv").map(([k]) => [k, forecaster.backtest(k, input.today)] as const));
  return { months, today: input.today, liveMonth, cutDay, rows, byMonth, accounts, forecastErrors };
}

/**
 * Tháng có P&L: từ tháng đầu tiên có ít nhất `minSessions` ca đã live tính tiền (không tính nạp bù) tới tháng đang chạy.
 * Đo 06/12: T9 chỉ có vài ca lẻ (lãi −0,6M) ⇒ T10 hiện "▲ 535.966% so T9" — tháng chạy thử không phải mốc so sánh.
 */
export function pnlMonths(sessions: LiveSession[], today: string, max = 12, minSessions = 20): string[] {
  const count = new Map<string, number>();
  for (const s of sessions) if (isPnlSession(s, { includeBackfill: false })) count.set(s.date.slice(0, 7), (count.get(s.date.slice(0, 7)) ?? 0) + 1);
  let first = today.slice(0, 7);
  for (const [m, n] of count) if (m < first && n >= minSessions) first = m;
  const out: string[] = [];
  for (let m = today.slice(0, 7); m >= first && out.length < max; m = prevMonthOf(m)) out.push(m);
  return out.reverse();
}

// ───────────────────────── Bộ lọc + gom ─────────────────────────

export type CampFilter = CampDayBucket | "all";
export interface PnlFilter {
  month: string;
  /** Khoá account, null = mọi account. */
  key: string | null;
  camp: CampFilter;
}

export const filterRows = (rows: PnlRow[], f: PnlFilter, month: string | null = f.month) =>
  rows.filter((r) => (month == null || r.date.startsWith(month)) && (f.key == null || r.key === f.key) && (f.camp === "all" || r.camp === f.camp));

export interface Agg {
  sessions: number;
  hours: number;
  gmv: number;
  revenue: number;
  cost: number;
  profit: number;
}
export function aggregate(rows: PnlRow[]): Agg {
  const a: Agg = { sessions: 0, hours: 0, gmv: 0, revenue: 0, cost: 0, profit: 0 };
  for (const r of rows) {
    a.sessions += 1;
    a.hours += r.hours;
    a.gmv += r.gmv;
    a.revenue += r.revenue;
    a.cost += r.host + r.coHost;
    a.profit += r.profit;
  }
  return a;
}
export const marginOf = (a: Pick<Agg, "revenue" | "profit">) => (a.revenue ? a.profit / a.revenue : null);
export const perHourOf = (a: Pick<Agg, "hours" | "profit">) => (a.hours ? a.profit / a.hours : null);

export interface PnlKpis {
  live: boolean;
  cur: Agg;
  /** Tháng trước: cả tháng nếu tháng đã đóng; cùng số ngày nếu tháng đang chạy. */
  prev: Agg | null;
  prevFullProfit: number | null;
  /** Lãi đã có + lãi ca còn lại trong lịch (chỉ tháng đang chạy). */
  forecast: number | null;
  cancelled: Agg;
}
export function pnlKpis(data: PnlData, f: PnlFilter): PnlKpis {
  const live = f.month === data.liveMonth;
  const rows = filterRows(data.rows, f);
  const cur = aggregate(rows.filter((r) => r.state === "done"));
  const pm = prevMonthOf(f.month);
  let prev: Agg | null = null;
  let prevFullProfit: number | null = null;
  if (data.byMonth.has(pm)) {
    const p = filterRows(data.rows, f, pm).filter((r) => r.state === "done");
    prevFullProfit = aggregate(p).profit;
    prev = aggregate(live ? p.filter((r) => +r.date.slice(8) <= data.cutDay) : p);
  }
  const forecast = live ? cur.profit + aggregate(rows.filter((r) => r.state === "upcoming")).profit : null;
  return { live, cur, prev, prevFullProfit, forecast, cancelled: aggregate(rows.filter((r) => r.state === "cancelled")) };
}

// ───────────────────────── Biểu đồ line so sánh account ─────────────────────────

export type LineMetric = "profit" | "perHour" | "margin";
export const metricOf = (a: Agg, m: LineMetric) => (m === "profit" ? a.profit : m === "perHour" ? perHourOf(a) : marginOf(a));

export interface LineSeries {
  labels: string[];
  /** Chỉ số điểm đầu tiên là dự báo (null = không có phần dự báo). */
  forecastFrom: number | null;
  series: { key: string; values: (number | null)[] }[];
  /** Mốc đầu tháng trên trục tuần. */
  marks: { index: number; label: string }[];
}

const mondayOnOrBefore = (iso: string) => isoAddDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/** Lãi / lãi mỗi giờ / biên của từng account theo TUẦN (thứ Hai) qua các tháng `months`. Ca chưa live = dự báo. */
export function weeklySeries(data: PnlData, months: string[], f: Pick<PnlFilter, "camp">, metric: LineMetric): LineSeries {
  const first = `${months[0]}-01`;
  const lastM = months[months.length - 1];
  const last = `${lastM}-${String(daysInMonth(lastM)).padStart(2, "0")}`;
  const w0 = mondayOnOrBefore(first);
  const n = Math.floor(daysBetween(w0, last) / 7) + 1;
  const pool = data.rows.filter((r) => r.state !== "cancelled" && r.date >= first && r.date <= last && (f.camp === "all" || r.camp === f.camp));
  const keys = [...new Set(pool.map((r) => r.key))];
  const series = keys.map((key) => {
    const buckets: PnlRow[][] = Array.from({ length: n }, () => []);
    for (const r of pool) if (r.key === key) buckets[Math.floor(daysBetween(w0, r.date) / 7)].push(r);
    return { key, values: buckets.map((b) => (b.length ? metricOf(aggregate(b), metric) : null)) };
  });
  const labels = Array.from({ length: n }, (_, w) => {
    const d = w === 0 ? first : isoAddDays(w0, w * 7);
    return `${+d.slice(8)}/${+d.slice(5, 7)}`;
  });
  const marks = months.slice(1).map((m) => ({ index: Math.floor(daysBetween(w0, `${m}-01`) / 7), label: `T${+m.slice(5)}` }));
  const fc = data.today >= first && data.today <= last && pool.some((r) => r.state === "upcoming") ? Math.floor(daysBetween(w0, data.today) / 7) : null;
  return { labels, forecastFrom: fc, series, marks };
}

/** Luỹ kế trong tháng theo ngày cho từng account. Tháng đang chạy: sau ngày cuối đã live là dự báo. */
export function monthCumulativeSeries(data: PnlData, f: PnlFilter, metric: LineMetric): LineSeries {
  const nd = daysInMonth(f.month);
  const pool = filterRows(data.rows, { ...f, key: null }).filter((r) => r.state !== "cancelled");
  const keys = [...new Set(pool.map((r) => r.key))];
  const series = keys.map((key) => {
    const acc: PnlRow[] = [];
    const values: (number | null)[] = [];
    for (let d = 1; d <= nd; d++) {
      for (const r of pool) if (r.key === key && +r.date.slice(8) === d) acc.push(r);
      values.push(acc.length ? metricOf(aggregate(acc), metric) : null);
    }
    return { key, values };
  });
  const live = f.month === data.liveMonth && pool.some((r) => r.state === "upcoming");
  return { labels: Array.from({ length: nd }, (_, k) => `${k + 1}/${+f.month.slice(5)}`), forecastFrom: live ? Math.max(0, data.cutDay - 1) : null, series, marks: [] };
}

/** Lãi luỹ kế theo ngày: thực tế, tháng trước, dự báo (tháng đang chạy). */
export function cumulativeProfit(data: PnlData, f: PnlFilter): { actual: number[]; prev: number[]; forecast: [number, number][] } {
  const live = f.month === data.liveMonth;
  const daily = (month: string, state: PnlState) => {
    const a = new Array(daysInMonth(month)).fill(0);
    for (const r of filterRows(data.rows, f, month)) if (r.state === state) a[+r.date.slice(8) - 1] += r.profit;
    return a;
  };
  const cum = (a: number[]) => {
    let t = 0;
    return a.map((v) => (t += v));
  };
  const nd = daysInMonth(f.month);
  const actual = cum(daily(f.month, "done")).slice(0, live ? Math.max(1, data.cutDay) : nd);
  const pm = prevMonthOf(f.month);
  const prev = data.byMonth.has(pm) ? cum(daily(pm, "done")) : [];
  const forecast: [number, number][] = [];
  if (live) {
    const up = daily(f.month, "upcoming");
    let t = actual[actual.length - 1] ?? 0;
    forecast.push([actual.length, t]);
    for (let d = actual.length + 1; d <= nd; d++) forecast.push([d, (t += up[d - 1])]);
  }
  return { actual, prev, forecast };
}

// ───────────────────────── Account: bảng + cầu lãi ─────────────────────────

export interface AccountRow extends Agg {
  key: string;
  loss: number;
  upcoming: number;
  forecast: number;
}
export function accountRows(data: PnlData, f: PnlFilter, month = f.month): AccountRow[] {
  const rows = filterRows(data.rows, f, month);
  const keys = [...new Set(rows.map((r) => r.key))];
  return keys.map((key) => {
    const mine = rows.filter((r) => r.key === key);
    const done = mine.filter((r) => r.state === "done");
    const up = mine.filter((r) => r.state === "upcoming");
    const a = aggregate(done);
    return { ...a, key, loss: done.filter((r) => netProfit(r, data.overheads) < 0).length, upcoming: up.length, forecast: a.profit + aggregate(up).profit };
  });
}

export interface BridgeStep {
  label: string;
  key?: string;
  from: number;
  to: number;
  kind: "total" | "up" | "down" | "forecast";
}
/** Cầu lãi tháng trước → tháng này (tháng đang chạy: → dự báo), mỗi account một bậc. Bỏ bậc nhỏ hơn `minStep`. */
export function profitBridge(data: PnlData, f: PnlFilter, minStep = 5e5): BridgeStep[] {
  const live = f.month === data.liveMonth;
  const cur = accountRows(data, f);
  const pm = prevMonthOf(f.month);
  if (!data.byMonth.has(pm)) {
    const r = cur.reduce((t, a) => t + a.revenue, 0);
    const c = cur.reduce((t, a) => t + a.cost, 0);
    return [
      { label: "Doanh thu", from: 0, to: r, kind: "total" },
      { label: "Công host + trợ", from: r, to: r - c, kind: "down" },
      { label: "Lãi gộp", from: 0, to: r - c, kind: "total" }
    ];
  }
  const prev = accountRows(data, f, pm);
  const v = (a: AccountRow) => (live ? a.forecast : a.profit);
  const p0 = prev.reduce((t, a) => t + a.profit, 0);
  const keys = [...new Set([...prev.map((a) => a.key), ...cur.map((a) => a.key)])];
  const deltas = keys
    .map((key) => {
      const a = cur.find((x) => x.key === key);
      const b = prev.find((x) => x.key === key);
      return { key, d: (a ? v(a) : 0) - (b ? b.profit : 0) };
    })
    .filter((x) => Math.abs(x.d) >= minStep)
    .sort((x, y) => y.d - x.d);
  const steps: BridgeStep[] = [{ label: `T${+pm.slice(5)}`, from: 0, to: p0, kind: "total" }];
  let t = p0;
  for (const x of deltas) {
    steps.push({ label: x.key, key: x.key, from: t, to: t + x.d, kind: x.d >= 0 ? "up" : "down" });
    t += x.d;
  }
  steps.push({ label: `T${+f.month.slice(5)}`, from: 0, to: cur.reduce((s, a) => s + v(a), 0), kind: live ? "forecast" : "total" });
  return steps;
}

// ───────────────────────── Khung giờ + campaign ─────────────────────────

export const SLOT_LABELS = ["<12h", "12–15h", "15–18h", "18–21h", "≥21h"] as const;
const hourOf = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h + (m || 0) / 60;
};
export const slotIndex = (start: string) => {
  const h = hourOf(start);
  return h < 12 ? 0 : h < 15 ? 1 : h < 18 ? 2 : h < 21 ? 3 : 4;
};
/** Lưới thứ (T2…CN) × khung giờ bắt đầu: giờ, lãi, số ca (ca đã live). */
export function slotHeat(rows: PnlRow[]): Agg[][] {
  const g = Array.from({ length: 7 }, () => SLOT_LABELS.map(() => [] as PnlRow[]));
  for (const r of rows) if (r.state === "done") g[(new Date(`${r.date}T00:00:00Z`).getUTCDay() + 6) % 7][slotIndex(r.start)].push(r);
  return g.map((w) => w.map(aggregate));
}
export function campaignStats(rows: PnlRow[]): Record<CampDayBucket, Agg> {
  const done = rows.filter((r) => r.state === "done");
  const by = (c: CampDayBucket) => aggregate(done.filter((r) => r.camp === c));
  return { dday: by("dday"), midmonth: by("midmonth"), payday: by("payday"), daily: by("daily") };
}

// ───────────────────────── Phân tích ─────────────────────────

/** Lãi đổi vì đâu (tháng trước → tháng này): số giờ + doanh thu mỗi giờ + công mỗi giờ = Δ lãi, đúng từng đồng. */
export function driverSplit(prev: Agg, cur: Agg): { hours: number; revPerHour: number; costPerHour: number; total: number } | null {
  if (!prev.hours || !cur.hours) return null;
  const r0 = prev.revenue / prev.hours;
  const r1 = cur.revenue / cur.hours;
  const c0 = prev.cost / prev.hours;
  const c1 = cur.cost / cur.hours;
  return { hours: (cur.hours - prev.hours) * (r0 - c0), revPerHour: cur.hours * (r1 - r0), costPerHour: -cur.hours * (c1 - c0), total: cur.profit - prev.profit };
}

/** Ca lỗ của một account = ca dưới hoà vốn; `lossProfit` = tổng số còn thiếu (âm). */
export function lossStats(rows: PnlRow[], overheads?: Map<string, MonthOverhead>): { loss: number; total: number; lossProfit: number } {
  const done = rows.filter((r) => r.state === "done");
  const l = done.filter((r) => netProfit(r, overheads) < 0);
  return {
    loss: l.length,
    total: done.length,
    lossProfit: l.reduce((t, r) => t + netProfit(r, overheads), 0)
  };
}

/** % hoàn thật lệch `points` điểm thì lãi account % NMV đổi bao nhiêu (= GMV × % × điểm). */
export const returnSensitivity = (gmv: number, pct: number, points = 5) => gmv * (pct / 100) * (points / 100);

/** Giờ của một ca từ giờ bắt đầu/kết thúc (qua nửa đêm thì cộng 24). */
export const rowSpan = (r: Pick<PnlRow, "start" | "end">): [number, number] => {
  const s = hourOf(r.start);
  let e = hourOf(r.end);
  if (e <= s) e += 24;
  return [s, e];
};

/**
 * Tóm tắt "vì sao chưa đủ tiền" theo bộ lọc account (null = mọi account): số ca thiếu rate (khớp `ops.missing`), đếm theo
 * loại thiếu (một ca có thể thiếu nhiều loại), và danh sách ca chưa có bằng chứng diễn ra.
 */
export function pnlGapsOf(m: PnlMonth | undefined, key: string | null) {
  const missing = (m?.gaps.missing ?? []).filter((g) => key == null || g.key === key);
  const byKind = new Map<PnlMissingInput, number>();
  for (const g of missing) for (const k of g.kinds) byKind.set(k, (byKind.get(k) ?? 0) + 1);
  return {
    missingSessions: missing.length,
    byKind: [...byKind.entries()].sort((a, b) => b[1] - a[1]),
    unconfirmed: (m?.gaps.unconfirmed ?? []).filter((u) => key == null || u.key === key)
  };
}
