import type { LiveSession } from "../types";
import type { SessionPnl } from "./pnl";
import { sessionDurationHours } from "./pnl";
import { feeOf, resolveTerms, type TermsPeriod } from "./commercial/terms";
import { platformOf, isScheduleOnly, type ReportPlatform } from "./reportPlatform";
import { revPerGmvOf } from "./breakEven";
import { saleDayOf, type GmvForecaster, type SaleDay } from "./gmvForecast";

// LÃI PHIÊN LIVE (05/12, user): số NỘI BỘ, ước chừng — không dùng để thanh toán với brand. Mỗi phiên: doanh thu agency (theo giờ:
// giá × giờ lịch; % NMV: GMV × % × (1 − % hoàn của account)) trừ công host + trợ ⇒ lãi. Cộng lên account / cả agency, dự kiến cả
// tháng (đã lãi + các phiên còn lại trong lịch), mốc hoà vốn GMV/giờ và cái giá của MỘT giờ OT. KHÔNG gồm thưởng, phí Ads, chi
// phí studio, lương văn phòng — đó là việc kế toán (màn Kế Toán).

export type ProfitModel = "hourly" | "nmv";

export interface AccountProfit {
  key: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  model: ProfitModel;
  /** % NMV agency thu (model nmv). */
  pct: number;
  /** % hoàn huỷ của account (model nmv) — số CRM. */
  returnRate: number;
  /** Đơn giá theo giờ đang chạy (model hourly). */
  ratePerHour: number;
  /** Phiên đã live, đủ rate để tính. */
  sessions: number;
  /** Phiên đã live nhưng thiếu rate host/trợ/giá — không cộng. */
  missing: number;
  lossSessions: number;
  hours: number;
  gmv: number;
  revenue: number;
  cost: number;
  profit: number;
  /** Công host + trợ cho một giờ live (bình quân phiên đã tính). */
  costPerHour: number;
  gmvPerHour: number;
  /** Doanh thu agency trên 1 đồng GMV (model nmv) = % × (1 − % hoàn). */
  revPerGmv: number;
  /** GMV mỗi giờ để doanh thu = công (model nmv). */
  breakEvenGmvPerHour?: number;
  /** Phiên còn lại trong lịch của tháng (chưa live, chưa huỷ). */
  upcoming: { sessions: number; hours: number; revenue: number; cost: number };
  /** Lãi dự kiến cả tháng = lãi đã có + (doanh thu − công) của phiên còn lại. */
  forecastProfit: number;
  /** GMV/giờ dùng cho phiên chưa live (model nmv): 30 ngày gần nhất của account, không có thì GMV/giờ đã live trong tháng. */
  forecastGmvPerHour: number;
  /** Hệ số GMV/giờ theo loại ngày (lib/gmvForecast) — có thì `forecastGmvPerHour` là mức NGÀY THƯỜNG. */
  saleDayFactor?: Record<SaleDay, number>;
}

export interface OpsProfit {
  accounts: AccountProfit[];
  revenue: number;
  cost: number;
  profit: number;
  forecastProfit: number;
  sessions: number;
  missing: number;
}

/** GMV/giờ dùng để dự kiến phiên chưa live: 30 ngày gần nhất của chính account (ca đã live), không có thì phiên đã tính trong tháng. */
function recentGmvPerHour(all: SessionPnl[], brandId: string, platform: ReportPlatform, today: string): number | undefined {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 30);
  const fromIso = from.toISOString().slice(0, 10);
  let gmv = 0;
  let hours = 0;
  for (const r of all) {
    const s = r.session;
    if (s.brandId !== brandId || platformOf(s) !== platform || s.date < fromIso || s.date >= today || r.excluded) continue;
    gmv += s.actualGmv || 0;
    hours += sessionDurationHours(s.startTime, s.endTime);
  }
  return hours > 0 ? gmv / hours : undefined;
}

export interface OpsProfitInput {
  month: string; // YYYY-MM
  today: string;
  /** Phiên đã live của tháng (isPnlSession) đã qua computeSessionPnl. */
  done: SessionPnl[];
  /** Phiên đã live 30 ngày gần nhất (có thể khác tháng) — để ra GMV/giờ dự kiến. */
  recent: SessionPnl[];
  /** Phiên của tháng chưa live (Upcoming, từ hôm nay) đã qua computeSessionPnl — doanh thu theo giờ + công theo người đã xếp. */
  upcoming: SessionPnl[];
  termPeriods: TermsPeriod[];
  /** % hoàn CRM của account (brand × sàn). */
  returnRateOf: (brandId: string, platform: ReportPlatform) => number;
  /** Mô hình GMV theo loại ngày. Không có thì lấy trung bình thẳng 30 ngày. */
  forecaster?: GmvForecaster;
}

