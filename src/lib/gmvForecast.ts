import { ddayPosition, getCampaignDayInfo } from "./campaignDays";
import type { SchedulePlatform } from "./reportPlatform";

// DỰ BÁO GMV CÁC CA CHƯA LIVE (23/12): GMV/giờ nền gần đây × hệ số loại ngày của chính kênh. Trước đó P&L lấy trung bình 30 ngày
// thẳng, nên sau đợt ngày đôi thì ca ngày thường bị đoán cao.
// Thử lại T8–T11 (CROCS, VERA × 2 sàn; hệ số chỉ học từ tháng trước ngày cắt), sai số phần còn lại của tháng, cũ → mới:
// ngày 10: 34% → 28% · ngày 16: 31% → 21% · ngày 23: 29% → 21% · ngày 27: 48% → 30%.

export type SaleDay = "normal" | "pre" | "double" | "mid" | "pay";
const SALE_DAYS: SaleDay[] = ["pre", "double", "mid", "pay"];

/** Loại ngày để dự báo. 30–31/12 và 1/1 tính ngày thường: chưa có đợt 1.1 nào trong dữ liệu để học hệ số. */
export function saleDayOf(date: string, platform: SchedulePlatform): SaleDay {
  const info = getCampaignDayInfo(date, platform);
  if (!info) return "normal";
  if (info.type === "midmonth") return "mid";
  if (info.type === "payday") return "pay";
  const md = date.slice(5);
  if (md === "12-30" || md === "12-31" || md === "01-01") return "normal";
  return ddayPosition(date, platform) === 2 ? "double" : "pre";
}

export interface GmvPoint {
  key: string;
  date: string;
  platform: SchedulePlatform;
  hours: number;
  gmv: number;
}
export interface GmvModel {
  /** GMV/giờ của ngày thường, theo mức gần đây. */
  level: number;
  factor: Record<SaleDay, number>;
}

/** Giờ "ngày thường giả định" kéo hệ số về 1 khi kênh có ít giờ ở loại ngày đó. */
const SHRINK_HOURS = 20;
const LONG_DAYS = 30;
const SHORT_DAYS = 14;

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const perHour = (ps: GmvPoint[]) => {
  const h = ps.reduce((t, p) => t + p.hours, 0);
  return h > 0 ? ps.reduce((t, p) => t + p.gmv, 0) / h : 0;
};

export class GmvForecaster {
  private byKey = new Map<string, GmvPoint[]>();
  private cache = new Map<string, GmvModel | null>();

  constructor(points: GmvPoint[]) {
    for (const p of points) {
      if (!(p.hours > 0)) continue;
      const l = this.byKey.get(p.key);
      if (l) l.push(p);
      else this.byKey.set(p.key, [p]);
    }
  }

  /** Mô hình của kênh nhìn từ ngày `cut` — chỉ dùng ca TRƯỚC ngày đó. null = 30 ngày gần nhất không có ca. */
  model(key: string, cut: string): GmvModel | null {
    const id = `${key}@${cut}`;
    const hit = this.cache.get(id);
    if (hit !== undefined) return hit;
    const all = this.byKey.get(key) ?? [];
    const factor: Record<SaleDay, number> = { normal: 1, pre: 1, double: 1, mid: 1, pay: 1 };
    const past = all.filter((p) => p.date.slice(0, 7) < cut.slice(0, 7));
    const months = [...new Set(past.map((p) => p.date.slice(0, 7)))];
    for (const t of SALE_DAYS) {
      let sum = 0;
      let hours = 0;
      for (const m of months) {
        const mine = past.filter((p) => p.date.startsWith(m));
        const base = perHour(mine.filter((p) => saleDayOf(p.date, p.platform) === "normal"));
        const sale = mine.filter((p) => saleDayOf(p.date, p.platform) === t);
        const v = perHour(sale);
        if (base <= 0 || v <= 0) continue;
        const h = sale.reduce((s, p) => s + p.hours, 0);
        sum += h * Math.log(v / base);
        hours += h;
      }
      factor[t] = Math.exp(sum / (hours + SHRINK_HOURS));
    }
    const level = (days: number) => {
      const from = addDays(cut, -days);
      const w = all.filter((p) => p.date >= from && p.date < cut);
      const h = w.reduce((s, p) => s + p.hours * factor[saleDayOf(p.date, p.platform)], 0);
      return h > 0 ? w.reduce((s, p) => s + p.gmv, 0) / h : null;
    };
    const long = level(LONG_DAYS);
    const out = long == null ? null : { level: Math.sqrt(long * (level(SHORT_DAYS) ?? long)), factor };
    this.cache.set(id, out);
    return out;
  }

  /**
   * Thử lại mô hình ở đúng ngày-trong-tháng của `today` cho các tháng đã xong: thực tế ÷ dự báo của phần còn lại, theo tháng.
   * Dùng làm khoảng dự báo. Tháng thiếu ca trước ngày cắt hoặc không còn ca sau ngày cắt thì bỏ.
   */
  backtest(key: string, today: string, months = 6): Map<string, number> {
    const all = this.byKey.get(key) ?? [];
    const past = [...new Set(all.map((p) => p.date.slice(0, 7)))].filter((m) => m < today.slice(0, 7)).sort().slice(-months);
    const out = new Map<string, number>();
    for (const m of past) {
      const cut = `${m}${today.slice(7)}`;
      const rest = all.filter((p) => p.date.startsWith(m) && p.date >= cut);
      const md = this.model(key, cut);
      const pred = md ? rest.reduce((t, p) => t + md.level * md.factor[saleDayOf(p.date, p.platform)] * p.hours, 0) : 0;
      if (pred > 0) out.set(m, rest.reduce((t, p) => t + p.gmv, 0) / pred);
    }
    return out;
  }
}
