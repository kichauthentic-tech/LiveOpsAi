import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { affPeriodEnd, type AffChannel, type AffStatus } from "./affiliateOrders";

// File đơn affiliate Shopee "SellerConversionReport_<lúc tải>.csv" (27/12/2026): Tăng Đơn Cùng KOL → Báo cáo chuyển đổi → Xuất dữ liệu, đúng một tháng.
// Dòng lưu lên cùng khuôn với đơn affiliate TikTok (affiliateOrders.ts), KHÔNG có mã đơn. File không có mã video, mã live.
//
// Đã đối chiếu với file thật của Franklin (27/12), T10 và T11:
// - "Giá trị đặt hàng" của dòng hủy = 0, số tiền bị hủy nằm ở "Số tiền hoàn" ⇒ GMV = hai cột cộng lại, để gồm cả đơn hủy như TikTok (user chốt 27/12).
// - Phần không hủy, bỏ dòng "Không hợp lệ", khớp file KOL từng đồng (GMV, đơn, hoa hồng).
// - "Chi phí" = hoa hồng × 1,08; ở đây lấy hoa hồng cho khớp file KOL.
// Seller Centre lúc hiện tiếng Việt lúc tiếng Anh, file xuất theo ngôn ngữ đó ⇒ nhận cả hai.

