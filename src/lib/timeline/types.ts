// Toàn Cảnh Tháng (26/12/2026): GMV và MỌI thứ thay đổi (chiến dịch, giảm giá, voucher, combo, quà, hàng, Ads, giờ live) trên
// cùng một trục ngày. Tầng này thuần (không gọi DB) để test được; đọc dữ liệu ở lib/timeline/load.ts.

export type LaneKey = "camp" | "price" | "voucher" | "combo" | "gift" | "flash" | "stock" | "note";

export interface TimelineBar {
  id: string;
  lane: LaneKey;
  name: string;
  start: string;
  end: string;
  /** Đơn trong kỳ đang xem. null = lớp không có đơn (chiến dịch, hàng, ghi chú). */
  orders: number | null;
  gmv: number | null;
  /** Bị tắt giữa chừng: file chỉ ghi ngày kết thúc theo lịch, ngày tắt thật không biết. */
  endEstimated?: boolean;
  /** Không tách được phần của kỳ (thiếu file tháng trước) ⇒ `orders`, `gmv` là luỹ kế từ lúc bật. */
  lifetime?: boolean;
  /** Số chương trình được gộp vào thanh này (cùng tên, nối ngày). */
  count?: number;
  tone?: "ok" | "mid" | "bad";
  detail?: string;
  /** Tên hàng, với làn Hàng. */
  item?: string;
  /** File không ghi ngày chạy: đầu / cuối thanh không phải mốc bật / tắt. */
  undated?: boolean;
}

export interface TimelineDay {
  date: string;
  /** Cả shop, từ Shop Analytics. null = chưa có file cho ngày này. */
  gmv: number | null;
  live: number | null;
  card: number | null;
  other: number | null;
  orders: number | null;
  visitors: number | null;
  /** Phần TikTok trả thêm, % của tổng doanh thu. */
  platformPct: number | null;
  ads: number | null;
  /** Shopee: tiền voucher, % doanh số đặt. */
  voucherPct?: number | null;
  /** Shopee: doanh số đi qua quảng cáo (chồng lên các kênh, không cộng). */
  adsSales?: number | null;
  /** Từ Sổ Ca. */
  hours: number;
  zeroHours: number;
  liveGmv: number | null;
}

export interface Stage {
  start: string;
  end: string;
  label: string;
  days: number;
  /** null = không ngày nào có số cả shop. */
  gmvPerDay: number | null;
  ordersPerDay: number | null;
  hoursPerDay: number;
  liveGmvPerHour: number | null;
  /** Trung bình của các làn số (Ads, voucher sàn…) theo khoá trong TimelineDay. */
  nums: Partial<Record<"platformPct" | "ads" | "voucherPct" | "adsSales", number | null>>;
  tone: "high" | "low" | "normal";
}

export interface ChangePoint { date: string; text: string; items: string[] }
export interface Finding { title: string; body: string; start: string; end: string }
export interface ProductRow { product: string; stageSold: (number | null)[]; stageOut: boolean[]; sold: number; stockEnd: number }
