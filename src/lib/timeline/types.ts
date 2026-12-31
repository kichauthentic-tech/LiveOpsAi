// Analytics (26/12/2026): GMV và MỌI thứ thay đổi (chiến dịch, giảm giá, voucher, combo, quà, hàng, Ads, giờ live) trên
// cùng một trục ngày. Tầng này thuần (không gọi DB) để test được; đọc dữ liệu ở lib/timeline/load.ts.

export type NumKey = "platformPct" | "ads" | "voucherPct" | "adsSales" | "clicks" | "conv" | "flash" | "placed" | "paidPerOrder";
export type SegKey = "live" | "creatorLive" | "affVideo" | "shopVideo" | "card" | "other" | "kolLive" | "video";
export type LaneKey = "camp" | "price" | "voucher" | "combo" | "gift" | "flash" | "platform" | "stock" | "note";

/** Một khung giờ Flash Sale: "20h" đến "22h". */
export interface FlashSlot { date: string; from: string; to: string }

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
  /** Campaign sàn: số sản phẩm shop đã đăng ký. */
  products?: number;
  /** Campaign sàn còn mở nhưng không còn sản phẩm nào của shop chạy. */
  idle?: boolean;
  /** Flash Sale: các khung giờ, và lượt xem / nhấp nếu sàn cho. */
  slots?: FlashSlot[];
  views?: number;
  clicks?: number;
  /** Đơn từng ngày, có khi mọi lần chạy trong thanh đều gọn trong một ngày (sàn chỉ cho tổng đơn của mỗi chương trình). Flash Sale giữ cả khi vài khung không rõ ngày. */
  daily?: Record<string, number>;
  /** `daily` đọc từ file đơn từng ngày: có số tới ngày này. */
  dailyTo?: string;
}

export interface TimelineDay {
  date: string;
  /** Cả shop, từ Shop Analytics. null = chưa có file cho ngày này. */
  gmv: number | null;
  live: number | null;
  /** TikTok: GMV từ buổi LIVE của Creator/Affiliate. */
  creatorLive?: number | null;
  /** TikTok: GMV từ video Affiliate. */
  affVideo?: number | null;
  /** TikTok: GMV từ video của shop. */
  shopVideo?: number | null;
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
  /** Ngày có vài đơn rất lớn (xem markBigOrders): vẫn vẽ đủ, nhưng không tính vào mức thường của giai đoạn. */
  bigOrders?: boolean;
  /** Doanh số của đơn hủy trong ngày (Shopee vẫn để trong `gmv`). */
  cancelled?: number;
  /** Shopee: doanh số của đơn trả hàng / hoàn tiền trong ngày. */
  refunded?: number;
  /** File đơn hàng: đơn khách đặt trong ngày (gồm đơn hủy), và số tiền khách thực trả trung bình một đơn giữ lại. */
  placed?: number | null;
  paidPerOrder?: number | null;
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
  hoursPerDay: number;
  tone: "high" | "low" | "normal";
}

export interface ChangePoint { date: string; text: string; items: string[] }
/** Hàng quà tặng mà sàn ghi giá vào doanh số (còn nằm trong `gmv`). */
export interface GiftSales { name: string; sales: number; orders: number }
export interface Finding { title: string; body: string; start: string; end: string }
/** Phiên livestream của Creator/Affiliate gắn vào ngày cụ thể (từ tiktok_affiliate_lives). */
export interface CreatorDayLive {
  date: string;
  startTime: string;
  who: string;
  title: string;
  minutes: number;
  gmv: number;
  orders: number;
}