export function buildOpsProfit(input: OpsProfitInput): OpsProfit {
  const map = new Map<string, AccountProfit>();
  const get = (s: LiveSession): AccountProfit => {
    const platform = platformOf(s);
    const key = `${s.brandId}|${platform}`;
    let a = map.get(key);
    if (!a) {
      const day = s.date < input.today ? input.today : s.date;
      const terms = resolveTerms(input.termPeriods, s.brandId, platform, day)?.terms ?? resolveTerms(input.termPeriods, s.brandId, platform, s.date)?.terms;
      const hour = terms ? feeOf(terms, "per_hour") : undefined;
      const pct = terms ? feeOf(terms, "pct_nmv") : undefined;
      const returnRate = input.returnRateOf(s.brandId, platform);
      const model: ProfitModel = hour && !pct ? "hourly" : "nmv";
      a = {
        key, brandId: s.brandId, brandName: s.brandName, platform, model,
        pct: pct?.pct ?? 0,
        returnRate,
        ratePerHour: hour?.rate ?? 0,
        sessions: 0, missing: 0, lossSessions: 0, hours: 0, gmv: 0, revenue: 0, cost: 0, profit: 0,
        costPerHour: 0, gmvPerHour: 0,
        revPerGmv: revPerGmvOf(terms, returnRate),
        upcoming: { sessions: 0, hours: 0, revenue: 0, cost: 0 },
        forecastProfit: 0,
        forecastGmvPerHour: 0
      };
      map.set(key, a);
    }
    return a;
  };

  for (const r of input.done) {
    if (isScheduleOnly(r.session)) continue;
    const a = get(r.session);
    if (r.missingInputs.length > 0) {
      a.missing += 1;
      continue;
    }
    const cost = r.hostPayout + r.coHostPayout;
    a.sessions += 1;
    a.hours += r.billableHours;
    a.gmv += r.excluded ? 0 : r.session.actualGmv || 0;
    a.revenue += r.grossAgencyRev;
    a.cost += cost;
    if (r.grossAgencyRev < cost) a.lossSessions += 1;
  }

  for (const a of map.values()) {
    a.profit = a.revenue - a.cost;
    a.costPerHour = a.hours > 0 ? a.cost / a.hours : 0;
    a.gmvPerHour = a.hours > 0 ? a.gmv / a.hours : 0;
  }

  const setForecast = (a: AccountProfit) => {
    const m = input.forecaster?.model(a.key, input.today);
    a.forecastGmvPerHour = m?.level ?? recentGmvPerHour(input.recent, a.brandId, a.platform, input.today) ?? a.gmvPerHour;
    a.saleDayFactor = m?.factor;
  };
  for (const a of map.values()) setForecast(a);

  for (const r of input.upcoming) {
    if (isScheduleOnly(r.session)) continue;
    const a = get(r.session);
    if (!a.forecastGmvPerHour) setForecast(a);
    const { hours, revenue, cost } = estimateSession(r, a);
    a.upcoming.sessions += 1;
    a.upcoming.hours += hours;
    a.upcoming.revenue += revenue;
    a.upcoming.cost += cost;
  }

  const accounts = [...map.values()];
  for (const a of accounts) {
    a.forecastProfit = a.profit + a.upcoming.revenue - a.upcoming.cost;
    if (a.model === "nmv" && a.revPerGmv > 0 && a.costPerHour > 0) a.breakEvenGmvPerHour = a.costPerHour / a.revPerGmv;
  }
  accounts.sort((x, y) => y.forecastProfit - x.forecastProfit);
  const sum = (f: (a: AccountProfit) => number) => accounts.reduce((t, a) => t + f(a), 0);
  return {
    accounts,
    revenue: sum((a) => a.revenue),
    cost: sum((a) => a.cost),
    profit: sum((a) => a.profit),
    forecastProfit: sum((a) => a.forecastProfit),
    sessions: sum((a) => a.sessions),
    missing: sum((a) => a.missing)
  };
}

/**
 * Doanh thu + công ƯỚC TÍNH của một phiên chưa live (hoặc phiên đã huỷ — "lãi mất"), theo đúng luật của dự kiến cả tháng:
 * theo giờ = giá × giờ lịch; % NMV = GMV/giờ dự kiến × giờ × % × (1 − % hoàn). Công: người đã xếp có rate thì theo rate của họ,
 * chưa xếp / thiếu rate thì công bình quân/giờ của account. MỘT hàm cho cả Lãi ca live lẫn màn P&L (WORKSPACE §5.5).
 */
export function estimateSession(r: SessionPnl, a: AccountProfit): { hours: number; gmv: number; revenue: number; cost: number; host: number; coHost: number } {
  const hours = sessionDurationHours(r.session.startTime, r.session.endTime);
  const staffCost = r.hostPayout + r.coHostPayout;
  const byStaff = r.missingInputs.length === 0 && staffCost > 0;
  // Chưa xếp người / thiếu rate: cả phần công bình quân tính vào cột host (không đoán tách host/trợ).
  const host = byStaff ? r.hostPayout : a.costPerHour * hours;
  const coHost = byStaff ? r.coHostPayout : 0;
  const cost = host + coHost;
  if (a.model === "hourly") return { hours, gmv: 0, revenue: r.grossAgencyRev, cost, host, coHost };
  const gmv = a.forecastGmvPerHour * (a.saleDayFactor?.[saleDayOf(r.session.date, platformOf(r.session))] ?? 1) * hours;
  return { hours, gmv, revenue: gmv * a.revPerGmv, cost, host, coHost };
}

/** Một giờ OT của account: tốn bao nhiêu công, và (theo giờ) brand trả bao nhiêu / (% NMV) cần bao nhiêu GMV để không lỗ. */
export function otHourOf(a: AccountProfit): { cost: number; revenue?: number; needGmv?: number } {
  if (a.model === "hourly") return { cost: a.costPerHour, revenue: a.ratePerHour };
  return { cost: a.costPerHour, needGmv: a.breakEvenGmvPerHour };
}
