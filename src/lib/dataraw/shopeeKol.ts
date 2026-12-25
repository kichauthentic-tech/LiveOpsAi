import type { ParsedDataRawImport } from "./parseDataRawExcel";

// File KOL của Shopee (25/12): Tăng Đơn Cùng KOL → Phân tích Tăng đơn cùng KOL → Xuất dữ liệu, "AMSAffiliatePerformance_<lúc xuất>.csv".
// Mỗi dòng một KOL có doanh thu trong kỳ. File KHÔNG ghi kỳ ở đâu cả ⇒ lấy tháng ops đang chọn trên màn, rồi chặn bằng lúc xuất ở tên file.
// KHÔNG lưu cột hoa hồng và ROI: hai số này không trình brand.

const WIDTH = 11;
/** Đọc theo vị trí: tên cột đổi theo ngôn ngữ Seller Centre, thứ tự thì không. */
const AT = { id: 0, name: 1, account: 2, sales: 3, units: 4, orders: 5, clicks: 6, buyers: 9, newBuyers: 10 } as const;
/** Màn Shopee chỉ cho xem tháng đang chạy và hai tháng liền trước. */
const MONTHS_BACK = 2;

export const isShopeeKolFile = (rows: unknown[][]) => String(rows[0]?.[0] ?? "").trim() === "Affiliate ID" && (rows[0]?.length ?? 0) >= WIDTH;

const num = (v: unknown) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) ? n : 0;
};
const p2 = (n: number) => String(n).padStart(2, "0");
const lastDay = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();

/** Kỳ của file khi biết tháng: tháng đã hết ⇒ trọn tháng; đang giữa tháng ⇒ tới hôm trước ngày xuất (Shopee chưa có số hôm nay). */
export function kolPeriod(fileName: string, month: string): { start: string; end: string } {
  const label = `${month.slice(5)}/${month.slice(0, 4)}`;
  const full = { start: `${month}-01`, end: `${month}-${p2(lastDay(month))}` };
  const m = fileName.match(/_(\d{4})(\d{2})(\d{2})\d{4}/);
  if (!m) return full;
  const taken = `${m[1]}-${m[2]}-${m[3]}`;
  const back = (Number(m[1]) - Number(month.slice(0, 4))) * 12 + Number(m[2]) - Number(month.slice(5, 7));
  if (taken <= full.start) throw new Error(`File KOL xuất ngày ${m[3]}/${m[2]}/${m[1]}, lúc đó tháng ${label} chưa có số. Chọn lại đúng tháng ở góc phải rồi tải lại.`);
  if (back > MONTHS_BACK) throw new Error(`File KOL xuất ngày ${m[3]}/${m[2]}/${m[1]}, lúc đó Shopee không còn cho xem tháng ${label}. Chọn lại đúng tháng ở góc phải rồi tải lại.`);
  return back > 0 ? full : { start: full.start, end: `${month}-${p2(Number(m[3]) - 1)}` };
}

export function parseShopeeKolRows(rows: unknown[][], fileName: string, month: string): ParsedDataRawImport {
  if (!isShopeeKolFile(rows)) throw new Error('Không đúng file KOL Shopee ("AMSAffiliatePerformance_…csv").');
  const { start, end } = kolPeriod(fileName, month);
  const out = rows.slice(1).filter((r) => String(r[AT.id] ?? "").trim()).map((r) => ({
    t: "kol", id: String(r[AT.id]).trim(), name: String(r[AT.name] ?? "").trim() || String(r[AT.account] ?? "").trim(),
    sales: Math.round(num(r[AT.sales])), units: num(r[AT.units]), orders: num(r[AT.orders]), clicks: num(r[AT.clicks]), buyers: num(r[AT.buyers]), newBuyers: num(r[AT.newBuyers])
  }));
  if (!out.length) throw new Error("File KOL không có dòng nào: tháng này chưa KOL nào ra đơn, hoặc Shopee chưa tổng hợp xong.");
  return {
    periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns: Object.keys(out[0]).map((key) => ({ key, label: key })), rows: out,
    summary: { kind: "shopee_kol", warnings: [`File này không ghi tháng, app đang lưu vào tháng ${month.slice(5)}/${month.slice(0, 4)}. Dò số KOL và số đơn ở trên với màn Shopee trước khi lưu.`] }
  };
}
