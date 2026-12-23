import type { AccountProfit } from "./opsProfit";
import type { PnlRow } from "./pnlDashboard";
import type { LiveSession } from "../types";
import { sessionDurationHours } from "./pnl";
import { isScheduleOnly, platformOf } from "./reportPlatform";

// CHI PHÍ QUẢN LÝ ACCOUNT (19/12, user — thay cách chia theo giờ của 08/12): mỗi account (brand × sàn) gánh MỘT khoản cố định mỗi
// tháng, đã gồm chi phí công ty (lương vận hành, quản lý, văn phòng…). Mốc được đưa theo account nên app đặt:
// một mức MẶC ĐỊNH cho mọi account + mức riêng cho account nào có số riêng. Tổng chi phí tháng = cộng phí các account đang chạy.
// Trong tháng, phí của account chia theo GIỜ LỊCH của chính account đó ⇒ đủ tháng cộng lại đúng bằng phí. Mức "Hoà vốn" ở MỌI màn
// = công host + trợ + phần phí này (giữ tên Hoà vốn, user 08/12). Số ước tính, không phải sổ kế toán.

/** Khoá mức mặc định trong `items`. Các khoá khác = khoá account `brandId|sàn`. */
export const DEFAULT_FEE_KEY = "*";

export interface CostItem {
  label: string;
  amount: number;
  /** `*` = mặc định mọi account; `brandId|sàn` = riêng account đó. Vắng = bản cũ (danh sách khoản chi phí công ty, trước 19/12). */
  key?: string;
}

export interface CostEstimate {
  /** YYYY-MM: áp dụng từ tháng này. */
  effectiveMonth: string;
  items: CostItem[];
}

export interface AccountOverhead {
  /** Phí quản lý cả tháng của account. */
  fee: number;
  /** Giờ live của account trong tháng dùng để chia. */
  hours: number;
  perHour: number;
  /** true = account có mức riêng; false = ăn mức mặc định. */
  custom: boolean;
}

export interface MonthOverhead {
  /** Tổng phí các account đang chạy trong tháng. */
  total: number;
  defaultFee: number;
  /** Theo khoá account `brandId|sàn`. */
  accounts: Map<string, AccountOverhead>;
}

export const estimateTotal = (e: CostEstimate | undefined) => (e ? e.items.reduce((t, i) => t + (i.amount || 0), 0) : 0);

/** Bản mới nhất không sau tháng đang xem; tháng trước bản đầu tiên thì dùng bản đầu tiên. */
export function estimateOf(list: readonly CostEstimate[], month: string): CostEstimate | undefined {
  const sorted = [...list].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));
  return [...sorted].reverse().find((e) => e.effectiveMonth <= month) ?? sorted[0];
}

/** Bản theo account (có khoá) hay bản cũ (danh sách khoản, không khoá). */
export const isAccountFees = (e: CostEstimate | undefined) => !!e && e.items.some((i) => i.key != null);

const accountKey = (s: LiveSession) => `${s.brandId}|${platformOf(s)}`;
const counts = (s: LiveSession) => s.status !== "Cancelled" && !s.isBackfill && !isScheduleOnly(s);

/** Giờ lịch của từng account trong tháng: mọi ca trừ ca huỷ, ca nạp bù và sàn chỉ có lịch (Website). */
export function accountLiveHours(sessions: readonly LiveSession[], month: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) if (s.date.startsWith(month) && counts(s)) out.set(accountKey(s), (out.get(accountKey(s)) ?? 0) + sessionDurationHours(s.startTime, s.endTime));
  return out;
}

/** Giờ live của cả công ty trong tháng (cộng mọi account). */
export const monthLiveHours = (sessions: readonly LiveSession[], month: string) => [...accountLiveHours(sessions, month).values()].reduce((t, h) => t + h, 0);

const monthBefore = (month: string) => {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1));
  return d.toISOString().slice(0, 7);
};

