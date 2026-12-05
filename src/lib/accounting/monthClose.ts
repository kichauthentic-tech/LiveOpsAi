// Kế Toán — số tháng để đưa kế toán (K1, 23/10). KHÔNG có công thức riêng: mọi số tiền của ca đi qua computeSessionPnl
// (cùng nguồn với Finance & P&L); file này chỉ gom theo hợp đồng / theo người và đổi doanh thu hợp đồng % NMV từ
// "ước tính" sang "chính thức" khi đã có % hoàn thật.
//
// Luật (user chốt 23/10): doanh thu tách theo HỢP ĐỒNG (brand × sàn × hợp đồng hiệu lực phủ tháng). Hợp đồng thu % NMV:
// NMV thật chờ ~15 ngày sau ngày cuối tháng nên đến lúc đó dùng % hoàn dự kiến của CRM (ước tính); sau đó NMV suy từ
// % hoàn thật của CẢ SHOP trong file Seller Center (Hoàn tiền ÷ GMV) — xấp xỉ, vì file không tách riêng live.
import type {
  Brand,
  BrandContract,
  BrandMonthlyCommitment,
  BrandPlatformRate,
  BrandPlatformRateHistoryEntry,
  LiveSession,
  SessionFinance,
  Talent,
  TalentRateHistoryEntry
} from "../../types";
import { computeSessionPnl, isPnlSession, sessionDurationHours, type PnlMissingInput, type SessionPnl } from "../pnl";
import { sessionAdsCost } from "../metrics/adsCost";
import { contractCovering, monthCommitmentOf } from "../performance/brandCommitment";
import { isUnconfirmedPast } from "../sessionStatus";
import { platformOf, type ReportPlatform } from "../reportPlatform";
import { fmtFixed } from "../format";
import { profileOf } from "../platforms/profiles";
import { feeInputOf, settleMonth, type Settlement, type SessionFeeInput } from "../commercial/fees";
import { feeOf, resolveTerms, termsLabel, type MonthFeeInputs, type TermsPeriod } from "../commercial/terms";
import { DEFAULT_RETURN_RATE_ESTIMATE, NMV_SETTLE_DAYS, refundMonthStatus, settleFromIso, monthEndIso, DEFINITION_WARNING, REFUND_REASON_LABEL, type RefundMonthStatus, type ShopFileTemplate } from "../refundStatus";

export { NMV_SETTLE_DAYS };

/** Hoàn tiền + GMV của CẢ SHOP trong tháng (file Seller Center, `shop_analytics`), theo brand. */
export interface ShopRefundMonth {
  gmv: number;
  refunds: number;
  /** Ngày cuối có dòng trong file ("YYYY-MM-DD"). */
  lastDate: string;
  /** Mẫu file + ngày xuất — thiếu = "unknown" ⇒ chưa chốt (xem lib/refundStatus.ts). */
  template?: ShopFileTemplate;
  exportedAt?: string | null;
  definitionVerified?: boolean;
}

export type RevenueBasis =
  | { kind: "hourly"; ratePerHour: number }
  | { kind: "nmv_estimate"; commissionRate: number; returnRate: number }
  | { kind: "nmv_final"; commissionRate: number; returnRate: number }
  // Điều khoản hợp tác (0191): gói ghép nhiều khoản phí. `state` chỉ có nghĩa khi gói có khoản tính theo NMV.
  | { kind: "terms"; label: string; returnRate?: number; state: "none" | "estimate" | "final"; mixedLegacy?: boolean };

export interface ContractRevenueRow {
  key: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  contract?: BrandContract;
  basis: RevenueBasis;
  /** Số ca đủ dữ liệu tiền / tổng ca tính tiền của hợp đồng trong tháng. */
  counted: number;
  total: number;
  /** Giờ lịch của các ca đã tính — chính là số giờ nhân với đơn giá ở hợp đồng thu theo giờ. */
  hours: number;
  committedHours: number;
  /** GMV các ca đã tính (không gồm ca loại khỏi báo cáo). */
  gmv: number;
  revenue: number;
  /** Doanh thu theo cách ước tính, để hiện chênh lệch khi đã có số chính thức. */
  revenueEstimate: number;
  hostPay: number;
  coHostPay: number;
  studioCost: number;
  adsCost: number;
  grossProfit: number;
  /** Bảng tính phí theo điều khoản hợp tác (0191) — vắng khi hợp đồng còn tính theo cấu hình cũ. */
  settlement?: Settlement;
}

