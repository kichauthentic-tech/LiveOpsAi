import type { DataRawColumn } from "../../types";

// Ba file TikTok nhận từ 25/12: Video Performance List, Transaction Analysis — Creator List, Product Card Traffic Stats.
// Trả lời "GMV ngoài livestream do video nào, creator nào, và khách rơi ở đâu trên Product card". Hàm thuần, không đụng DB.
// Tên cột theo ngôn ngữ Seller Center ⇒ tìm theo tên trước, không thấy thì theo vị trí (hai bản cùng số cột, cùng thứ tự).
// KHÔNG đọc cột hoa hồng của Creator List: số này không trình brand.

type Row = Record<string, unknown>;
export type TikTokContentType = "tiktok_video_performance" | "transaction_analysis_creator_list" | "product_card_traffic_stats";

/** Số trần ("2815476"), số kiểu Việt ("7.285.327₫") hoặc phần trăm ("3.83%"). Dấu chấm/phẩy theo sau là đúng 3 chữ số = phân cách nghìn. */
export function readNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v ?? "").replace(/[₫%\s]/g, "");
  const n = Number(/^-?\d{1,3}(?:[.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, "") : s.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

interface ColDef { re: RegExp; at: number }
const VIDEO_COLS = {
  creator: { re: /^Creator name$/i, at: 0 }, title: { re: /^Video Info$/i, at: 2 }, id: { re: /^Video ID$/i, at: 3 }, time: { re: /^Time$/i, at: 4 },
  views: { re: /^Video views$/i, at: 8 }, toLive: { re: /^Video-to-LIVE clicks$/i, at: 13 }, clicks: { re: /^Product Clicks$/i, at: 15 },
  orders: { re: /^Attributed SKU orders$/i, at: 17 }, gmv: { re: /^Video-attributed GMV/i, at: 23 }
} satisfies Record<string, ColDef>;
const CREATOR_COLS = {
  name: { re: /^(?:Tên nhà sáng tạo|Creator name)$/i, at: 0 }, gmv: { re: /^(?:GMV nhờ nhà sáng tạo|Creator-attributed GMV)$/i, at: 1 },
  live: { re: /^(?:GMV nhờ buổi LIVE của nhà sáng tạo|Creator LIVE-attributed GMV)$/i, at: 2 }, video: { re: /^(?:GMV đến từ video liên kết|Affiliate video-attributed GMV)$/i, at: 3 },
  refunds: { re: /^(?:Hoàn tiền|Refunds)$/i, at: 4 }, orders: { re: /^(?:Đơn hàng đã ghi nhận|Attributed orders)$/i, at: 5 },
  card: { re: /^(?:GMV nhờ thẻ sản phẩm liên kết|Affiliate product card-attributed GMV)$/i, at: 9 }
} satisfies Record<string, ColDef>;
const CARD_COLS = {
  date: { re: /^(?:Time|Thời gian)$/i, at: 0 }, views: { re: /^Views$/i, at: 1 }, viewers: { re: /^Viewers$/i, at: 2 }, clickers: { re: /^Unique Clicks$/i, at: 3 },
  cartUsers: { re: /^Add To Cart User$/i, at: 6 }, buyers: { re: /^Customers$/i, at: 7 }, orders: { re: /^Attributed SKU orders$/i, at: 8 }, gmv: { re: /^Product card-attributed GMV/i, at: 9 }
} satisfies Record<string, ColDef>;

export const CONTENT_WIDTH: Record<TikTokContentType, number> = { tiktok_video_performance: 32, transaction_analysis_creator_list: 22, product_card_traffic_stats: 16 };

function reader<K extends string>(columns: DataRawColumn[], defs: Record<K, ColDef>, width: number) {
  const key = {} as Record<K, string | undefined>;
  for (const k of Object.keys(defs) as K[]) key[k] = columns.find((c) => defs[k].re.test(c.label.trim()))?.key ?? (columns.length === width ? columns[defs[k].at]?.key : undefined);
  const missing = (Object.keys(defs) as K[]).filter((k) => !key[k]);
  return { missing, raw: (r: Row, k: K) => (key[k] ? r[key[k]!] : null), n: (r: Row, k: K) => (key[k] ? readNum(r[key[k]!]) : 0) };
}

/** Kỳ của file, đã cắt về trong tháng. `spansBeyondMonth` ⇒ số trong file không phải của riêng tháng. */
export interface ContentPeriod { periodStart: string; periodEnd: string; spansBeyondMonth: boolean }

// ---------- video ----------
export interface VideoItem { title: string; creator: string; postedAt: string; views: number; clicks: number; orders: number; gmv: number }
export interface VideoSlice extends ContentPeriod {
  videos: number;
  /** Video có đơn. */
  selling: number;
  views: number;
  clicks: number;
  orders: number;
  gmv: number;
  /** Lượt bấm từ video vào phòng live. */
  toLive: number;
  /** Phần GMV của 3 video đứng đầu (%). */
  top3Share: number | null;
  top: VideoItem[];
  /** Nhiều người bấm vào sản phẩm mà không có đơn nào. */
  stuck: VideoItem[];
}

const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
/** Kỳ vọng từ 3 đơn mà ra 0 thì xác suất do may rủi dưới 5% (Poisson: e^-3). */
const STUCK_MIN_EXPECTED = 3;

export function buildVideoSlice(columns: DataRawColumn[], rows: Row[], period: ContentPeriod): VideoSlice | null {
  const c = reader(columns, VIDEO_COLS, CONTENT_WIDTH.tiktok_video_performance);
  if (c.missing.length) return null;
  // Một video có thể xuất hiện ở nhiều dòng khi file gộp nhiều lần xuất ⇒ giữ dòng có lượt xem cao nhất.
  const byId = new Map<string, VideoItem & { toLive: number }>();
  for (const r of rows) {
    const id = text(c.raw(r, "id"));
    if (!id) continue;
    const v = { title: text(c.raw(r, "title")).replace(/\s*#\S+/g, "").replace(/\s+/g, " ").trim() || text(c.raw(r, "title")).slice(0, 80) || id, creator: text(c.raw(r, "creator")), postedAt: text(c.raw(r, "time")).slice(0, 10).replace(/\//g, "-"), views: c.n(r, "views"), clicks: c.n(r, "clicks"), orders: c.n(r, "orders"), gmv: c.n(r, "gmv"), toLive: c.n(r, "toLive") };
    if ((byId.get(id)?.views ?? -1) < v.views) byId.set(id, v);
  }
  const all = [...byId.values()];
  if (!all.length) return null;
  const sum = (f: (v: (typeof all)[number]) => number) => all.reduce((a, v) => a + f(v), 0);
  const [clicks, orders, gmv] = [sum((v) => v.clicks), sum((v) => v.orders), sum((v) => v.gmv)];
  const lite = ({ toLive: _toLive, ...v }: (typeof all)[number]): VideoItem => v;
  const ranked = all.filter((v) => v.gmv > 0).sort((a, b) => b.gmv - a.gmv);
  const rate = clicks > 0 ? orders / clicks : 0;
  return {
    videos: all.length, selling: all.filter((v) => v.orders > 0).length, views: sum((v) => v.views), clicks, orders, gmv, toLive: sum((v) => v.toLive),
    top3Share: share(ranked.slice(0, 3).reduce((a, v) => a + v.gmv, 0), gmv),
    top: ranked.slice(0, 6).map(lite),
    stuck: all.filter((v) => v.orders === 0 && v.clicks * rate >= STUCK_MIN_EXPECTED).sort((a, b) => b.clicks - a.clicks).slice(0, 4).map(lite),
    ...period
  };
}

// ---------- creator ----------
export interface CreatorItem { name: string; gmv: number; live: number; video: number; card: number; orders: number; refunds: number }
export interface CreatorSlice extends ContentPeriod {
  creators: number;
  selling: number;
  gmv: number;
  live: number;
  video: number;
  card: number;
  orders: number;
  refunds: number;
  top3Share: number | null;
  top: CreatorItem[];
}

export function buildCreatorSlice(columns: DataRawColumn[], rows: Row[], period: ContentPeriod): CreatorSlice | null {
  const c = reader(columns, CREATOR_COLS, CONTENT_WIDTH.transaction_analysis_creator_list);
  if (c.missing.length) return null;
  const all: CreatorItem[] = rows.filter((r) => text(c.raw(r, "name"))).map((r) => ({ name: text(c.raw(r, "name")), gmv: c.n(r, "gmv"), live: c.n(r, "live"), video: c.n(r, "video"), card: c.n(r, "card"), orders: c.n(r, "orders"), refunds: c.n(r, "refunds") }));
  if (!all.length) return null;
  const sum = (k: Exclude<keyof CreatorItem, "name">) => all.reduce((a, x) => a + x[k], 0);
  const ranked = all.filter((x) => x.gmv > 0).sort((a, b) => b.gmv - a.gmv);
  return {
    creators: all.length, selling: ranked.length, gmv: sum("gmv"), live: sum("live"), video: sum("video"), card: sum("card"), orders: sum("orders"), refunds: sum("refunds"),
    top3Share: share(ranked.slice(0, 3).reduce((a, x) => a + x.gmv, 0), sum("gmv")),
    top: ranked.slice(0, 8), ...period
  };
}

// ---------- Product card ----------
/** Người xem / bấm / thêm giỏ / mua đếm theo TỪNG NGÀY: cộng ngày thì một người vào hai ngày tính hai lần, đủ để xem tỷ lệ giữa các bước. */
export interface CardDay { date: string; viewers: number; clickers: number; cartUsers: number; buyers: number; orders: number; gmv: number }
export interface CardSlice extends ContentPeriod { days: CardDay[] }

export function buildCardSlice(columns: DataRawColumn[], rows: Row[], period: ContentPeriod): CardSlice | null {
  const c = reader(columns, CARD_COLS, CONTENT_WIDTH.product_card_traffic_stats);
  if (c.missing.length) return null;
  const days = rows
    .map((r) => ({ date: text(c.raw(r, "date")).slice(0, 10).replace(/\//g, "-"), viewers: c.n(r, "viewers"), clickers: c.n(r, "clickers"), cartUsers: c.n(r, "cartUsers"), buyers: c.n(r, "buyers"), orders: c.n(r, "orders"), gmv: c.n(r, "gmv") }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  // File có dòng theo ngày ⇒ lấy đúng ngày trong tháng dù file phủ rộng hơn.
  const inMonth = days.filter((d) => d.date >= period.periodStart && d.date <= period.periodEnd);
  return inMonth.length ? { days: inMonth, ...period, spansBeyondMonth: false } : null;
}

export interface CardSteps { viewers: number; clickers: number; cartUsers: number; buyers: number; orders: number; gmv: number }
export function cardSteps(s: CardSlice | null | undefined): CardSteps | null {
  if (!s?.days.length) return null;
  const sum = (k: keyof CardSteps) => s.days.reduce((a, d) => a + d[k], 0);
  return { viewers: sum("viewers"), clickers: sum("clickers"), cartUsers: sum("cartUsers"), buyers: sum("buyers"), orders: sum("orders"), gmv: sum("gmv") };
}