/**
 * MỘT luật cho P&L, Bảng Vận Hành, Điều Phối. Account đang chạy = có ít nhất một ca (không huỷ, không nạp bù, không Website) trong tháng.
 * Phí = mức riêng của account, không có thì mức mặc định. Bản cũ (danh sách khoản) ⇒ tổng chia ĐỀU cho các account đang chạy.
 * Account xếp lịch chưa đủ (dưới 70% giờ tháng trước của chính nó) chia theo giờ tháng trước — không thì đầu kỳ vài ca gánh cả phí tháng.
 */
export function monthOverheads(sessions: readonly LiveSession[], list: readonly CostEstimate[], months: readonly string[]): Map<string, MonthOverhead> {
  const out = new Map<string, MonthOverhead>();
  for (const month of months) {
    const est = estimateOf(list, month);
    if (!est) continue;
    const own = accountLiveHours(sessions, month);
    if (own.size === 0) continue;
    const prev = accountLiveHours(sessions, monthBefore(month));
    const byKey = new Map(est.items.filter((i) => i.key != null && i.amount > 0).map((i) => [i.key!, i.amount]));
    const defaultFee = isAccountFees(est) ? byKey.get(DEFAULT_FEE_KEY) ?? 0 : estimateTotal(est) / own.size;
    const accounts = new Map<string, AccountOverhead>();
    for (const [key, h] of own) {
      const custom = byKey.has(key);
      const fee = custom ? byKey.get(key)! : defaultFee;
      const p = prev.get(key) ?? 0;
      const hours = h < p * 0.7 ? p : h;
      if (fee > 0 && hours > 0) accounts.set(key, { fee, hours, perHour: fee / hours, custom });
    }
    const total = [...accounts.values()].reduce((t, a) => t + a.fee, 0);
    if (total > 0) out.set(month, { total, defaultFee, accounts });
  }
  return out;
}

/** Phần phí quản lý mỗi giờ của một account trong tháng; 0 = chưa nhập / account không chạy tháng đó. */
export const accountPerHour = (overheads: Map<string, MonthOverhead> | undefined, month: string, key: string) => overheads?.get(month)?.accounts.get(key)?.perHour ?? 0;

/** Phần phí quản lý mà các ca này gánh = giờ LỊCH ca × phí/giờ của account (ca huỷ không gánh). */
export function overheadOn(rows: readonly Pick<PnlRow, "state" | "date" | "start" | "end" | "key">[], overheads: Map<string, MonthOverhead> | undefined): number {
  if (!overheads) return 0;
  return rows.reduce((t, r) => (r.state === "cancelled" ? t : t + sessionDurationHours(r.start, r.end) * accountPerHour(overheads, r.date.slice(0, 7), r.key)), 0);
}

/**
 * GMV/giờ một ca phải đạt: công của CHÍNH cặp host + trợ ca đó (mỗi giờ) + phí quản lý/giờ của account, ÷ doanh thu trên 1 đồng GMV.
 * `perHour` = 0 ⇒ chỉ hoà vốn công. Chỉ account % NMV (thu theo giờ thì GMV không đổi doanh thu). Không dùng công trung bình
 * account: user 08/12 — "tuỳ theo cặp host trợ mà".
 */
export function rowNeed(r: Pick<PnlRow, "hours" | "host" | "coHost">, a: AccountProfit | undefined, perHour = 0): number | undefined {
  const cost = r.host + r.coHost;
  if (!a || a.model !== "nmv" || a.revPerGmv <= 0 || r.hours <= 0 || cost <= 0) return undefined;
  return (cost / r.hours + perHour) / a.revPerGmv;
}

/**
 * Lãi của một ca sau phần phí quản lý account. Âm = CA LỖ (dưới hoà vốn): MỘT luật cho đếm, tô màu, sắp xếp ca (user 08/12). Chưa nhập
 * chi phí ⇒ bằng lãi gộp. Số tổng "Lãi", "Biên", "Dự báo" vẫn là lãi gộp.
 */
export const netProfit = (r: PnlRow, overheads: Map<string, MonthOverhead> | undefined) => r.profit - overheadOn([r], overheads);