/** Giờ + công của một người ở MỘT brand × sàn (để biết giờ của họ đến từ brand nào). */
export interface TalentBrandRow {
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  hostHours: number;
  coHostHours: number;
  hostPay: number;
  coHostPay: number;
  sessions: number;
}

/** Đối chiếu giờ của MỘT brand × sàn: giờ live của brand (cộng giờ tính lương từng ca) so với tổng giờ host / trợ live của mọi người. */
export interface HourCheckRow {
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  sessions: number;
  /** Σ giờ tính lương của các ca (giờ live thật, cộng OT / trừ off sớm). */
  brandHours: number;
  hostHours: number;
  coHostHours: number;
  /** brandHours − hostHours: phải bằng 0; khác 0 ⇒ ca chưa gán host hoặc đoạn đổi người bị hở. */
  hostGap: number;
  /** brandHours − coHostHours: giờ không có trợ live (không bắt buộc bằng 0). */
  coHostGap: number;
  sessionsNoHost: number;
  sessionsNoAssistant: number;
}

export const HOUR_TOLERANCE = 0.02;

export interface TalentPayRow {
  talentId: string;
  name: string;
  /** Vai chính (user chốt 23/10): ai có làm host trong tháng thì là host, dù cũng làm trợ live; còn lại là trợ live. */
  primaryRole: "host" | "co_host";
  byBrand: TalentBrandRow[];
  hostHours: number;
  coHostHours: number;
  hostPay: number;
  coHostPay: number;
  total: number;
  sessions: number;
  /** Có ca của người này chưa có rate ⇒ số tiền chưa đủ, không phải 0. */
  missingRate: boolean;
}

export interface MonthCloseSummary {
  revenue: number;
  talentPay: number;
  sessionCosts: number;
  grossProfit: number;
  counted: number;
  total: number;
}

/** Lãi gộp một ca (đã tính được), để vẽ lãi/lỗ theo ngày. Chưa gồm điều chỉnh chốt cả tháng (NMV chốt, phí tháng của điều khoản). */
export interface DailyPnlPoint {
  date: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  revenue: number;
  cost: number;
}

export interface MonthClose {
  month: string;
  /** Từng ca đã tính tiền, theo ngày của ca. */
  daily: DailyPnlPoint[];
  contracts: ContractRevenueRow[];
  /** Người có làm host trong tháng (giờ trợ live của họ nằm ở cột riêng cùng dòng). */
  hosts: TalentPayRow[];
  /** Đối chiếu giờ theo brand × sàn (xem HourCheckRow). */
  hourCheck: HourCheckRow[];
  /** Người chỉ làm trợ live trong tháng. */
  assistants: TalentPayRow[];
  summary: MonthCloseSummary;
  /** Ca thiếu rate/giá theo loại — những ca này KHÔNG cộng vào doanh thu/chi phí. */
  missing: { sessions: number; byKind: [PnlMissingInput, number][] };
  /** Ca đã qua giờ nhưng chưa có bằng chứng diễn ra — chưa vào tiền. */
  unconfirmed: LiveSession[];
  /** Ca nạp bù cùng tháng — không vào tiền (rate tháng đó không chuẩn). */
  backfillCount: number;
  /** Hợp đồng % NMV còn ở dạng ước tính + lý do (để ghi chú dưới bảng). */
  estimateNotes: string[];
  /** NMV chốt đang dựa trên Refund rate của mẫu file chưa xác nhận định nghĩa (xem lib/refundStatus.ts) — hiện cảnh báo vàng. */
  definitionWarnings: string[];
}

