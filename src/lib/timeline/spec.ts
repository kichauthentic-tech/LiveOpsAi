import type { AnalyticsTab } from "../routes";
import type { OrderGroup } from "./orderDays";
import type { LaneKey, NumKey, SegKey } from "./types";

// Mỗi sàn có gì để vẽ lên Analytics: cột chia theo kênh nào, làn số nào, nguồn nào, gọi tên ra sao. Màn và biểu đồ chỉ đọc bản
// khai này (hồ sơ sàn `profileOf(...).monthTimeline`), không tự hỏi đang ở sàn nào. Hai sàn KHÔNG dùng chung khung: khai theo đúng số sàn đó có.

export type SourceKey = "shop" | "promo" | "voucher" | "ads" | "stock" | "flash" | "campaign" | "orders" | "fees" | "traffic" | "customers" | "mix" | "promoDays" | "kol";

export interface Part { key: string; label: string; color: string }
export interface NumLane {
  key: NumKey;
  label: string;
  sub: string;
  /** Tên trong dải ngày và nhận xét. */
  short: string;
  unit: "pct" | "money" | "count";
  color: string;
  /** Cột chồng: các phần đọc ở `TimelineDay.stacks[key]`, tên phần hiện ngay dưới tên làn. */
  parts?: Part[];
  /** Vẽ ngay dưới cột doanh số, trước các làn chương trình. */
  top?: boolean;
  /** Tụt bao nhiêu (so với doanh số ngày) mới đáng một nhận xét. Mặc định 15%. */
  alert?: number;
  /** Chỉ vẽ khi kỳ có số (file không bắt buộc). */
  optional?: boolean;
}
export interface SourceSpec {
  key: SourceKey;
  /** Tên ngắn, dùng ở dòng "còn thiếu". */
  short: string;
  /** Sàn chỉ giữ chừng này ngày: tháng cũ hơn không lấy lại được nữa. */
  keepDays?: number;
  /** Những tab dùng file này; bỏ trống = chỉ tab Toàn cảnh; [] = chỉ bảng Đơn từng ngày. */
  tabs?: AnalyticsTab[];
}
/** Tên chỉ số theo sàn (lib/metricGlossary.ts): Shopee không gọi là GMV. */
export interface Words { gmv: string; live: string; visit: string }
export interface TimelineSpec {
  loader: "tiktok" | "shopee";
  words: Words;
  /** Phần của cột doanh số, từ dưới lên. Cộng lại đúng bằng doanh số ngày. */
  segments: { key: SegKey; label: string; color: string }[];
  numLanes: NumLane[];
  sources: SourceSpec[];
  laneLabels?: Partial<Record<LaneKey, string>>;
  /** Nhận xét tách doanh số ra lượt nhấp × chuyển đổi × giá trị đơn, và chỉ ra kênh hụt / tăng nhiều nhất. */
  drivers?: boolean;
  /** Có nút "Đơn từng ngày" trên tab Toàn cảnh, và những nguồn bảng đó cần. */
  orderDays?: SourceKey[];
  /** Tên nhóm của bảng đó khi sàn gọi khác. */
  groupLabels?: Partial<Record<OrderGroup, string>>;
}

// Từ file đơn hàng, giống nhau ở hai sàn.
const ORDER_LANES: NumLane[] = [
  { key: "placed", label: "Đơn đặt", sub: "mỗi ngày", short: "Đơn đặt", unit: "count", color: "var(--tl-rest)", alert: 1, optional: true, parts: [{ key: "x", label: "Đã huỷ", color: "var(--danger)" }, { key: "kept", label: "Giữ lại", color: "var(--tl-rest)" }] },
  { key: "paidPerOrder", label: "Khách trả", sub: "triệu mỗi đơn", short: "Khách trả mỗi đơn", unit: "money", color: "var(--tl-gift)", alert: 1, optional: true }
];

