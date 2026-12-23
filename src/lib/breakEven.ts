import type { LiveSession } from "../types";
import { feeOf, resolveTerms, type CommercialTerms, type TermsPeriod } from "./commercial/terms";
import { sessionDurationHours } from "./pnl";
import { isScheduleOnly, platformOf, REPORT_PLATFORMS, type ReportPlatform } from "./reportPlatform";

// MỐC HOÀ VỐN (06/12; đổi nghĩa 08/12 theo user): mỗi ca của account thu % NMV có một mức GMV để doanh thu agency = công host + trợ
// CỘNG phần phí quản lý account của số giờ ca đó (lib/pnlOverhead, 19/12: phí cố định mỗi account, chia theo giờ lịch của account). Tên trên màn vẫn là "Hoà vốn". App CHỈ đưa ra mức — không chấm ca
// trên/dưới. Account thu theo giờ không có mốc: doanh thu = giá × giờ lịch, GMV không đổi lãi ca.
//  • Theo ca (Bảng Vận Hành › phễu ca; Điều Phối › ngăn ca): công DỰ KIẾN của người đã xếp (luật `plannedCost`, cùng luật với RPC
//    0244 cho role không đọc được rate).
//  • Theo account (Bản tin target ngày): cộng GMV hoà vốn các ca trong tháng ÷ cộng giờ.
// Doanh thu trên 1 đồng GMV = % × (1 − % hoàn CRM) — MỘT luật với Lãi ca live / menu P&L (`revPerGmvOf`, opsProfit dùng lại).

/** Doanh thu agency trên 1 đồng GMV của điều khoản; 0 khi account thu theo giờ (có phí giờ, không có % NMV) hoặc chưa có điều khoản. */
export function revPerGmvOf(terms: CommercialTerms | undefined, returnRate: number): number {
  const pct = terms ? feeOf(terms, "pct_nmv") : undefined;
  if (!pct) return 0;
  return (pct.pct / 100) * (pct.basis === "gmv" ? 1 : 1 - returnRate / 100);
}

/** `revPerGmvOf` của account vào một ngày (điều khoản phủ ngày đó + % hoàn CRM). Sàn ngoài TikTok/Shopee (Website) ⇒ 0. */
export function accountRevPerGmv(
  termPeriods: TermsPeriod[],
  rates: readonly { brandId: string; platform: string; returnRate?: number }[],
  brandId: string,
  platform: string,
  date: string
): number {
  if (!(REPORT_PLATFORMS as readonly string[]).includes(platform)) return 0;
  const p = platform as ReportPlatform;
  return revPerGmvOf(resolveTerms(termPeriods, brandId, p, date)?.terms, rates.find((r) => r.brandId === brandId && r.platform === p)?.returnRate ?? 0);
}

export interface PlannedCostRow {
  cost: number;
  missing: boolean;
}

export interface SessionBreakEven {
  /** GMV cả ca để hoà vốn. */
  gmv: number;
  perHour: number;
  hours: number;
}

/** Mốc của một ca; undefined khi account không thu % NMV, chưa đủ công (chưa xếp host / thiếu rate) hoặc ca 0 giờ. */
export function sessionBreakEven(
  s: Pick<LiveSession, "brandId" | "platform" | "date" | "startTime" | "endTime">,
  cost: PlannedCostRow | undefined,
  termPeriods: TermsPeriod[],
  returnRateOf: (brandId: string, platform: ReportPlatform) => number,
  /** Phí quản lý account mỗi giờ của tháng ca (useCompanyPerHour); 0 = chưa nhập. */
  companyPerHour: number
): SessionBreakEven | undefined {
  if (!cost || cost.missing || cost.cost <= 0) return undefined;
  const platform = platformOf(s as LiveSession);
  const terms = resolveTerms(termPeriods, s.brandId, platform, s.date)?.terms;
  const rev = revPerGmvOf(terms, returnRateOf(s.brandId, platform));
  const hours = sessionDurationHours(s.startTime, s.endTime);
  if (rev <= 0 || hours <= 0) return undefined;
  const gmv = (cost.cost + companyPerHour * hours) / rev;
  return { gmv, perHour: gmv / hours, hours };
}

export interface AccountBreakEven {
  brandId: string;
  platform: ReportPlatform;
  /** GMV/giờ hoà vốn bình quân các ca trong tháng. */
  perHour: number;
  /** Số ca làm căn cứ (đã xếp đủ người có rate). */
  n: number;
}

/** Mốc theo account cho một tháng: các ca không huỷ của tháng có mốc ca ⇒ Σ GMV hoà vốn ÷ Σ giờ. Khoá `${brandId}|${platform}`. */
export function accountBreakEvens(
  sessions: LiveSession[],
  month: string,
  costOf: (sessionId: string) => PlannedCostRow | undefined,
  termPeriods: TermsPeriod[],
  returnRateOf: (brandId: string, platform: ReportPlatform) => number,
  /** Phí quản lý mỗi giờ của account (khoá `brandId|sàn`) trong tháng. */
  companyPerHourOf: (accountKey: string) => number
): Map<string, AccountBreakEven> {
  const acc = new Map<string, { brandId: string; platform: ReportPlatform; gmv: number; hours: number; n: number }>();
  for (const s of sessions) {
    if (s.status === "Cancelled" || isScheduleOnly(s) || s.date.slice(0, 7) !== month) continue;
    const platform = platformOf(s);
    const key = `${s.brandId}|${platform}`;
    const be = sessionBreakEven(s, costOf(s.id), termPeriods, returnRateOf, companyPerHourOf(key));
    if (!be) continue;
    const a = acc.get(key) ?? { brandId: s.brandId, platform, gmv: 0, hours: 0, n: 0 };
    a.gmv += be.gmv;
    a.hours += be.hours;
    a.n += 1;
    acc.set(key, a);
  }
  const out = new Map<string, AccountBreakEven>();
  for (const [k, a] of acc) if (a.hours > 0) out.set(k, { brandId: a.brandId, platform: a.platform, perHour: a.gmv / a.hours, n: a.n });
  return out;
}