export interface MonthCloseInput {
  /** "YYYY-MM" */
  month: string;
  /** "YYYY-MM-DD" hôm nay (giờ VN) — quyết định đã qua ngày chốt hoàn/huỷ hay chưa. */
  today: string;
  sessions: LiveSession[];
  talents: Talent[];
  brands: Brand[];
  financeRecords: SessionFinance[];
  brandPlatformRates: BrandPlatformRate[];
  talentRateHistory: TalentRateHistoryEntry[];
  brandPlatformRateHistory: BrandPlatformRateHistoryEntry[];
  contracts: BrandContract[];
  commitments: BrandMonthlyCommitment[];
  /** Theo brandId; thiếu = chưa có file Seller Center của tháng. */
  shopRefunds: Record<string, ShopRefundMonth | undefined>;
  /** Điều khoản hợp tác (0191) + số nhập tháng để tính phí Ads/booking. Vắng = tính hoàn toàn theo cấu hình cũ. */
  termPeriods?: TermsPeriod[];
  monthFeeInputs?: MonthFeeInputs[];
  /**
   * Chi tiêu Ads cả tháng tự lấy từ Ads theo ngày (brand_ads_daily.actual_total), khoá "brandId|sàn" (05/12). Số gõ tay ở
   * monthFeeInputs thắng (ghi đè). Trước 05/12 phí quản lý Ads CHỈ đọc số gõ tay ⇒ CROCS T11 có 345,6M Ads mà 2% phí = 0.
   */
  adsSpendAuto?: Record<string, { total: number; days: number }>;
  /** % hoàn thật đã chốt gần nhất của từng brand (từ các tháng trước, file Shop Analytics) — dùng để ước tính NMV khi CRM chưa nhập % hoàn dự kiến. */
  priorReturnRates?: Record<string, number>;
}

/** % hoàn dùng để ước tính NMV: CRM nhập tay > % hoàn thật tháng gần nhất đã chốt của chính brand > mặc định. */
export function expectedReturnRate(crm: number | undefined, prior: number | undefined): { rate: number; source: "crm" | "prior" | "default" } {
  if (crm != null && crm > 0) return { rate: crm, source: "crm" };
  if (prior != null && prior >= 0) return { rate: prior, source: "prior" };
  return { rate: DEFAULT_RETURN_RATE_ESTIMATE, source: "default" };
}

/** % hoàn thật chốt gần nhất của từng brand: duyệt các tháng (mới → cũ), lấy tháng đầu tiên đã chốt. */
export function latestSettledReturnRates(
  months: string[],
  today: string,
  byMonth: Record<string, Record<string, ShopRefundMonth | undefined>>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of [...months].sort().reverse()) {
    for (const [brandId, shop] of Object.entries(byMonth[m] ?? {})) {
      if (out[brandId] != null) continue;
      const r = settledReturnRate(m, today, shop);
      if (r != null) out[brandId] = r;
    }
  }
  return out;
}

export const monthEndOf = monthEndIso;

/** Ngày đầu tiên được coi là đã chốt hoàn/huỷ của tháng (ngày cuối tháng + 15). */
export const nmvSettledFrom = settleFromIso;

export function shopRefundStatus(month: string, today: string, shop: ShopRefundMonth): RefundMonthStatus {
  return refundMonthStatus({ month, today, gmv: shop.gmv, refunds: shop.refunds, lastDate: shop.lastDate, template: shop.template ?? "unknown", exportedAt: shop.exportedAt, definitionVerified: shop.definitionVerified });
}

/** % hoàn thật của cả shop (0–100), hoặc undefined khi chưa chốt: chưa đủ ngày chờ, file chưa phủ hết tháng, mẫu file cũ/lạ hoặc GMV = 0. */
export function settledReturnRate(month: string, today: string, shop: ShopRefundMonth | undefined): number | undefined {
  if (!shop) return undefined;
  const st = shopRefundStatus(month, today, shop);
  return st.status === "final" ? st.rate ?? undefined : undefined;
}