export const TIKTOK_TIMELINE: TimelineSpec = {
  loader: "tiktok",
  words: { gmv: "GMV", live: "LIVE GMV", visit: "khách vào shop" },
  segments: [
    { key: "live", label: "Brand Live", color: "var(--accent)" },
    { key: "creatorLive", label: "Creator Live", color: "var(--tl-combo)" },
    { key: "affVideo", label: "Video Affiliate", color: "var(--tl-gift)" },
    { key: "shopVideo", label: "Video shop", color: "var(--tl-flash)" },
    { key: "card", label: "Product card", color: "var(--tl-card)" },
    { key: "other", label: "Kênh khác", color: "var(--tl-rest)" }
  ],
  numLanes: [
    { key: "platformPct", label: "Voucher sàn", sub: "% TikTok trả thêm", short: "TikTok trả thêm", unit: "pct", color: "var(--tl-voucher)" },
    { key: "ads", label: "Ads", sub: "triệu mỗi ngày", short: "Ads", unit: "money", color: "var(--tl-price)" },
    ...ORDER_LANES
  ],
  sources: [
    { key: "shop", short: "Total GMV" },
    { key: "promo", short: "khuyến mãi" },
    { key: "ads", short: "Ads" },
    { key: "stock", short: "tồn kho", keepDays: 30 },
    { key: "campaign", short: "campaign sàn" },
    { key: "orders", short: "đơn hàng", tabs: ["orders"] },
    { key: "fees", short: "phí sàn", tabs: ["orders"] },
    { key: "traffic", short: "nguồn khách", keepDays: 60, tabs: ["traffic"] },
    { key: "customers", short: "khách hàng", keepDays: 92, tabs: ["customers"] },
    { key: "promoDays", short: "đơn từng ngày của khuyến mãi", keepDays: 90, tabs: [] }
  ],
  orderDays: ["shop", "orders", "ads", "promoDays"]
};

const ADS_PARTS: Part[] = [
  { key: "product", label: "Sản phẩm", color: "var(--tl-price)" },
  { key: "shop", label: "Shop+", color: "var(--tl-flash)" },
  { key: "live", label: "Livestream", color: "var(--accent)" }
];

/** Shopee: Product card là kênh chính và có nguồn khách theo ngày; KOL bán nhiều nên tách riêng; Ads chia ba loại; không có lịch sử kho. */
export const SHOPEE_TIMELINE: TimelineSpec = {
  loader: "shopee",
  words: { gmv: "Doanh số", live: "Sales live", visit: "lượt vào shop" },
  drivers: true,
  segments: [
    { key: "card", label: "Product card", color: "var(--tl-card)" },
    { key: "live", label: "Live shop", color: "var(--accent)" },
    { key: "kolLive", label: "Live KOL", color: "var(--tl-combo)" },
    { key: "video", label: "Video", color: "var(--tl-rest)" }
  ],
  numLanes: [
    {
      key: "clicks", label: "Lượt nhấp", sub: "vào sản phẩm", short: "Lượt nhấp", unit: "count", color: "var(--tl-rest)", top: true,
      parts: [
        { key: "search", label: "Tìm kiếm", color: "var(--tl-price)" },
        { key: "recommend", label: "Gợi ý", color: "var(--tl-combo)" },
        { key: "shop", label: "Trang shop", color: "var(--tl-voucher)" },
        { key: "live", label: "Live shop", color: "var(--accent)" },
        { key: "kol", label: "KOL", color: "var(--tl-gift)" },
        { key: "rest", label: "Khác", color: "var(--tl-rest)" }
      ]
    },
    { key: "conv", label: "Chuyển đổi", sub: "đơn trên lượt nhấp, %", short: "Chuyển đổi", unit: "pct", color: "var(--tl-gift)", top: true },
    { key: "ads", label: "Chi Ads", sub: "triệu mỗi ngày", short: "Chi Ads", unit: "money", color: "var(--tl-note)", top: true, alert: 0.03, parts: ADS_PARTS },
    { key: "adsSales", label: "Bán qua Ads", sub: "triệu mỗi ngày", short: "Bán qua Ads", unit: "money", color: "var(--tl-note)", top: true, alert: 1, parts: ADS_PARTS },
    { key: "flash", label: "Flash Sale", sub: "triệu mỗi ngày", short: "Flash Sale", unit: "money", color: "var(--tl-flash)", top: true, alert: 1 },
    { key: "voucherPct", label: "Tiền voucher", sub: "% doanh số", short: "Tiền voucher", unit: "pct", color: "var(--tl-voucher)" },
    ...ORDER_LANES
  ],
  laneLabels: { voucher: "Voucher", combo: "Combo", gift: "Quà mua kèm", flash: "Khung Flash" },
  sources: [
    { key: "shop", short: "doanh số", tabs: ["overview", "traffic", "customers"] },
    { key: "ads", short: "Ads" },
    { key: "flash", short: "Flash Sale" },
    { key: "promo", short: "giảm giá, combo, quà" },
    { key: "voucher", short: "voucher" },
    { key: "campaign", short: "campaign sàn" },
    { key: "orders", short: "đơn hàng", tabs: ["orders"] },
    { key: "mix", short: "Sales Composition", tabs: ["customers"] },
    { key: "kol", short: "đơn affiliate", tabs: [] },
    { key: "promoDays", short: "đơn từng ngày của khuyến mãi", tabs: [] }
  ],
  orderDays: ["shop", "promo", "voucher", "flash", "kol", "promoDays"],
  groupLabels: { creator: "KOL", gift: "Quà và mua kèm" }
};
