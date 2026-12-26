import type { LaneKey, NumKey, SegKey } from "./types";

// Mỗi sàn có gì để vẽ lên Toàn Cảnh Tháng: cột chia theo kênh nào, làn số nào, nguồn nào, gọi tên ra sao. Màn và biểu đồ chỉ đọc bản
// khai này (hồ sơ sàn `profileOf(...).monthTimeline`), không tự hỏi đang ở sàn nào. Hai sàn KHÔNG dùng chung khung: khai theo đúng số sàn đó có.

export type SourceKey = "shop" | "promo" | "voucher" | "ads" | "stock" | "flash";

export interface Part { key: string; label: string; color: string }
export interface NumLane {
  key: NumKey;
  label: string;
  sub: string;
  /** Tên trong bảng giai đoạn và dải ngày. */
  short: string;
  unit: "pct" | "money" | "count";
  color: string;
  /** Cột chồng: các phần đọc ở `TimelineDay.stacks[key]`, tên phần hiện ngay dưới tên làn. */
  parts?: Part[];
  /** Vẽ ngay dưới cột doanh số, trước các làn chương trình. */
  top?: boolean;
  /** Tụt bao nhiêu (so với doanh số ngày) mới đáng một nhận xét. Mặc định 15%. */
  alert?: number;
  /** Không lên bảng giai đoạn. */
  noTable?: boolean;
}
export interface SourceSpec {
  key: SourceKey;
  /** Tên ngắn, dùng ở dòng "còn thiếu". */
  short: string;
  label: string;
  from: string;
  /** Sàn chỉ giữ chừng này ngày: tháng cũ hơn không lấy lại được nữa. */
  keepDays?: number;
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
}

export const TIKTOK_TIMELINE: TimelineSpec = {
  loader: "tiktok",
  words: { gmv: "GMV", live: "LIVE GMV", visit: "khách vào shop" },
  segments: [
    { key: "live", label: "Livestream", color: "var(--accent)" },
    { key: "card", label: "Product card", color: "var(--tl-card)" },
    { key: "other", label: "Kênh khác", color: "var(--tl-rest)" }
  ],
  numLanes: [
    { key: "platformPct", label: "Voucher sàn", sub: "% TikTok trả thêm", short: "TikTok trả thêm", unit: "pct", color: "var(--tl-voucher)" },
    { key: "ads", label: "Ads", sub: "triệu mỗi ngày", short: "Ads", unit: "money", color: "var(--tl-price)" }
  ],
  sources: [
    { key: "shop", short: "Total GMV", label: "GMV, đơn, khách, voucher sàn", from: "Số liệu phân tích, file Shop Analytics" },
    { key: "promo", short: "khuyến mãi", label: "Giảm giá, voucher shop, combo, quà", from: "Khuyến mãi, file Shop Promotion List" },
    { key: "ads", short: "Ads", label: "Ads", from: "TikTok Ads theo ngày, hoặc Nhập Ads" },
    { key: "stock", short: "tồn kho", label: "Hàng", from: "Quản lý hàng có sẵn, mục Lịch sử", keepDays: 30 }
  ]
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
    { key: "voucherPct", label: "Tiền voucher", sub: "% doanh số", short: "Tiền voucher", unit: "pct", color: "var(--tl-voucher)", noTable: true }
  ],
  laneLabels: { voucher: "Voucher", combo: "Combo", gift: "Quà mua kèm" },
  sources: [
    { key: "shop", short: "doanh số", label: "Doanh số theo kênh, lượt nhấp, chuyển đổi, bán qua Ads", from: "Phân tích bán hàng, file Shop Stats" },
    { key: "ads", short: "Ads", label: "Chi Ads", from: "Dịch vụ Hiển thị, đọc từng ngày trên biểu đồ" },
    { key: "flash", short: "Flash Sale", label: "Flash Sale của shop", from: "Kênh Marketing, Flash Sale của shop" },
    { key: "promo", short: "giảm giá, combo, quà", label: "Giảm giá, combo, quà", from: "Kênh Marketing, file Discount" },
    { key: "voucher", short: "voucher", label: "Voucher, tiền voucher", from: "Kênh Marketing, file Voucher" }
  ]
};