export function buildMonthClose(input: MonthCloseInput): MonthClose {
  const { month, today } = input;
  const financeBySessionId: Record<string, SessionFinance> = {};
  for (const f of input.financeRecords) financeBySessionId[f.sessionId] = f;
  const talentById: Record<string, Talent> = {};
  for (const t of input.talents) talentById[t.id] = t;
  const brandById: Record<string, Brand> = {};
  for (const b of input.brands) brandById[b.id] = b;

  const periodMonth = `${month}-01`;
  const inMonth = (s: LiveSession) => s.date.startsWith(month);
  const pnlSessions = input.sessions.filter((s) => isPnlSession(s, { includeBackfill: false }) && inMonth(s));
  const rows: SessionPnl[] = pnlSessions.map((s) =>
    computeSessionPnl(s, financeBySessionId, talentById, brandById, input.brandPlatformRates, input.talentRateHistory, input.brandPlatformRateHistory, input.termPeriods ?? [])
  );

  // ---- doanh thu theo hợp đồng ----
  const byContract = new Map<string, ContractRevenueRow>();
  // Phần phụ của từng dòng hợp đồng khi điều khoản hợp tác (0191) tham gia: ca đã tính, giai đoạn điều khoản đã chạm tới.
  const termsSide = new Map<string, { inputs: SessionFeeInput[]; periodIds: Set<string>; legacySessions: number; committedGmv?: number }>();
  const daily: DailyPnlPoint[] = [];
  const estimateNotes: string[] = [];
  const definitionWarnings: string[] = [];
  for (const r of rows) {
    const s = r.session;
    const platform = platformOf(s);
    const contract = contractCovering(input.contracts, s.brandId, platform, periodMonth);
    const key = `${s.brandId}|${platform}|${contract?.id ?? "none"}`;
    let e = byContract.get(key);
    if (!e) {
      const commit = monthCommitmentOf(input.commitments, input.contracts, s.brandId, platform, periodMonth);
      e = {
        key,
        brandId: s.brandId,
        brandName: s.brandName,
        platform,
        contract,
        basis: r.isHourly
          ? { kind: "hourly", ratePerHour: 0 }
          : { kind: "nmv_estimate", commissionRate: r.agencyCommissionRate, returnRate: 0 },
        counted: 0,
        total: 0,
        hours: 0,
        committedHours: commit.hours,
        gmv: 0,
        revenue: 0,
        revenueEstimate: 0,
        hostPay: 0,
        coHostPay: 0,
        studioCost: 0,
        adsCost: 0,
        grossProfit: 0
      };
      byContract.set(key, e);
    }
    e.total += 1;
    if (r.missingInputs.length > 0) continue;
    e.counted += 1;
    let side = termsSide.get(key);
    if (!side) {
      side = { inputs: [], periodIds: new Set(), legacySessions: 0, committedGmv: monthCommitmentOf(input.commitments, input.contracts, s.brandId, platform, periodMonth).gmv };
      termsSide.set(key, side);
    }
    if (r.termsPeriod) {
      side.periodIds.add(r.termsPeriod.id);
      if (!r.excluded) {
        side.inputs.push(feeInputOf(s, input.brandPlatformRates.find((x) => x.brandId === s.brandId && x.platform === platform)?.returnRate ?? 0));
      }
    } else side.legacySessions += 1;
    e.hours += sessionDurationHours(s.startTime, s.endTime);
    const gmv = r.excluded ? 0 : s.actualGmv;
    e.gmv += gmv;
    e.revenueEstimate += r.grossAgencyRev;
    e.revenue += r.grossAgencyRev;
    e.hostPay += r.hostPayout;
    e.coHostPay += r.coHostPayout;
    e.studioCost += r.finance.studioCost;
    e.adsCost += sessionAdsCost(s);
    daily.push({ date: s.date, brandId: s.brandId, brandName: s.brandName, platform, revenue: r.grossAgencyRev, cost: r.hostPayout + r.coHostPayout + r.finance.studioCost + sessionAdsCost(s) });
  }

  const rateOf = (brandId: string, platform: ReportPlatform) =>
    input.brandPlatformRates.find((x) => x.brandId === brandId && x.platform === platform);

  // Vì sao hợp đồng NMV còn ở dạng ước tính — một chỗ cho cả đường cũ và đường điều khoản hợp tác.
  const pushRefundNotes = (e: ContractRevenueRow, expected: number, hasRefundFile: boolean) => {
    const sf = input.shopRefunds[e.brandId];
    const pName = profileOf(e.platform).label;
    if (!hasRefundFile) {
      estimateNotes.push(`${e.brandName} · ${pName}: chưa có file hoàn tiền của sàn nên giữ ước tính theo % hoàn dự kiến ${expected}%.`);
    } else if (today < nmvSettledFrom(month)) {
      estimateNotes.push(`${e.brandName} · ${pName}: sàn chốt hoàn/huỷ từ ${nmvSettledFrom(month)}, tới lúc đó dùng % hoàn dự kiến ${expected}%.`);
    } else if (!sf) {
      estimateNotes.push(`${e.brandName} · ${pName}: chưa có file Shop Analytics của tháng ở Dữ Liệu Gốc nên giữ ước tính (hoàn dự kiến ${expected}%).`);
    } else {
      const why = shopRefundStatus(month, today, sf).reasons.map((r) => REFUND_REASON_LABEL[r]).join("; ");
      estimateNotes.push(`${e.brandName} · ${pName}: giữ ước tính (hoàn dự kiến ${expected}%) vì ${why}.`);
    }
  };

  const pushReturnSourceNote = (e: ContractRevenueRow, exp: { rate: number; source: "crm" | "prior" | "default" }) => {
    const where = `${e.brandName} · ${profileOf(e.platform).label}`;
    if (exp.source === "prior") estimateNotes.push(`${where}: CRM chưa nhập % hoàn dự kiến nên NMV ước tính theo % hoàn thật tháng gần nhất đã chốt của brand (${fmtFixed(exp.rate, 1)}%).`);
    else if (exp.source === "default") estimateNotes.push(`${where}: CRM chưa nhập % hoàn dự kiến và chưa có tháng nào đã chốt nên NMV ước tính theo mặc định ${DEFAULT_RETURN_RATE_ESTIMATE}%.`);
  };

  for (const e of byContract.values()) {
    const rate = rateOf(e.brandId, e.platform);
    const side = termsSide.get(e.key);
    if (side && side.periodIds.size > 0) {
      // ---- Điều khoản hợp tác (0191) ----
      const termPeriods = input.termPeriods ?? [];
      const period = resolveTerms(termPeriods, e.brandId, e.platform, monthEndIso(month)) ?? termPeriods.filter((p) => side.periodIds.has(p.id)).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
      const terms = period.terms;
      const pct = feeOf(terms, "pct_nmv");
      const needsReturn = (!!pct && pct.basis === "nmv") || terms.gmvBonus?.basis === "nmv";
      const exp = expectedReturnRate(rate?.returnRate, input.priorReturnRates?.[e.brandId]);
      const expected = exp.rate;
      const hasRefundFile = profileOf(e.platform).dataRawTypes.includes("shop_analytics");
      const settled = needsReturn && hasRefundFile ? settledReturnRate(month, today, input.shopRefunds[e.brandId]) : undefined;
      const pure = side.legacySessions === 0 && side.periodIds.size === 1;
      const mi = input.monthFeeInputs?.find((x) => x.brandId === e.brandId && x.platform === e.platform && x.periodMonth === periodMonth);
      const auto = input.adsSpendAuto?.[`${e.brandId}|${e.platform}`];
      // Số gõ tay > 0 là ghi đè; 0/trống ⇒ dùng số tự lấy (lưu ô khác ở Kế Toán không vô tình ghi đè Ads bằng 0).
      const typed = mi?.adsSpend != null && mi.adsSpend > 0 ? mi.adsSpend : undefined;
      const adsSpend = typed ?? (auto && auto.days > 0 ? auto.total : undefined);
      const adsSpendSource = typed != null ? "số nhập tay ở Kế Toán" : auto && auto.days > 0 ? `tự lấy từ Ads theo ngày (${auto.days} ngày)` : undefined;
      const run = (returnRateOverride?: number) =>
        settleMonth(terms, { sessions: side.inputs, committedHours: e.committedHours, committedGmv: side.committedGmv, returnRateOverride, adsSpend, adsSpendSource, creatorsBooked: mi?.creatorsBooked, affiliateGmv: mi?.affiliateGmv });
      const settlement = run(pure && needsReturn ? settled ?? expected : undefined);
      // Tháng có một giai đoạn điều khoản và mọi ca theo đó ⇒ doanh thu = bảng tính. Tháng đổi điều khoản giữa chừng (hoặc còn ca
      // tính theo cấu hình cũ) ⇒ giữ doanh thu từng ca đã tính đúng điều khoản của nó + các khoản cả tháng của giai đoạn cuối tháng.
      e.revenue = pure ? settlement.total : e.revenue + settlement.monthAdjustments;
      e.revenueEstimate = pure ? (needsReturn ? run(expected).total : settlement.total) : e.revenue;
      e.settlement = settlement;
      const state = !needsReturn ? "none" : settled != null ? "final" : "estimate";
      e.basis = { kind: "terms", label: termsLabel(terms), returnRate: needsReturn ? settled ?? expected : undefined, state, mixedLegacy: side.legacySessions > 0 || side.periodIds.size > 1 };
      if (needsReturn && settled == null) {
        pushReturnSourceNote(e, exp);
        pushRefundNotes(e, expected, hasRefundFile);
      }
      if (settlement.missing.length > 0) estimateNotes.push(`${e.brandName} · ${profileOf(e.platform).label}: thiếu ${settlement.missing.join("; ")} để tính đủ phí tháng.`);
      if (settlement.owedHours > 0) estimateNotes.push(`${e.brandName} · ${profileOf(e.platform).label}: còn nợ ${fmtFixed(settlement.owedHours, 1)} giờ cam kết cần bù theo điều khoản.`);
      if (!pure) estimateNotes.push(`${e.brandName} · ${profileOf(e.platform).label}: tháng này có nhiều giai đoạn điều khoản hoặc ca tính theo cấu hình cũ — doanh thu từng ca theo giai đoạn của ca, các khoản cả tháng theo giai đoạn cuối tháng (${period.label || "điều khoản chính"}).`);
      e.grossProfit = e.revenue - e.hostPay - e.coHostPay - e.studioCost - e.adsCost;
      continue;
    }
    if (e.basis.kind === "hourly") {
      e.basis = { kind: "hourly", ratePerHour: rate?.ratePerHour ?? 0 };
    } else if (e.basis.kind !== "terms") {
      const exp = expectedReturnRate(rate?.returnRate, input.priorReturnRates?.[e.brandId]);
      const expected = exp.rate;
      const usesDefault = exp.source !== "crm";
      const commissionRate = e.basis.commissionRate;
      // Hoàn thật lấy từ file Shop Analytics: sàn nào không có loại file này (Shopee) thì luôn ước tính.
      const hasRefundFile = profileOf(e.platform).dataRawTypes.includes("shop_analytics");
      const settled = hasRefundFile ? settledReturnRate(month, today, input.shopRefunds[e.brandId]) : undefined;
      if (settled != null) {
        e.basis = { kind: "nmv_final", commissionRate, returnRate: settled };
        const st = shopRefundStatus(month, today, input.shopRefunds[e.brandId]!);
        if (st.definitionUnverified) {
          definitionWarnings.push(`${e.brandName} · ${profileOf(e.platform).label}: NMV chốt đang dựa trên Refund rate ${fmtFixed(settled, 1)}% từ file Shop Analytics mẫu mới. ${DEFINITION_WARNING}`);
        }
        // Tính lại từ GMV các ca đã tính: ca đã loại khỏi báo cáo đã có GMV 0 ở trên.
        e.revenue = (e.gmv * (1 - settled / 100) * commissionRate) / 100;
      } else {
        e.basis = { kind: "nmv_estimate", commissionRate, returnRate: expected };
        // CRM chưa nhập % hoàn dự kiến: ca đã tính tiền với hoàn 0% ⇒ tính lại theo mặc định để NMV không bị phình.
        if (usesDefault) {
          e.revenue = (e.gmv * (1 - expected / 100) * commissionRate) / 100;
          e.revenueEstimate = e.revenue;
          pushReturnSourceNote(e, exp);
        }
        pushRefundNotes(e, expected, hasRefundFile);
      }
    }
    e.grossProfit = e.revenue - e.hostPay - e.coHostPay - e.studioCost - e.adsCost;
  }

  const contracts = [...byContract.values()].sort(
    (a, b) => a.brandName.localeCompare(b.brandName) || a.platform.localeCompare(b.platform) || (a.contract?.contractCode ?? "").localeCompare(b.contract?.contractCode ?? "")
  );

  // ---- công theo người (mọi ca tính tiền, kể cả ca thiếu giá brand — công người không phụ thuộc giá brand) ----
  const byTalent = new Map<string, TalentPayRow>();
  for (const r of rows) {
    const platform = platformOf(r.session);
    const seen = new Set<string>();
    for (const p of r.payouts) {
      let t = byTalent.get(p.talentId);
      if (!t) {
        t = { talentId: p.talentId, name: p.name, primaryRole: "co_host", byBrand: [], hostHours: 0, coHostHours: 0, hostPay: 0, coHostPay: 0, total: 0, sessions: 0, missingRate: false };
        byTalent.set(p.talentId, t);
      }
      let b = t.byBrand.find((x) => x.brandId === r.session.brandId && x.platform === platform);
      if (!b) {
        b = { brandId: r.session.brandId, brandName: r.session.brandName, platform, hostHours: 0, coHostHours: 0, hostPay: 0, coHostPay: 0, sessions: 0 };
        t.byBrand.push(b);
      }
      if (p.role === "host") {
        t.hostHours += p.hours;
        t.hostPay += p.payout;
        b.hostHours += p.hours;
        b.hostPay += p.payout;
        t.primaryRole = "host";
      } else {
        t.coHostHours += p.hours;
        t.coHostPay += p.payout;
        b.coHostHours += p.hours;
        b.coHostPay += p.payout;
      }
      t.total += p.payout;
      if (!seen.has(p.talentId)) {
        seen.add(p.talentId);
        t.sessions += 1;
        b.sessions += 1;
      }
      if (p.missingRate) t.missingRate = true;
    }
  }
  const checks = new Map<string, HourCheckRow>();
  for (const r of rows) {
    const platform = platformOf(r.session);
    const k = `${r.session.brandId}|${platform}`;
    let c = checks.get(k);
    if (!c) {
      c = { brandId: r.session.brandId, brandName: r.session.brandName, platform, sessions: 0, brandHours: 0, hostHours: 0, coHostHours: 0, hostGap: 0, coHostGap: 0, sessionsNoHost: 0, sessionsNoAssistant: 0 };
      checks.set(k, c);
    }
    c.sessions += 1;
    c.brandHours += r.billableHours;
    const h = r.payouts.filter((p) => p.role === "host").reduce((a, p) => a + p.hours, 0);
    const a = r.payouts.filter((p) => p.role === "co_host").reduce((x, p) => x + p.hours, 0);
    c.hostHours += h;
    c.coHostHours += a;
    if (h <= 0) c.sessionsNoHost += 1;
    if (a <= 0) c.sessionsNoAssistant += 1;
  }
  const hourCheck = [...checks.values()].sort((a, b) => a.brandName.localeCompare(b.brandName) || a.platform.localeCompare(b.platform));
  for (const c of hourCheck) {
    c.hostGap = c.brandHours - c.hostHours;
    c.coHostGap = c.brandHours - c.coHostHours;
  }
  const people = [...byTalent.values()];
  for (const t of people) t.byBrand.sort((a, b) => a.brandName.localeCompare(b.brandName) || a.platform.localeCompare(b.platform));
  const order = (a: TalentPayRow, b: TalentPayRow) => Number(b.missingRate) - Number(a.missingRate) || b.total - a.total;
  const hosts = people.filter((t) => t.primaryRole === "host").sort(order);
  const assistants = people.filter((t) => t.primaryRole === "co_host").sort(order);

  const byKind = new Map<PnlMissingInput, number>();
  let missingSessions = 0;
  for (const r of rows) {
    if (r.missingInputs.length === 0) continue;
    missingSessions += 1;
    for (const m of r.missingInputs) byKind.set(m, (byKind.get(m) ?? 0) + 1);
  }

  const summary: MonthCloseSummary = contracts.reduce(
    (acc, c) => ({
      revenue: acc.revenue + c.revenue,
      talentPay: acc.talentPay + c.hostPay + c.coHostPay,
      sessionCosts: acc.sessionCosts + c.studioCost + c.adsCost,
      grossProfit: acc.grossProfit + c.grossProfit,
      counted: acc.counted + c.counted,
      total: acc.total + c.total
    }),
    { revenue: 0, talentPay: 0, sessionCosts: 0, grossProfit: 0, counted: 0, total: 0 }
  );

  return {
    month,
    daily,
    contracts,
    hosts,
    hourCheck,
    assistants,
    summary,
    missing: { sessions: missingSessions, byKind: [...byKind.entries()] },
    unconfirmed: input.sessions.filter((s) => inMonth(s) && !s.isBackfill && isUnconfirmedPast(s)).sort((a, b) => (a.date < b.date ? -1 : 1)),
    backfillCount: input.sessions.filter((s) => isPnlSession(s, { includeBackfill: true }) && s.isBackfill && inMonth(s)).length,
    estimateNotes,
    definitionWarnings
  };
}
