import { t } from "../displayLang";
import { fmtFixed, fmtVndShort } from "../format";
import type { CancelReason } from "../dataraw/shopeeOrders";
import type { IssueItem } from "./brandHighlights";

// Đơn huỷ của Report Tháng Shopee (25/12), dựng từ số tổng của file "Order.all". Tách hai việc hay bị gộp: huỷ để đặt lại (không mất khách)
// và bỏ hẳn (mất doanh số). Hàm thuần.

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export interface ShopeeCancel {
  orders: number;
  giftOrders: number;
  cancelled: number;
  cancelBuyers: number;
  lostBuyers: number;
  lostSales: number;
  /** Số đơn huỷ của khách huỷ nhiều nhất. */
  mostByOne: number;
  reasons: { key: CancelReason; cancelled: number; lostBuyers: number }[];
  products: { name: string; orders: number; cancelled: number }[];
}

export function buildShopeeCancel(rows: Row[] | undefined): ShopeeCancel | null {
  const x = rows?.find((r) => r.t === "total");
  if (!x || num(x.orders) <= 0) return null;
  const of = (kind: string) => rows!.filter((r) => r.t === kind);
  return {
    orders: num(x.orders), giftOrders: num(x.giftOrders), cancelled: num(x.cancelled), cancelBuyers: num(x.cancelBuyers), lostBuyers: num(x.lostBuyers), lostSales: num(x.lostSales), mostByOne: num(x.mostByOne),
    reasons: of("reason").map((r) => ({ key: r.name as CancelReason, cancelled: num(r.cancelled), lostBuyers: num(r.lostBuyers) })).sort((a, b) => b.cancelled - a.cancelled),
    products: of("product").map((r) => ({ name: String(r.name ?? ""), orders: num(r.orders), cancelled: num(r.cancelled) }))
  };
}

export const reasonLabel = (k: CancelReason): string =>
  ({
    change: t("Muốn thay đổi đơn hàng", "Wanted to change the order"),
    voucher: t("Muốn nhập hoặc đổi mã giảm giá", "Wanted to add or change a voucher"),
    address: t("Muốn đổi địa chỉ nhận hàng", "Wanted to change the address"),
    mind: t("Đổi ý, không mua nữa", "Changed their mind"),
    pay: t("Chưa thanh toán xong", "Payment not completed"),
    delivery: t("Giao hàng không thành công", "Delivery failed"),
    stock: t("Hết hàng", "Out of stock"),
    noreply: t("Shop chưa trả lời câu hỏi", "Shop did not reply"),
    cheaper: t("Tìm được chỗ bán rẻ hơn", "Found it cheaper elsewhere"),
    other: t("Lý do khác", "Other reason")
  })[k] ?? t("Lý do khác", "Other reason");

export const cancelRate = (c: ShopeeCancel) => (c.cancelled / c.orders) * 100;
const p = (v: number) => `${fmtFixed(v, 1)}%`;

export function cancelSentence(c: ShopeeCancel, prev: ShopeeCancel | null | undefined, prevLabel: string): string {
  const head = t(`${fmtFixed(c.cancelled)} trên ${fmtFixed(c.orders)} đơn bị hủy (${p(cancelRate(c))}${prev ? `, ${prevLabel} ${p(cancelRate(prev))}` : ""}).`, `${fmtFixed(c.cancelled)} of ${fmtFixed(c.orders)} orders were cancelled (${p(cancelRate(c))}${prev ? `, ${prevLabel} ${p(cancelRate(prev))}` : ""}).`);
  if (!c.cancelBuyers) return head;
  return `${head} ${t(`Trong ${fmtFixed(c.cancelBuyers)} khách hủy, ${fmtFixed(c.lostBuyers)} khách không mua lại trong tháng, mất ${fmtVndShort(c.lostSales)}.`, `Of ${fmtFixed(c.cancelBuyers)} buyers who cancelled, ${fmtFixed(c.lostBuyers)} did not buy again that month, a loss of ${fmtVndShort(c.lostSales)}.`)}`;
}

