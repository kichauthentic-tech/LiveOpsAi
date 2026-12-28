import type { ParsedDataRawImport } from "../dataraw/parseDataRawExcel";

import { monthEndIso } from "../refundStatus";

// File đơn hàng của hai sàn (26/12/2026): khách đặt giờ nào, qua kênh nào, hủy vì sao, trả bao nhiêu.
//   TikTok  "Tất cả đơn hàng-….csv/xlsx"  Đơn hàng → Quản lý đơn hàng → Bộ lọc (Thời gian đã tạo: đúng một tháng) → Xuất.
//   Shopee  "Order.all.<từ>_<đến>.xlsx"   Quản Lý Đơn Hàng → Tất cả → Xuất.
// File có tên, số điện thoại, địa chỉ, tài khoản người mua. TẤT CẢ được đếm ngay trong trình duyệt rồi bỏ: dòng lưu lên chỉ là số đếm, không
// mã đơn, không khách. ĐỪNG thêm cột nào nhận ra được khách vào kết quả của các hàm ở đây (tests/orders.test.ts chặn).

type Row = Record<string, unknown>;
export type CancelWhy = "mind" | "cheaper" | "change" | "voucher" | "address" | "payway" | "unpaid" | "shipfee" | "delivery" | "late" | "stock" | "noreply" | "other";
export type CancelBy = "buyer" | "system" | "seller";
/** Hủy sau khi đặt bao lâu. "" = sàn không ghi giờ hủy. */
export type CancelLag = "1h" | "1d" | "3d" | "more" | "";

export const SHOPEE_ORDERS_LABEL = "Đơn hàng";
export const SHOPEE_ORDERS_HINT = 'Quản Lý Đơn Hàng → Tất cả → Xuất, chọn đúng một tháng (file "Order.all…xlsx").';
export const PAID_STEPS = [0, 2e5, 5e5, 1e6, 2e6, 4e6] as const;

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).normalize("NFC").trim());
const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(s(v).replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};
const isGift = (name: string): boolean => /quà tặng|không bán/i.test(name);

