// Toàn Cảnh Tháng (26/12/2026): GMV và MỌI thứ thay đổi (chiến dịch, giảm giá, voucher, combo, quà, hàng, Ads, giờ live) trên
// cùng một trục ngày. Tầng này thuần (không gọi DB) để test được; đọc dữ liệu ở lib/timeline/load.ts.

export type NumKey = "platformPct" | "ads" | "voucherPct" | "adsSales" | "clicks" | "conv" | "flash";
export type SegKey = "live" | "card" | "other" | "kolLive" | "video";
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
  /** Shopee: livestream của KOL, và video (của KOL lẫn của shop). Cộng với live + card ra đủ doanh số ngày. */
  kolLive?: number | null;
  video?: number | null;
  /** Shopee: lượt nhấp vào sản phẩm, mọi kênh. */
  clicks?: number | null;
  /** Shopee: đơn ÷ lượt nhấp vào sản phẩm, %. */
  conv?: number | null;
  /** Shopee: doanh số qua Flash Sale của shop (chồng lên các kênh, không cộng). */
  flash?: number | null;
  /** Phần của từng làn số: làn → phần → số. */
  stacks?: Partial<Record<NumKey, Record<string, number>>>;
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
  nums: Partial<Record<NumKey, number | null>>;
  tone: "high" | "low" | "normal";
}

export interface ChangePoint { date: string; text: string; items: string[] }
export interface Finding { title: string; body: string; start: string; end: string }
export interface ProductRow { product: string; stageSold: (number | null)[]; stageOut: boolean[]; sold: number; stockEnd: number }