/** Một khách huỷ rất nhiều đơn kéo cả tỷ lệ lên ⇒ phải nói ra, kẻo tưởng nhiều khách cùng huỷ. */
export const oneBuyerNote = (c: ShopeeCancel): string | null =>
  c.mostByOne >= 5 && c.mostByOne >= c.cancelled * 0.15 ? t(`Riêng một khách hủy ${c.mostByOne} đơn.`, `One buyer alone cancelled ${c.mostByOne} orders.`) : null;

/** Sản phẩm hay bị huỷ: từ 3 đơn huỷ trở lên. */
export const cancelProducts = (c: ShopeeCancel) => c.products.filter((x) => x.cancelled >= 3).map((x) => ({ ...x, rate: (x.cancelled / x.orders) * 100 })).sort((a, b) => b.rate - a.rate).slice(0, 5);

const HIGH = 1.3;
export const isHighCancel = (rate: number, c: ShopeeCancel) => rate > cancelRate(c) * HIGH;
/** Bỏ khỏi danh sách "nên đẩy" những sản phẩm hay bị huỷ: tỷ lệ chuyển đổi tính cả đơn sau đó bị huỷ nên trông đẹp hơn thực tế. */
export function withoutHighCancel<V extends { sku: { name: string } }>(list: V[], c: ShopeeCancel | null | undefined): V[] {
  if (!c) return list;
  const bad = new Set(c.products.filter((x) => x.cancelled >= 3 && isHighCancel((x.cancelled / x.orders) * 100, c)).map((x) => x.name.trim()));
  return list.filter((v) => !bad.has(v.sku.name.trim()));
}

/** Việc YFB và brand làm theo lý do chính. Không khuyên giá hay voucher (quyền của brand). */
const FIX: Record<Exclude<CancelReason, "other">, () => string> = {
  change: () => t("Phiên live nói rõ phân loại, số lượng trước khi chốt.", "Explain variants and quantity in sessions before closing."),
  voucher: () => t("Phiên live nhắc khách chọn mã trước khi đặt hàng.", "Remind viewers in sessions to select their voucher before placing the order."),
  address: () => t("Nhắc khách kiểm địa chỉ trước khi đặt hàng.", "Remind buyers to check their address before ordering."),
  mind: () => t("Nhắn khách trong ngày đặt để xác nhận đơn.", "Message buyers the same day to confirm the order."),
  pay: () => t("Nhắn khách chưa thanh toán ngay trong ngày đặt.", "Message buyers with unpaid orders the same day."),
  delivery: () => t("Nhắn khách xác nhận địa chỉ, giờ nhận trước khi gửi.", "Message buyers before shipping to confirm time and address."),
  stock: () => t("Cập nhật tồn kho trước mỗi phiên live.", "Update stock before each session."),
  noreply: () => t("Trả lời tin nhắn của khách trong ngày.", "Reply to buyer messages within the day."),
  cheaper: () => t("Gửi brand danh sách sản phẩm bị hủy vì giá.", "Send the brand the list of products cancelled for this reason.")
};
/** Mức đặt cho tháng sau: giảm một phần năm số đơn huỷ. */
const CUT = 0.8;

export function cancelIssue(c: ShopeeCancel | null): (IssueItem & { impact: number }) | null {
  if (!c || c.lostBuyers < 5 || cancelRate(c) < 15) return null;
  const main = c.reasons.find((r) => r.key !== "other");
  if (!main) return null;
  return {
    impact: c.lostSales,
    text: t(`${p(cancelRate(c))} đơn Shopee bị hủy, ${fmtFixed(c.lostBuyers)} khách không mua lại (${fmtVndShort(c.lostSales)}). Lý do nhiều nhất: ${reasonLabel(main.key).toLowerCase()}.`, `${p(cancelRate(c))} of Shopee orders were cancelled; ${fmtFixed(c.lostBuyers)} buyers did not come back (${fmtVndShort(c.lostSales)}). Top reason: ${reasonLabel(main.key).toLowerCase()}.`),
    fix: FIX[main.key as Exclude<CancelReason, "other">](),
    owner: "YFB + Brand",
    goal: t(`Đơn hủy còn ${p(cancelRate(c) * CUT)}`, `Cancelled orders down to ${p(cancelRate(c) * CUT)}`)
  };
}
