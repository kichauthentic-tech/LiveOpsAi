import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { addDays } from "../dateUtils";
import { monthEndIso } from "../refundStatus";

// File đơn affiliate TikTok (27/12/2026): Trung tâm liên kết → Đơn hàng liên kết → Xuất đơn hàng, chọn đúng một tháng ("affiliate_orders_….csv/xlsx").
// Nguồn của GMV, đơn hủy và hoa hồng ở màn Affiliate. Trạng thái đơn còn đổi sau khi tháng khép ⇒ tải lại thì thay cả tháng.
// Đếm ngay trong trình duyệt: dòng lưu lên gộp theo ngày × creator × kênh × nội dung × sản phẩm × trạng thái, KHÔNG có mã đơn.
//
// Đã đối chiếu với file thật của Franklin (27/12): "Số tiền thanh toán" cộng mọi trạng thái = "GMV nhờ nhà sáng tạo" của TikTok (19–25/12 khớp từng đồng);
// "Không đủ điều kiện" = đơn hủy hoặc trả hàng (106/106 đơn khớp trạng thái trong file đơn của shop).

type Row = Record<string, unknown>;
/** card, external chỉ TikTok có; facebook, social, web chỉ Shopee có (link KOL chia sẻ ngoài sàn). */
export type AffChannel = "video" | "live" | "card" | "external" | "facebook" | "social" | "web" | "other";
/** settled = đã trả hoa hồng; pending = chờ trả; unpaid = khách chưa thanh toán (COD); void = hủy hoặc trả hàng; invalid = Shopee không công nhận là đơn affiliate. */
export type AffStatus = "settled" | "pending" | "unpaid" | "void" | "invalid" | "other";