type Row = Record<string, unknown>;
const COLS = {
  id: ["Mã đơn hàng", "Order id"], status: ["Trạng thái đơn hàng", "Order Status"], valid: ["Trạng thái gian lận", "Verified Status"], at: ["Thời gian đặt hàng", "Order Time"],
  pid: ["Mã sản phẩm", "Item id"], product: ["Tên sản phẩm", "Item Name"], qty: ["Số lượng", "Qty"], name: ["Tên đối tác", "Affiliate Name"], who: ["Tài khoản Tiếp thị liên kết", "Affiliate Username"],
  value: ["Giá trị đặt hàng(₫)", "Purchase Value(₫)"], refund: ["Số tiền hoàn(₫)", "Refund Amount(₫)"], fee: ["Hoa hồng Xtra trên sản phẩm(₫)", "Item Brand Commission(₫)"],
  channel: ["Kênh", "Channel"], deduct: ["Trạng thái khấu trừ", "Deduction Status"], campaign: ["Loại chiến dịch", "Campaign Type"]
} as const;
type Col = keyof typeof COLS;

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).normalize("NFC").replace(/^\uFEFF/, "").trim());
const n = (v: unknown): number => { const x = Number(s(v).replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };

export const SHOPEE_AFF_LABEL = "Đơn affiliate";
export const SHOPEE_AFF_HINT = 'Tăng Đơn Cùng KOL → Báo cáo chuyển đổi, chọn đúng một tháng → Xuất dữ liệu (file "SellerConversionReport_….csv").';

/** Mọi đơn T10–T12 của Franklin đều ghi "Chiến dịch mở rộng" / "Seller Open Campaign"; loại nào khác hai tên này là chiến dịch mời riêng. */
const isTarget = (v: string): boolean => !!v && !/mở rộng|open/i.test(v);

export const isShopeeAffOrders = (rows: unknown[][]): boolean => {
  const head = (rows[0] ?? []).map(s), has = (k: Col) => COLS[k].some((c) => head.includes(c));
  return has("id") && has("who") && has("valid");
};

export function shopeeAffChannel(v: string): AffChannel {
  if (/^shopee\s*video/i.test(v)) return "video";
  if (/^shopee\s*live/i.test(v)) return "live";
  if (/facebook|messenger/i.test(v)) return "facebook";
  if (/zalo|instagram|tiktok|youtube|threads/i.test(v)) return "social";
  if (/website|google|shopback|code sharing/i.test(v)) return "web";
  return "other";
}
/** Đơn hủy xét trước: đơn vừa hủy vừa "Không hợp lệ" là đơn hủy. "Không hợp lệ" = Shopee không công nhận là đơn affiliate, không trả hoa hồng. */
export function shopeeAffStatus(status: string, valid: string, deduct: string): AffStatus {
  if (/hủy|huỷ|cancel/i.test(status)) return "void";
  if (/không hợp lệ|invalid/i.test(valid)) return "invalid";
  if (/chờ thanh toán|chưa thanh toán|unpaid/i.test(status)) return "unpaid";
  if (/hoàn thành|completed/i.test(status)) return /chờ|pending/i.test(deduct) ? "pending" : "settled";
  if (/chờ|đang|pending|process|ship/i.test(status)) return "pending";
  return "other";
}

/** Đơn khách đặt qua KOL, gồm cả đơn hủy. "Không hợp lệ" không phải đơn affiliate. */
export const shopeeAffStatusCounts = (st: unknown): boolean => st !== "invalid";

export function parseShopeeAffiliateOrders(sheet: unknown[][], today: string, fileName = ""): ParsedDataRawImport {
  const head = (sheet[0] ?? []).map(s);
  const at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => (names as readonly string[]).includes(h))])) as Record<Col, number>;
  const missing = (Object.keys(COLS) as Col[]).filter((k) => at[k] < 0 && k !== "campaign").map((k) => COLS[k][0]);
  if (missing.length) throw new Error(`File đơn affiliate thiếu cột ${missing.join(", ")}.`);

  const lines = sheet.slice(1).flatMap((r) => {
    const get = (k: Col) => (at[k] < 0 ? "" : s(r?.[at[k]])), id = get("id"), d = get("at").slice(0, 10);
    return id && /^\d{4}-\d{2}-\d{2}$/.test(d) ? [{ id, d, get, st: shopeeAffStatus(get("status"), get("valid"), get("deduct")) }] : [];
  });
  if (!lines.length) throw new Error("File không có đơn nào. Kiểm tra lại khoảng ngày rồi xuất lại.");
  const dates = lines.map((l) => l.d).sort(), month = dates[0].slice(0, 7), last = dates[dates.length - 1];
  if (last.slice(0, 7) !== month) throw new Error(`File phủ nhiều tháng (${dates[0]} đến ${last}). Mỗi tháng một file.`);

  // Đơn nhiều món là nhiều dòng, có khi chỉ hủy một món: đếm đơn ở dòng còn giữ, không có mới tới dòng hủy.
  const rank = (st: AffStatus) => (st === "void" ? 1 : st === "invalid" ? 2 : 0), lead = new Map<string, (typeof lines)[number]>();
  for (const l of lines) { const o = lead.get(l.id); if (!o || rank(l.st) < rank(o.st)) lead.set(l.id, l); }

  const sums = new Map<string, Row>();
  const put = (l: (typeof lines)[number], st: AffStatus, count: number, items: number, gmv: number, fee: number) => {
    const key = { d: l.d, who: l.get("who") || l.get("name"), name: l.get("name"), ch: shopeeAffChannel(l.get("channel")), cid: "", pid: l.get("pid"), product: l.get("product"), st, ...(isTarget(l.get("campaign")) ? { target: 1 } : {}) };
    const k = JSON.stringify(key), o = sums.get(k) ?? { ...key, n: 0, items: 0, gmv: 0, est: 0, act: 0 };
    o.n = n(o.n) + count; o.items = n(o.items) + items; o.gmv = n(o.gmv) + gmv; o.est = n(o.est) + fee;
    if (st === "settled") o.act = n(o.act) + fee;
    sums.set(k, o);
  };
  for (const l of lines) {
    const value = n(l.get("value")), refund = n(l.get("refund")), count = lead.get(l.id) === l ? 1 : 0;
    if (l.st === "void") put(l, "void", count, n(l.get("qty")), value + refund, 0);
    else {
      put(l, l.st, count, n(l.get("qty")), value, n(l.get("fee")));
      // Đơn còn giữ mà có tiền hoàn: ba file của Franklin chưa gặp, hiểu như dòng hủy (giá trị đặt hàng đã trừ phần hoàn).
      if (refund > 0) put(l, "void", 0, 0, refund, 0);
    }
  }
  const rows = [...sums.values()].sort((a, b) => String(a.d).localeCompare(String(b.d)));
  for (const r of rows) for (const k of ["gmv", "est", "act"]) r[k] = Math.round(n(r[k]));
  // Tên file có giờ tải: tháng khép hay chưa tính theo lúc tải, không theo lúc nạp vào app.
  const p = fileName.match(/_(\d{4})(\d{2})(\d{2})\d{4}\b/), start = `${month}-01`, end = affPeriodEnd(month, p ? `${p[1]}-${p[2]}-${p[3]}` : today, last);
  const label: Record<string, string> = { d: "Ngày", who: "Tài khoản KOL", name: "KOL", ch: "Kênh", cid: "ID nội dung", pid: "ID sản phẩm", product: "Sản phẩm", st: "Trạng thái", n: "Đơn", items: "Số món", gmv: "GMV", est: "Hoa hồng", act: "Hoa hồng đã trừ" };
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns: Object.entries(label).map(([key, l]) => ({ key, label: l })), rows };
}