/** Câu lý do của sàn → nhóm. Cả hai sàn có lúc ghi tiếng Anh giữa file tiếng Việt. */
export function cancelWhy(text: string): CancelWhy {
  const x = text.normalize("NFC").split(/l[íý] do là:|reason is:/i).pop()!.trim();
  if (/voucher|mã giảm giá|coupon/i.test(x)) return "voucher";
  if (/địa chỉ|address/i.test(x)) return "address";
  if (/chi phí giao|phí (?:giao|vận chuyển)|shipping (?:cost|fee)/i.test(x)) return "shipfee";
  if (/rẻ hơn|giá tốt hơn|cheaper|better price/i.test(x)) return "cheaper";
  if (/trễ hạn thanh toán|chưa được thanh toán|unpaid|overdue|did ?n[o']t pay/i.test(x)) return "unpaid";
  if (/thanh toán|payment/i.test(x)) return "payway";
  if (/không còn nhu cầu|không có nhu cầu|đổi ý|không muốn mua|no longer need|change of mind|don't want/i.test(x)) return "mind";
  if (/thay đổi|đổi (?:màu|kích cỡ|size)|modify|change (?:color|size|order)/i.test(x)) return "change";
  if (/thất bại|không thành công|fail/i.test(x)) return "delivery";
  if (/quá thời gian lấy hàng|không gửi hàng|đúng hạn|late|not ship/i.test(x)) return "late";
  if (/hết hàng|lỗi định giá|out of stock|pricing error/i.test(x)) return "stock";
  if (/không trả lời|not respon/i.test(x)) return "noreply";
  return "other";
}
function lagOf(hours: number): CancelLag { return hours <= 1 ? "1h" : hours <= 24 ? "1d" : hours <= 72 ? "3d" : "more"; }

interface Order {
  /** "2026-12-12T21:04" */
  at: string;
  ch: string;
  who: string;
  cancelled: boolean;
  returned: boolean;
  by: CancelBy;
  why: CancelWhy;
  cancelAt: string;
  buyer: string;
  cod: boolean;
  list: number;
  plat: number;
  ship: number;
  paid: number;
  /** Tiền hàng khách định trả: chỉ dùng cho đơn hủy. */
  value: number;
  names: Set<string>;
  shipped: boolean;
}

const hoursBetween = (a: string, b: string): number => (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 3_600_000;

/** Đơn khách giữ và có trả tiền: đơn hủy và đơn trả hàng bị sàn ghi 0 hoặc một phần. */
const priced = (o: Order): boolean => !o.cancelled && !o.returned && o.paid > 0;

/** Gom các đơn đã đọc thành dòng số đếm. Dùng chung hai sàn. */
function countOrders(all: Order[], fees: [string, number][]): Row[] {
  // Đơn chỉ có quà tặng không phải đơn khách đặt ⇒ để ngoài.
  const orders = all.filter((o) => o.names.size > 0);
  if (!orders.length) return [];
  const byWho = new Map<string, { live: number; all: number }>();
  for (const o of orders) if (o.who) { const w = byWho.get(o.who) ?? { live: 0, all: 0 }; w.all++; if (o.ch === "live") w.live++; byWho.set(o.who, w); }
  // Giữ tên vài tài khoản bán nhiều nhất (shop chắc chắn nằm trong đó), còn lại gộp "*" để file không phình.
  const top = (k: "live" | "all") => [...byWho].sort((a, b) => b[1][k] - a[1][k]).slice(0, 5).map(([w]) => w);
  const named = new Set([...top("live"), ...top("all")]);
  const who = (o: Order) => (o.who && !named.has(o.who) ? "*" : o.who);

  const rows: Row[] = [];
  const sum = (key: (o: Order) => Row | null, add: (r: Record<string, number>, o: Order) => void) => {
    const m = new Map<string, Row>();
    for (const o of orders) {
      const k = key(o);
      if (!k) continue;
      const id = JSON.stringify(k), r = m.get(id) ?? { ...k };
      add(r as Record<string, number>, o);
      m.set(id, r);
    }
    rows.push(...m.values());
  };
  const inc = (r: Record<string, number>, k: string, v = 1) => { r[k] = Math.round((r[k] ?? 0) + v); };

  rows.push({ t: "total", orders: orders.length, giftOrders: all.length - orders.length, cancelled: orders.filter((o) => o.cancelled).length, returned: orders.filter((o) => o.returned).length });
  sum((o) => ({ t: "cell", d: o.at.slice(0, 10), h: +o.at.slice(11, 13), ch: o.ch, who: who(o) }), (r, o) => { inc(r, "n"); if (o.cancelled) inc(r, "x"); });
  // Đơn được sàn trả bớt tiền, đếm cả đơn hủy như dòng "cell".
  sum((o) => (o.plat > 0 ? { t: "plat", d: o.at.slice(0, 10) } : null), (r) => inc(r, "n"));
  sum((o) => (priced(o) ? { t: "price", d: o.at.slice(0, 10), ch: o.ch, who: who(o) } : null), (r, o) => {
    inc(r, "n"); inc(r, "list", o.list); inc(r, "plat", o.plat); inc(r, "ship", o.ship); inc(r, "paid", o.paid);
  });
  sum((o) => (priced(o) ? { t: "size", ch: o.ch, who: who(o), from: [...PAID_STEPS].reverse().find((x) => o.paid >= x)! } : null), (r) => inc(r, "n"));
  // Hủy rồi mà cùng khách đó vẫn giữ một đơn đặt sau ⇒ đổi đơn, chưa mất khách.
  const kept = new Map<string, string>();
  for (const o of orders) if (!o.cancelled && o.buyer && o.at > (kept.get(o.buyer) ?? "")) kept.set(o.buyer, o.at);
  sum((o) => (o.cancelled ? { t: "cancel", ch: o.ch, who: who(o), by: o.by, why: o.why, lag: o.cancelAt ? lagOf(hoursBetween(o.at, o.cancelAt)) : "", shipped: o.shipped } : null), (r, o) => {
    inc(r, "n"); inc(r, "value", o.value);
    if (o.buyer && (kept.get(o.buyer) ?? "") >= o.at) inc(r, "back");
  });
  sum((o) => (o.cancelled && o.cancelAt ? { t: "cancelHour", h: +o.cancelAt.slice(11, 13) } : null), (r) => inc(r, "n"));
  sum((o) => ({ t: "pay", cod: o.cod }), (r, o) => { inc(r, "n"); if (o.cancelled) inc(r, "x"); });
  const items = new Map<string, { n: number; x: number }>();
  for (const o of orders) for (const name of o.names) { const i = items.get(name) ?? { n: 0, x: 0 }; i.n++; if (o.cancelled) i.x++; items.set(name, i); }
  rows.push(...[...items].sort((a, b) => b[1].n - a[1].n).slice(0, 20).map(([name, i]) => ({ t: "item", name, ...i })));
  rows.push(...[...byWho].sort((a, b) => b[1].all - a[1].all).slice(0, 20).map(([name, w]) => ({ t: "creator", name, n: w.all, live: w.live })));
  rows.push(...fees.filter(([, v]) => Math.round(v) !== 0).map(([name, v]) => ({ t: "fee", name, amount: Math.round(v) })));
  return rows;
}

function finish(orders: Order[], rows: Row[], label: string, covered?: string): ParsedDataRawImport {
  if (!rows.length) throw new Error("File không có đơn hàng nào.");
  const dates = orders.map((o) => o.at.slice(0, 10)).sort();
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  if (months.length > 1) throw new Error(`File phủ ${months.length} tháng (${dates[0]} đến ${dates[dates.length - 1]}). ${label} Mỗi tháng một file.`);
  const live = orders.filter((o) => o.names.size > 0);
  if (live.length > 3 && live.every((o) => o.cancelled)) throw new Error("Mọi đơn trong file đều đã huỷ, có thể đang xuất ở tab Đã hủy. Chọn tab Tất cả rồi xuất lại.");
  const start = `${months[0]}-01`, last = covered && covered.startsWith(months[0]) ? covered : dates[dates.length - 1];
  const end = last > monthEndIso(months[0]) ? monthEndIso(months[0]) : last;
  // Cột để xem trong Dữ Liệu Gốc; `t` là loại dòng.
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns: keys.map((k) => ({ key: k, label: k })), rows };
}

// ---------- TikTok ----------

const TT = {
  id: "Order ID", status: "Order Status", type: "Cancelation/Return Type", name: "Product Name", before: "SKU Subtotal Before Discount", plat: "SKU Platform Discount",
  after: "SKU Subtotal After Discount", ship: "Shipping Fee After Discount", payOff: "Payment platform discount", amount: "Order Amount", at: "Created Time",
  shippedAt: "Shipped Time", cancelAt: "Cancelled Time", by: "Cancel By", why: "Cancel Reason", pay: "Payment Method", ch: "Order Channel", who: "Creator Handle",
  user: "Buyer Username", phone: "Phone #"
} as const;
const TT_NEED: (keyof typeof TT)[] = ["id", "status", "name", "before", "after", "amount", "at", "why"];

/** "12/12/2026 21:04:22" → "2026-12-12T21:04:22". */
function ttTime(v: unknown): string {
  const m = s(v).match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}` : "";
}
const ttChannel = (v: string): string => (/live/i.test(v) ? "live" : /video/i.test(v) ? "video" : /card|thẻ/i.test(v) ? "card" : v ? "other" : "");

export function parseTikTokOrders(sheet: unknown[][]): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => s(r?.[0]) === TT.id);
  if (hi < 0) throw new Error('Không tìm thấy cột "Order ID". File lấy ở Đơn hàng → Quản lý đơn hàng → Xuất.');
  const head = sheet[hi].map(s), at = Object.fromEntries(Object.entries(TT).map(([k, c]) => [k, head.indexOf(c)])) as Record<keyof typeof TT, number>;
  const missing = TT_NEED.filter((k) => at[k] < 0).map((k) => TT[k]);
  if (missing.length) throw new Error(`File đơn hàng thiếu cột ${missing.join(", ")}.`);
  const byId = new Map<string, Order & { best: number }>();
  for (const r of sheet.slice(hi + 1)) {
    const get = (k: keyof typeof TT) => (at[k] < 0 ? "" : s(r?.[at[k]]));
    const id = get("id"), when = ttTime(get("at"));
    // File Excel có thêm một dòng chú thích dưới tiêu đề.
    if (!id || !when) continue;
    const o = byId.get(id) ?? {
      at: when, ch: "", who: "", cancelled: /hủy|huỷ|cancel/i.test(get("status")), returned: /return|refund/i.test(get("type")),
      by: /user|buyer/i.test(get("by")) ? "buyer" : /seller/i.test(get("by")) ? "seller" : "system", why: cancelWhy(get("why")), cancelAt: ttTime(get("cancelAt")),
      buyer: [get("user"), get("phone")].filter(Boolean).join("|"), cod: /khi (?:giao|nhận) hàng|cash on delivery/i.test(get("pay")),
      list: 0, plat: 0, ship: 0, paid: n(get("amount")), value: 0, names: new Set<string>(), shipped: !!get("shippedAt"), best: -1
    } satisfies Order & { best: number };
    const after = n(get("after")), plat = n(get("plat"));
    o.ship += n(get("ship"));
    // Món 0đ là quà kèm: không tính vào giá niêm yết của đơn.
    if (after + plat > 0 && !isGift(get("name"))) {
      o.names.add(get("name"));
      o.list += n(get("before")); o.plat += plat + n(get("payOff")); o.value += after;
      // Một đơn có thể gồm món từ nhiều kênh ⇒ tính cho kênh của món đắt nhất.
      if (after > o.best) { o.best = after; o.ch = ttChannel(get("ch")); o.who = get("who").toLowerCase(); }
    }
    byId.set(id, o);
  }
  const orders = [...byId.values()];
  return finish(orders, countOrders(orders, []), 'Vào Bộ lọc, chọn "Thời gian đã tạo" đúng một tháng rồi xuất lại.');
}

// ---------- Shopee ----------

const SP = {
  id: "Mã đơn hàng", at: "Ngày đặt hàng", status: "Trạng Thái Đơn Hàng", why: "Lý do hủy", name: "Tên sản phẩm", list: "Giá gốc", price: "Giá ưu đãi", qty: "Số lượng",
  back: "Số lượng sản phẩm được hoàn trả", backState: "Trạng thái Trả hàng/Hoàn tiền", plat: "Mã giảm giá của Shopee", card: "Số tiền được giảm khi thanh toán bằng thẻ Ghi nợ",
  ship: "Phí vận chuyển mà người mua trả", paid: "Tổng số tiền người mua thanh toán", pay: "Phương thức thanh toán", out: "Thời gian giao hàng", buyer: "Người Mua",
  fee1: "Phí cố định", fee2: "Phí Dịch Vụ", fee3: "Phí xử lý giao dịch"
} as const;
export const isShopeeOrderFile = (sheets: Record<string, unknown[][]>): boolean => {
  const h = (Object.values(sheets)[0]?.[0] ?? []).map(s);
  return h[0] === SP.id && h.includes(SP.why) && h.includes(SP.price);
};

export function parseShopeeOrders(sheets: Record<string, unknown[][]>, fileName = ""): ParsedDataRawImport {
  if (/^Order\.(?!all\b)/i.test(fileName)) throw new Error(`"${fileName}" chỉ có một phần đơn. Vào Quản Lý Đơn Hàng, tab Tất cả, rồi xuất lại (file "Order.all…").`);
  const sheet = Object.values(sheets)[0] ?? [];
  const head = (sheet[0] ?? []).map(s), at = Object.fromEntries(Object.entries(SP).map(([k, c]) => [k, head.indexOf(c)])) as Record<keyof typeof SP, number>;
  const missing = Object.entries(SP).filter(([k]) => at[k as keyof typeof SP] < 0).map(([, c]) => c);
  if (missing.length) throw new Error(`File đơn hàng thiếu cột ${missing.join(", ")}. Để Seller Centre ở tiếng Việt rồi xuất lại.`);
  const byId = new Map<string, Order>(), feeOf = new Map<string, [string, number][]>();
  for (const r of sheet.slice(1)) {
    const get = (k: keyof typeof SP) => s(r?.[at[k]]);
    const id = get("id"), when = get("at").replace(" ", "T");
    if (!id || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(when)) continue;
    let o = byId.get(id);
    if (!o) {
      const why = get("why");
      o = {
        at: when, ch: "", who: "", cancelled: /^đã h(?:ủy|uỷ)$/i.test(get("status")), returned: !!get("backState"),
        by: /người bán|by seller/i.test(why.split(/l[íý] do là:/i)[0]) ? "seller" : /người mua|by buyer/i.test(why.split(/l[íý] do là:/i)[0]) ? "buyer" : "system", why: cancelWhy(why), cancelAt: "",
        // Các cột tiền cấp đơn lặp lại ở mọi dòng của đơn ⇒ chỉ đọc một lần.
        buyer: get("buyer"), cod: /khi (?:giao|nhận) hàng|cash on delivery/i.test(get("pay")), list: 0, plat: n(get("plat")) + n(get("card")), ship: n(get("ship")), paid: n(get("paid")),
        value: 0, names: new Set<string>(), shipped: !!get("out")
      };
      byId.set(id, o);
      feeOf.set(id, (["fee1", "fee2", "fee3"] as const).map((k) => [SP[k], n(get(k))]));
    }
    if (n(get("back")) > 0) o.returned = true;
    if (n(get("price")) > 0 && !isGift(get("name"))) {
      o.names.add(get("name"));
      o.list += n(get("list")) * n(get("qty")); o.value += n(get("price")) * n(get("qty"));
    }
  }
  const orders = [...byId.values()];
  // Phí chỉ cộng của đơn khách giữ, cùng tập đơn với số tiền khách trả.
  const fees = new Map<string, number>();
  for (const [id, o] of byId) if (priced(o) && o.names.size) for (const [k, v] of feeOf.get(id)!) fees.set(k, (fees.get(k) ?? 0) + v);
  const until = fileName.match(/_(\d{4})(\d{2})(\d{2})\b/);
  return finish(orders, countOrders(orders, [...fees]), "Chọn đúng một tháng rồi xuất lại.", until ? `${until[1]}-${until[2]}-${until[3]}` : undefined);
}

// ---------- phí sàn TikTok ----------

const FEE_TOTAL = "Tổng phí", FEE_SALES = "Tổng doanh thu", FEE_SETTLED = "Thời gian quyết toán đơn hàng", FEE_KIND = "Loại giao dịch";
/** Nhóm phí → các cột cộng lại. Cột nào không có trong nhóm thì rơi vào "Phí khác" (tổng luôn khớp `Tổng phí`). */
const FEE_GROUPS: [string, RegExp][] = [
  ["Hoa hồng sàn", /^Phí hoa hồng của TikTok Shop$/],
  ["Phí giao dịch", /^Phí giao dịch$/],
  ["Chương trình voucher, hoàn tiền thưởng", /^Phí dịch vụ (?:Voucher Xtra|hoàn tiền thưởng|SFR|SFP|Flash Sale|Ưu đãi đặc biệt trên LIVE|Chương trình EAMS)$/],
  ["Hoa hồng creator", /^Hoa hồng liên kết$|^Hoa hồng liên kết Quảng cáo cửa hàng$|^Hoa hồng của đối tác liên kết$/],
  ["Vận chuyển shop chịu", /^Phí vận chuyển của người bán$/],
  ["Xử lý đơn", /^Phí xử lý đơn hàng$/],
  ["Thuế", /^Thuế (?:GTGT|TNCN) do TikTok Shop khấu trừ$/]
];

/** File quyết toán "income_….xlsx": Tài chính → Giao dịch → Đã quyết toán → Xuất. Chỉ lưu tổng từng loại phí. */
export function parseTikTokSettlement(sheet: unknown[][]): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => (r ?? []).map(s).includes(FEE_TOTAL));
  if (hi < 0) throw new Error('Không tìm thấy cột "Tổng phí". File lấy ở Tài chính → Giao dịch → Đã quyết toán → Xuất (để Seller Center tiếng Việt).');
  const head = sheet[hi].map(s), ix = (c: string) => head.indexOf(c);
  const missing = [FEE_SALES, FEE_SETTLED, FEE_KIND].filter((c) => ix(c) < 0);
  if (missing.length) throw new Error(`File quyết toán thiếu cột ${missing.join(", ")}.`);
  const sums = new Map<string, number>(FEE_GROUPS.map(([g]) => [g, 0]));
  const dates: string[] = [];
  let sales = 0, total = 0, orders = 0;
  for (const r of sheet.slice(hi + 1)) {
    const d = s(r?.[ix(FEE_SETTLED)]).match(/^(\d{4})[/-](\d{2})[/-](\d{2})/);
    if (!d) continue;
    dates.push(`${d[1]}-${d[2]}-${d[3]}`);
    sales += n(r[ix(FEE_SALES)]); total -= n(r[ix(FEE_TOTAL)]);
    if (/đơn hàng/i.test(s(r[ix(FEE_KIND)])) && n(r[ix(FEE_SALES)]) > 0) orders++;
    for (const [g, re] of FEE_GROUPS) head.forEach((h, i) => { if (re.test(h)) sums.set(g, sums.get(g)! - n(r[i])); });
  }
  if (!dates.length) throw new Error("File quyết toán không có giao dịch nào.");
  dates.sort();
  const start = dates[0], end = dates[dates.length - 1];
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File quyết toán phủ nhiều tháng (${start} đến ${end}). Chọn đúng một tháng rồi xuất lại.`);
  const rest = total - [...sums.values()].reduce((a, b) => a + b, 0);
  const rows: Row[] = [
    { t: "base", sales: Math.round(sales), orders },
    ...[...sums, ["Phí khác", rest] as [string, number]].filter(([, v]) => Math.round(v) !== 0).map(([name, v]) => ({ t: "fee", name, amount: Math.round(v) }))
  ];
  const first = `${start.slice(0, 7)}-01`;
  return { periodLabel: `${first} ~ ${end}`, periodStart: first, periodEnd: end, columns: ["t", "name", "amount", "sales", "orders"].map((k) => ({ key: k, label: k })), rows };
}