const COLS = {
  id: ["ID đơn hàng", "Order ID"], pid: ["ID sản phẩm", "Product ID"], product: ["Tên sản phẩm", "Product Name"], pay: ["Số tiền thanh toán", "Payment Amount"],
  currency: ["Đơn vị tiền tệ", "Currency"], qty: ["Số lượng", "Quantity"], status: ["Trạng thái đơn hàng", "Order Status"], who: ["Tên người dùng nhà sáng tạo", "Creator Username"],
  type: ["Loại nội dung", "Content Type"], cid: ["Id nội dung", "ID nội dung", "Content ID"], est: ["Thanh toán hoa hồng tiêu chuẩn ước tính", "Est. standard commission payment"],
  act: ["Thanh toán hoa hồng thực tế", "Actual Commission Payment"], estAds: ["Thanh toán hoa hồng Quảng cáo cửa hàng ước tính", "Est. Shop Ads commission payment"],
  actAds: ["Thanh toán hoa hồng Quảng cáo cửa hàng thực tế", "Actual Shop Ads commission payment"], at: ["Thời gian đã tạo", "Time Created"]
} as const;
type Col = keyof typeof COLS;

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).normalize("NFC").trim());
/** File ghi số trần: "567000", "44192.5". */
const n = (v: unknown): number => { const x = typeof v === "number" ? v : Number(s(v).replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };

export function affChannel(v: string): AffChannel {
  if (/video/i.test(v)) return "video";
  if (/bên ngoài|external/i.test(v)) return "external";
  if (/trực tiếp|live/i.test(v)) return "live";
  if (/trưng bày|showcase/i.test(v)) return "card";
  return "other";
}
export function affStatus(v: string): AffStatus {
  if (/không đủ điều kiện|ineligible/i.test(v)) return "void";
  if (/chưa thanh toán|unpaid|awaiting payment/i.test(v)) return "unpaid";
  if (/chờ xử lý|pending/i.test(v)) return "pending";
  if (/quyết toán|settled|completed/i.test(v)) return "settled";
  return "other";
}

export const AFF_ORDERS_HINT =
  'Trung tâm liên kết → Đơn hàng liên kết → Xuất đơn hàng, chọn "Thời gian tạo đơn hàng" đúng một tháng, để trống mọi bộ lọc khác (file "affiliate_orders_…"). App chỉ lưu số đếm theo creator và sản phẩm, không lưu mã đơn.';

/** `today` (giờ VN): tháng đã qua thì coi file phủ trọn tháng, tháng đang chạy thì tới hôm qua. File không ghi kỳ đã chọn. */
export function affPeriodEnd(month: string, today: string, lastDate = ""): string {
  if (month < today.slice(0, 7)) return monthEndIso(month);
  const y = addDays(today, -1), end = y.startsWith(month) ? y : `${month}-01`;
  return lastDate > end ? lastDate : end;
}

export function parseAffiliateOrders(sheet: unknown[][], today: string): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => (COLS.id as readonly string[]).includes(s(r?.[0]).replace(/^\uFEFF/, "")));
  if (hi < 0) throw new Error('Không tìm thấy cột "ID đơn hàng". File lấy ở Trung tâm liên kết → Đơn hàng liên kết → Xuất đơn hàng.');
  const head = sheet[hi].map(s);
  const at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => (names as readonly string[]).includes(h))])) as Record<Col, number>;
  const missing = (Object.keys(COLS) as Col[]).filter((k) => at[k] < 0 && !["id", "estAds", "actAds"].includes(k)).map((k) => COLS[k][0]);
  if (missing.length) throw new Error(head.filter(Boolean).length <= 1 ? "File không có đơn nào. Kiểm tra lại khoảng ngày rồi xuất lại." : `File đơn affiliate thiếu cột ${missing.join(", ")}.`);

  const seen = new Set<string>(), sums = new Map<string, Row>(), dates: string[] = [];
  for (const r of sheet.slice(hi + 1)) {
    const get = (k: Col) => (at[k] < 0 ? "" : s(r?.[at[k]]));
    const id = get("id"), m = get("at").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (!id || !m) continue;
    // Shop nước khác (đô la) tải nhầm vào brand Việt Nam: cộng vào là sai cả tháng.
    if (get("currency") !== "VND") throw new Error(`File ghi tiền ${get("currency") || "không rõ"}, không phải VND. Kiểm tra lại đúng shop Việt Nam chưa.`);
    const d = `${m[3]}-${m[2]}-${m[1]}`;
    dates.push(d);
    const key = { d, who: get("who").toLowerCase(), ch: affChannel(get("type")), cid: get("cid"), pid: get("pid"), product: get("product"), st: affStatus(get("status")) };
    const k = JSON.stringify(key), o = sums.get(k) ?? { ...key, n: 0, items: 0, gmv: 0, est: 0, act: 0 };
    // Đơn nhiều món là nhiều dòng: chỉ đếm đơn ở dòng đầu, để cộng cột `n` ra đúng số đơn.
    if (!seen.has(id)) { seen.add(id); o.n = n(o.n) + 1; }
    o.items = n(o.items) + n(get("qty"));
    o.gmv = n(o.gmv) + n(get("pay"));
    o.est = n(o.est) + n(get("est")) + n(get("estAds"));
    o.act = n(o.act) + n(get("act")) + n(get("actAds"));
    sums.set(k, o);
  }
  if (!dates.length) throw new Error("File không có đơn nào. Kiểm tra lại khoảng ngày rồi xuất lại.");
  dates.sort();
  const month = dates[0].slice(0, 7), last = dates[dates.length - 1];
  if (last.slice(0, 7) !== month) throw new Error(`File phủ nhiều tháng (${dates[0]} đến ${last}). Mỗi tháng một file: chọn "Thời gian tạo đơn hàng" đúng một tháng rồi xuất lại.`);
  const rows = [...sums.values()].sort((a, b) => String(a.d).localeCompare(String(b.d)));
  for (const r of rows) for (const k of ["gmv", "est", "act"]) r[k] = Math.round(n(r[k]));
  const start = `${month}-01`, end = affPeriodEnd(month, today, last);
  const label: Record<string, string> = { d: "Ngày", who: "Creator", ch: "Kênh", cid: "ID nội dung", pid: "ID sản phẩm", product: "Sản phẩm", st: "Trạng thái", n: "Đơn", items: "Số món", gmv: "GMV", est: "Hoa hồng ước tính", act: "Hoa hồng đã trả" };
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns: Object.entries(label).map(([key, l]) => ({ key, label: l })), rows };
}
