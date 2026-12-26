import type { LaneKey, TimelineDay } from "./types";

// Mỗi sàn có gì để vẽ lên Toàn Cảnh Tháng: nguồn nào, làn số nào, gọi tên ra sao. Màn và biểu đồ chỉ đọc bản khai này (hồ sơ sàn
// `profileOf(...).monthTimeline`), không tự hỏi đang ở sàn nào.

export type SourceKey = "shop" | "promo" | "voucher" | "ads" | "stock";
export type NumKey = "platformPct" | "ads" | "voucherPct" | "adsSales";

export interface NumLane {
  key: NumKey & keyof TimelineDay;
  label: string;
  sub: string;
  /** Tên trong bảng giai đoạn và dải ngày. */
  short: string;
  unit: "pct" | "money";
  color: string;
  /** Không ngày nào có số thì bỏ hẳn làn (thay vì ghi "Chưa có file"). */
  optional?: boolean;
}
export interface SourceSpec {
  key: SourceKey;
  /** Tên ngắn, dùng ở dòng "còn thiếu". */
  short: string;
  label: string;
  from: string;
  /** Sàn không có số này ⇒ nói thẳng, không tính là thiếu file. */
  fixed?: string;
  /** Sàn chỉ giữ chừng này ngày: tháng cũ hơn không lấy lại được nữa. */
  keepDays?: number;
}
export interface TimelineSpec {
  loader: "tiktok" | "shopee";
  segments: { live: string; card: string; other: string };
  numLanes: NumLane[];
  sources: SourceSpec[];
  /** Chữ khi làn trống vì chưa có số. */
  laneEmpty?: Partial<Record<LaneKey, string>>;
}

export const TIKTOK_TIMELINE: TimelineSpec = {
  loader: "tiktok",
  segments: { live: "Livestream", card: "Product card", other: "Video và kênh khác" },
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

export const SHOPEE_TIMELINE: TimelineSpec = {
  loader: "shopee",
  segments: { live: "Livestream", card: "Product card", other: "Liên kết và video" },
  numLanes: [
    { key: "voucherPct", label: "Tiền voucher", sub: "% doanh số đặt", short: "Tiền voucher", unit: "pct", color: "var(--tl-voucher)" },
    { key: "adsSales", label: "Bán từ Ads", sub: "triệu mỗi ngày", short: "Bán từ Ads", unit: "money", color: "var(--tl-price)" },
    { key: "ads", label: "Chi Ads", sub: "triệu mỗi ngày", short: "Chi Ads", unit: "money", color: "var(--tl-note)", optional: true }
  ],
  sources: [
    { key: "shop", short: "Total GMV", label: "GMV, đơn, khách, bán từ Ads", from: "Phân tích bán hàng, file Shop Stats" },
    { key: "promo", short: "giảm giá, combo, quà", label: "Giảm giá, combo, quà", from: "Kênh Marketing, file Discount" },
    { key: "voucher", short: "voucher", label: "Voucher shop, tiền voucher", from: "Kênh Marketing, file Voucher" },
    { key: "ads", short: "Ads", label: "Chi Ads", from: "Nhập Ads", fixed: "File Shopee chỉ có tổng cả tháng" },
    { key: "stock", short: "tồn kho", label: "Hàng", from: "–", fixed: "Chưa có nguồn theo ngày từ Shopee" }
  ],
  laneEmpty: { stock: "Chưa có nguồn theo ngày từ Shopee" }
};
