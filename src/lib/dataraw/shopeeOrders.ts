import type { ShopeeSheets } from "./shopeeShop";

// File đơn hàng Shopee (25/12): Quản Lý Đơn Hàng → Tất cả → Xuất, "Order.all.<từ>_<đến>.xlsx", một dòng mỗi món trong đơn.
// File có tên, số điện thoại, địa chỉ, tài khoản người mua. TẤT CẢ được đếm ngay trong trình duyệt rồi bỏ: dòng lưu lên chỉ là số tổng
// (không mã đơn, không tài khoản). Đừng thêm cột nào định danh được khách vào kết quả của hàm này.

type Row = Record<string, unknown>;
export type CancelReason = "change" | "voucher" | "address" | "mind" | "pay" | "delivery" | "stock" | "noreply" | "cheaper" | "other";

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v).normalize("NFC").trim());
const num = (v: unknown) => {
  const n = Number(s(v));
  return Number.isFinite(n) ? n : 0;
};
const COL = { id: "Mã đơn hàng", at: "Ngày đặt hàng", status: "Trạng Thái Đơn Hàng", why: "Lý do hủy", name: "Tên sản phẩm", price: "Giá ưu đãi", qty: "Số lượng", buyer: "Người Mua" } as const;
const isGift = (name: string) => /quà tặng|không bán/i.test(name);

const sheetOf = (sheets: ShopeeSheets) => sheets.orders ?? null;
export const isShopeeOrderFile = (sheets: ShopeeSheets) => {
  const h = (sheetOf(sheets)?.[0] ?? []).map(s);
  return h[0] === COL.id && h.includes(COL.why);
};

/** Câu lý do của Shopee → nhóm. Shopee có lúc ghi tiếng Anh giữa file tiếng Việt. */
export function cancelReason(text: string): CancelReason {
  const x = text.normalize("NFC").split(/lí do là:|lý do là:|reason is:/i).pop()!.trim();
  if (/voucher|mã giảm giá/i.test(x)) return "voucher";
  if (/địa chỉ|delivery address/i.test(x)) return "address";
  if (/rẻ hơn|giá tốt hơn|cheaper/i.test(x)) return "cheaper";
  if (/thanh toán|payment|unpaid/i.test(x)) return "pay";
  if (/thay đổi (?:đơn hàng|sản phẩm)|modify (?:existing )?order/i.test(x)) return "change";
  if (/đổi ý|không muốn mua|change of mind|don't want to buy/i.test(x)) return "mind";
  if (/giao hàng thất bại|failed delivery|delivery fail/i.test(x)) return "delivery";
  if (/hết hàng|out of stock/i.test(x)) return "stock";
  if (/không trả lời|not responsive/i.test(x)) return "noreply";
  return "other";
}

interface Order { at: string; cancelled: boolean; why: string; buyer: string; sales: number; names: Set<string> }

export function parseShopeeOrders(sheets: ShopeeSheets, fileName = ""): { rows: Row[] } {
  if (/^Order\.(?!all\b)/i.test(fileName)) throw new Error(`"${fileName}" chỉ có một phần đơn. Vào Quản Lý Đơn Hàng, tab Tất cả, rồi xuất lại (file "Order.all…").`);
  const sheet = sheetOf(sheets) ?? [];
  const head = (sheet[0] ?? []).map(s);
  const at = Object.fromEntries(Object.entries(COL).map(([k, label]) => [k, head.indexOf(label)])) as Record<keyof typeof COL, number>;
  const missing = Object.entries(COL).filter(([k]) => at[k as keyof typeof COL] < 0).map(([, label]) => label);
  if (missing.length) throw new Error(`File đơn hàng thiếu cột ${missing.join(", ")}. Để Seller Centre ở tiếng Việt rồi xuất lại.`);
  const byId = new Map<string, Order>();
  for (const r of sheet.slice(1)) {
    const id = s(r?.[at.id]);
    if (!id) continue;
    const o = byId.get(id) ?? { at: s(r[at.at]), cancelled: /^đã hủy$|^đã huỷ$/i.test(s(r[at.status])), why: s(r[at.why]), buyer: s(r[at.buyer]), sales: 0, names: new Set<string>() };
    const name = s(r[at.name]);
    if (name && !isGift(name)) {
      o.names.add(name);
      o.sales += num(r[at.price]) * num(r[at.qty]);
    }
    byId.set(id, o);
  }
  // Đơn chỉ có quà tặng không phải đơn bán ⇒ để ngoài, nếu không số huỷ phồng lên.
  const all = [...byId.values()], orders = all.filter((o) => o.names.size > 0), cancelled = orders.filter((o) => o.cancelled);
  if (!orders.length) return { rows: [] };
  if (cancelled.length === orders.length && orders.length > 3) throw new Error("Mọi đơn trong file đều đã hủy. Có thể file chỉ xuất tab Đã hủy: chọn tab Tất cả rồi xuất lại.");

  // Huỷ để đặt lại thì chưa mất khách. Khách mất = trong tháng không còn đơn nào giữ lại; tiền mất tính một đơn (đơn cuối) cho mỗi khách,
  // vì một người đặt rồi huỷ ba lần cùng món không phải mất ba đơn.
  const stay = new Set(orders.filter((o) => !o.cancelled).map((o) => o.buyer));
  const last = new Map<string, Order>(), times = new Map<string, number>();
  for (const o of cancelled) {
    times.set(o.buyer, (times.get(o.buyer) ?? 0) + 1);
    if ((last.get(o.buyer)?.at ?? "") <= o.at) last.set(o.buyer, o);
  }
  const lost = [...last].filter(([b]) => !stay.has(b)).map(([, o]) => o);
  const sum = (xs: Order[]) => Math.round(xs.reduce((a, o) => a + o.sales, 0));
  const group = <K extends string>(keys: (o: Order) => K[], xs: Order[]) => {
    const m = new Map<K, Order[]>();
    for (const o of xs) for (const k of keys(o)) m.set(k, [...(m.get(k) ?? []), o]);
    return m;
  };
  const reasons = group((o) => [cancelReason(o.why)], cancelled), lostReasons = group((o) => [cancelReason(o.why)], lost);
  const products = group((o) => [...o.names], orders);
  return {
    rows: [
      { t: "total", orders: orders.length, giftOrders: all.length - orders.length, sales: sum(orders), cancelled: cancelled.length, cancelledSales: sum(cancelled), cancelBuyers: last.size, lostBuyers: lost.length, lostSales: sum(lost), mostByOne: Math.max(0, ...times.values()) },
      ...[...reasons].map(([name, xs]) => ({ t: "reason", name, cancelled: xs.length, lostBuyers: lostReasons.get(name)?.length ?? 0 })),
      ...[...products].map(([name, xs]) => ({ t: "product", name, orders: xs.length, cancelled: xs.filter((o) => o.cancelled).length })).filter((p) => p.cancelled > 0).sort((a, b) => b.cancelled - a.cancelled).slice(0, 30)
    ]
  };
}
