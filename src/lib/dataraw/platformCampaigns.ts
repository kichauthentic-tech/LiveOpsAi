import type { ParsedDataRawImport } from "./parseDataRawExcel";

// Campaign shop đã đăng ký với sàn (0267): hai sàn cùng một khuôn CSV "campaign-san_<Sàn>_<tháng>.csv", do
// `.claude/skills/cap-nhat-so-lieu-thang/scripts/campaign_san.js` đọc từ Seller Center (sàn không có nút xuất). Mỗi tháng một file.
// File kèm cả các đợt trước đó 100 ngày, để màn so đợt này với đợt trước.

export const CAMPAIGN_COLS = ["Loại", "Tên", "Bắt đầu", "Kết thúc", "Trạng thái", "Sản phẩm", "Còn chạy", "Đơn", "Doanh số"] as const;
export const CAMPAIGN_LABEL = "Campaign sàn";
export const CAMPAIGN_HINT = 'File "campaign-san_….csv" do Claude lấy từ Seller Center khi bạn nhắn "cập nhật số liệu". Campaign đã đăng ký với sàn, đơn của voucher sàn, khung giờ Flash Sale. Màn Analytics dùng.';

/** reg = đã đăng ký; result = đơn của một voucher sàn; slot = một khung Flash Sale của shop; pending = sàn mời, shop chưa xác nhận. */
export type CampaignKind = "reg" | "result" | "slot" | "pending";
const KIND: Record<string, CampaignKind> = { "Đăng ký": "reg", "Kết quả": "result", "Flash sale": "slot", "Chờ xác nhận": "pending" };

export interface CampaignRow {
  t: CampaignKind;
  name: string;
  /** "2026-12-12 20:00", giờ Việt Nam. */
  start: string;
  end: string;
  status: string;
  /** Sản phẩm đã đăng ký; trong đó còn chạy lúc lấy số. null = sàn không cho biết. */
  products: number | null;
  active: number | null;
  orders: number | null;
  sales: number | null;
}

const cell = (v: unknown): string => String(v ?? "").replace(/^\uFEFF/, "").trim();
const num = (v: unknown): number | null => { const s = cell(v); return s !== "" && Number.isFinite(+s) ? +s : null; };
const TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

export const isCampaignFile = (rows: unknown[][]): boolean => rows.some((r) => CAMPAIGN_COLS.every((c, i) => cell(r?.[i]) === c));

export function parseCampaigns(rows: unknown[][]): ParsedDataRawImport {
  const at = rows.findIndex((r) => CAMPAIGN_COLS.every((c, i) => cell(r?.[i]) === c));
  const span = rows.find((r) => cell(r?.[0]) === "Kỳ");
  if (at < 0 || !span) throw new Error('Không đúng khuôn file campaign sàn ("campaign-san_….csv").');
  const start = cell(span[1]), end = cell(span[2]);
  if (!/^\d{4}-\d{2}-01$/.test(start) || end < start || end.slice(0, 7) !== start.slice(0, 7)) throw new Error(`File campaign sàn phải của đúng một tháng, từ ngày 1 (đang là ${start} đến ${end}).`);
  const out: CampaignRow[] = [];
  for (const r of rows.slice(at + 1)) {
    const t = KIND[cell(r?.[0])], a = cell(r?.[2]), z = cell(r?.[3]);
    if (!t || !TIME.test(a) || !TIME.test(z)) continue;
    out.push({ t, name: cell(r[1]), start: a, end: z, status: cell(r[4]), products: num(r[5]), active: num(r[6]), orders: num(r[7]), sales: num(r[8]) });
  }
  // Tháng shop không đăng ký gì vẫn lưu được: "không có" khác với "chưa lấy số".
  if (!out.length) out.push({ t: "pending", name: "", start: `${start} 00:00`, end: `${start} 00:00`, status: "", products: 0, active: null, orders: null, sales: null });
  const columns = ["t", "name", "start", "end", "status", "products", "active", "orders", "sales"].map((key, i) => ({ key, label: CAMPAIGN_COLS[i] }));
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, summary: { kind: "campaigns", warnings: [] }, columns, rows: out as unknown as Record<string, unknown>[] };
}
export const readCampaignRows = (rows: Record<string, unknown>[]): CampaignRow[] =>
  rows.filter((r) => r.t && r.start && r.end).map((r) => ({
    t: r.t as CampaignKind, name: String(r.name ?? ""), start: String(r.start), end: String(r.end), status: String(r.status ?? ""),
    products: num(r.products), active: num(r.active), orders: num(r.orders), sales: num(r.sales)
  }));
