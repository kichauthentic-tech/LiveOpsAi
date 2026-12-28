import type { ParsedDataRawImport } from "./parseDataRawExcel";

// Đơn TỪNG NGÀY của mỗi khuyến mãi TikTok, và của Flash Sale do TikTok mở (0273). File "don-tung-ngay_TikTok_<tháng>.csv" do
// `.claude/skills/cap-nhat-so-lieu-thang/scripts/promo_days.js` đọc từ trang Phân tích khuyến mãi (sàn không có nút xuất). Mỗi tháng một file.
// Shopee (0274): "don-tung-ngay_Shopee_<tháng>.csv", script promo_days_shopee.js, cùng cột, dòng Kỳ có thêm chữ "Shopee"; không có mã chương trình.
// File Shop Promotion List chỉ có số luỹ kế, không chia ngày được. Mỗi dòng = một khuyến mãi × một ngày có đơn; khuyến mãi không ra đơn
// trong tháng có đúng một dòng, để trống ngày.

export const PROMO_DAY_COLS = ["Phần", "Mã", "Tên", "Loại", "Bắt đầu", "Kết thúc", "Trạng thái", "Ngày", "Đơn", "Doanh số", "Tiền giảm"] as const;
const PART: Record<string, PromoDayRow["t"]> = { "Khuyến mãi": "promo", "Flash Sale TikTok": "flash", "Voucher": "voucher" };

export interface PromoDayRow {
  /** promo = khuyến mãi shop tự tạo; flash = Flash Sale do TikTok mở (đếm theo món trong đơn, không theo đơn); voucher = mã giảm giá Shopee. */
  t: "promo" | "flash" | "voucher";
  id: string;
  name: string;
  type: string;
  /** "2026-12-03 09:57", giờ Việt Nam. Của flash là kỳ của file. */
  start: string;
  end: string;
  status: string;
  /** "" = cả tháng không ra đơn. */
  d: string;
  n: number;
  sales: number;
  cut: number;
}

const cell = (v: unknown): string => String(v ?? "").replace(/^\uFEFF/, "").normalize("NFC").trim();
const num = (v: unknown): number => { const x = Number(cell(v)); return Number.isFinite(x) ? x : 0; };
const isHead = (r: unknown[] | undefined) => PROMO_DAY_COLS.every((c, i) => cell(r?.[i]) === c);

const spanOf = (sheet: unknown[][]) => sheet.find((r) => cell(r?.[0]) === "Kỳ");
/** Chữ ở cột 4 của dòng Kỳ trong file Shopee. */
const SHOPEE_MARK = "Shopee";
export const isShopeePromoDays = (sheet: unknown[][]): boolean => cell(spanOf(sheet)?.[3]) === SHOPEE_MARK && sheet.some(isHead);
export const SHOPEE_PROMO_DAYS_LABEL = "Đơn từng ngày";
export const SHOPEE_PROMO_DAYS_HINT = 'File "don-tung-ngay_Shopee_….csv" do Claude lấy khi bạn nhắn "cập nhật số liệu". Đơn mỗi ngày của từng voucher, giảm giá, combo, quà.';

export function parsePromoDays(sheet: unknown[][], from: "tiktok" | "shopee" = "tiktok"): ParsedDataRawImport {
  const at = sheet.findIndex(isHead), span = spanOf(sheet);
  if (at < 0 || !span) throw new Error('Không đúng khuôn file đơn từng ngày ("don-tung-ngay_TikTok_….csv").');
  const shopee = from === "shopee";
  if (isShopeePromoDays(sheet) !== shopee) throw new Error(`File đơn từng ngày này không phải của ${shopee ? SHOPEE_MARK : "TikTok"}.`);
  const start = cell(span[1]), end = cell(span[2]);
  if (!/^\d{4}-\d{2}-01$/.test(start) || end < start || end.slice(0, 7) !== start.slice(0, 7)) throw new Error(`File đơn từng ngày phải của đúng một tháng, từ ngày 1 (đang là ${start} đến ${end}).`);
  const rows: PromoDayRow[] = [];
  for (const r of sheet.slice(at + 1)) {
    const t = PART[cell(r?.[0])], d = cell(r?.[7]);
    if (!t || (d && (d < start || d > end))) continue;
    rows.push({ t, id: cell(r[1]), name: cell(r[2]), type: cell(r[3]), start: cell(r[4]), end: cell(r[5]), status: cell(r[6]), d, n: num(r[8]), sales: num(r[9]), cut: num(r[10]) });
  }
  if (!shopee && !rows.some((r) => r.t === "flash")) throw new Error("File đơn từng ngày thiếu phần Flash Sale của TikTok, lấy lại đủ hai trang.");
  const keys: (keyof PromoDayRow)[] = ["t", "id", "name", "type", "start", "end", "status", "d", "n", "sales", "cut"];
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns: keys.map((key, i) => ({ key, label: PROMO_DAY_COLS[i] })), rows: rows as unknown as Record<string, unknown>[] };
}

export const readPromoDays = (rows: Record<string, unknown>[]): PromoDayRow[] =>
  rows.filter((r) => r.t === "promo" || r.t === "flash" || r.t === "voucher").map((r) => ({
    t: r.t as PromoDayRow["t"], id: cell(r.id), name: cell(r.name), type: cell(r.type), start: cell(r.start), end: cell(r.end), status: cell(r.status),
    d: cell(r.d), n: num(r.n), sales: num(r.sales), cut: num(r.cut)
  }));
