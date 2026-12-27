import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "../dataraw/parseDataRawExcel";
import { eachDay } from "../dateUtils";
import { monthEndIso } from "../refundStatus";

// Tab Khách hàng của Analytics (27/12/2026): khách mới và khách quen, một tháng × một sàn. Hai sàn không cộng vào nhau.
//   TikTok: trang "Phân tích khách hàng" không có nút Xuất ⇒ file CSV do `.claude/skills/cap-nhat-so-lieu-thang/scripts/customers.js`
//           ghi ra (loại `tiktok_customers`): số cả kỳ, từng ngày, và sản phẩm / phiên live / video kéo khách vào.
//   Shopee: người mua mới / hiện tại đã có trong Shop Stats; doanh số theo nhóm và theo tầm giá ở Sales Composition.
// Số người là số KHÔNG TRÙNG trong kỳ: khách quen mua hai tháng được đếm ở cả hai ⇒ không cộng các tháng với nhau.

type Row = Record<string, unknown>;
const num = (v: unknown): number => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/[\s,]/g, "")); return Number.isFinite(x) ? x : 0; };
const text = (v: unknown): string => String(v ?? "").normalize("NFC").trim();

export const CUSTOMER_COLS = ["Từ ngày", "Đến ngày", "Phần", "Nhóm", "Mã", "Tên", "Số khách", "Doanh thu"] as const;

export function parseCustomers(sheet: unknown[][]): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => text(r?.[0]) === CUSTOMER_COLS[0]);
  if (hi < 0) throw new Error('Không thấy cột "Từ ngày". Chọn file "khach-hang_TikTok_….csv".');
  const head = sheet[hi].map(text), missing = CUSTOMER_COLS.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File khách hàng thiếu cột ${missing.join(", ")}.`);
  const rows = sheet.slice(hi + 1).filter((r) => text(r?.[head.indexOf("Phần")])).map((r): Row => Object.fromEntries(CUSTOMER_COLS.map((c, i) => [c, i < 6 ? text(r[head.indexOf(c)]) : num(r[head.indexOf(c)])])));
  if (!rows.some((r) => r["Phần"] === "Tổng")) throw new Error("File khách hàng không có dòng tổng.");
  const start = String(rows[0]["Từ ngày"]), end = String(rows[0]["Đến ngày"]);
  if (!/^\d{4}-\d{2}-01$/.test(start) || start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`Kỳ ${start} đến ${end}. Cần chọn từ ngày 1.`);
  const columns: DataRawColumn[] = CUSTOMER_COLS.map((c) => ({ key: c, label: c }));
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows };
}

/** fresh = khách mới (mua lần đầu), back = khách quen (đã từng mua). */
export type Side = "fresh" | "back";
/** `gmv` null = sàn hoặc file đang có không cho biết. */
/** `of` = số người trong chính file có `gmv`, khi file đó khác file cho `n` (có thể lệch ngày cuối). */
export interface Group { n: number; gmv: number | null; of?: number }
export interface Pull { kind: "product" | "live" | "video"; side: Side; id: string; name: string; n: number }
export interface CustomerBook {
  from: string; to: string; days: number;
  fresh: Group; back: Group;
  daily: { date: string; fresh: number; back: number }[];
  /** Sản phẩm, phiên live, video kéo khách vào. Một người có thể nằm ở nhiều dòng. Chỉ TikTok có. */
  pulls: Pull[];
  /** Người theo dõi shop: cách chia khác của cùng doanh thu, không cộng với khách mới / khách quen. Chỉ TikTok có. */
  followers: { fresh: Group; old: Group } | null;
  /** Số người mua theo tầm giá, `share` = % người mua. Một người mua ở hai tầm thì nằm ở cả hai ⇒ không cộng. Chỉ Shopee có. */
  prices: { band: string; buyers: number; share: number }[];
  /** Quà tặng Shopee bị ghi giá, đang lẫn trong doanh số. */
  gifts: number;
}

const spanOf = (month: string, until: string | null) => {
  const from = `${month}-01`, last = monthEndIso(month), to = until && until < last ? until : last;
  return { from, to, days: eachDay(from, to).length };
};

const SIDE: Record<string, Side> = { "Khách mới": "fresh", "Khách mua tiếp": "back" };
const KIND: Record<string, Pull["kind"]> = { "Sản phẩm": "product", LIVE: "live", Video: "video" };
export function customersFromTikTok(rows: Row[], month: string, until: string | null): CustomerBook | null {
  const total = (g: string): Group | null => { const r = rows.find((x) => x["Phần"] === "Tổng" && x["Nhóm"] === g); return r ? { n: num(r["Số khách"]), gmv: num(r["Doanh thu"]) } : null; };
  const fresh = total("Khách mới"), back = total("Khách mua tiếp"), follow = total("Người theo dõi mới"), old = total("Người theo dõi cũ");
  if (!fresh || !back) return null;
  const daily = new Map<string, { date: string; fresh: number; back: number }>();
  const pulls: Pull[] = [];
  for (const r of rows) {
    const side = SIDE[text(r["Nhóm"])], kind = KIND[text(r["Phần"])], n = num(r["Số khách"]);
    if (!side) continue;
    if (r["Phần"] === "Ngày") { const date = text(r["Mã"]), d = daily.get(date) ?? { date, fresh: 0, back: 0 }; d[side] += n; daily.set(date, d); }
    else if (kind && n > 0) pulls.push({ kind, side, id: text(r["Mã"]), name: text(r["Tên"]), n });
  }
  return { ...spanOf(month, until), fresh, back, daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)), pulls: pulls.sort((a, b) => b.n - a.n), followers: follow && old ? { fresh: follow, old } : null, prices: [], gifts: 0 };
}

export function customersFromShopee(stats: Row[], mix: Row[], month: string, until: string | null): CustomerBook | null {
  const t = stats.find((r) => r.t === "total");
  if (!t || (!num(t.newBuyers) && !num(t.oldBuyers))) return null;
  const sales = (name: string) => { const r = mix.find((x) => x.t === "buyerGroup" && x.basis === "placed" && x.name === name); return r ? { gmv: num(r.sales), of: num(r.buyers) } : { gmv: null }; };
  const span = spanOf(month, until);
  return {
    ...span, fresh: { n: num(t.newBuyers), ...sales("new") }, back: { n: num(t.oldBuyers), ...sales("existing") },
    daily: stats.filter((r) => r.t === "day" && String(r.date) >= span.from && String(r.date) <= span.to).map((r) => ({ date: String(r.date), fresh: num(r.newBuyers), back: num(r.oldBuyers) })).sort((a, b) => a.date.localeCompare(b.date)),
    pulls: [], followers: null,
    prices: mix.filter((r) => r.t === "price" && r.basis === "placed" && num(r.buyers) > 0).map((r) => ({ band: text(r.band), buyers: num(r.buyers), share: num(r.buyerShare) })),
    gifts: Math.max(stats.reduce((a, r) => a + (r.t === "gift" ? num(r.sales) : 0), 0), num(t.giftSales))
  };
}

/** Phần trăm người mua là khách mới. */
export const freshShare = (b: CustomerBook): number | null => (b.fresh.n + b.back.n > 0 ? (b.fresh.n / (b.fresh.n + b.back.n)) * 100 : null);
/** Mỗi người chi bao nhiêu. Lẫn quà tặng hơn 10% doanh số thì không tính: quà ghi giá cao làm sai hẳn. */
export function spendEach(b: CustomerBook, side: Side): number | null {
  const g = b[side], all = (b.fresh.gmv ?? 0) + (b.back.gmv ?? 0);
  const n = g.of ?? g.n;
  return g.gmv == null || !n || b.gifts > all * 0.1 ? null : g.gmv / n;
}
/** Phần trăm doanh thu đến từ người theo dõi shop. */
export function followerShare(b: CustomerBook): number | null {
  const all = (b.fresh.gmv ?? 0) + (b.back.gmv ?? 0);
  return b.followers && all > 0 ? (((b.followers.fresh.gmv ?? 0) + (b.followers.old.gmv ?? 0)) / all) * 100 : null;
}
/** Một ngày chiếm từ 1/5 khách mới của kỳ: trung bình ngày campaign lúc đó chỉ phản ánh ngày này. Kỳ dưới 10 ngày không xét. */
export function peakDay(b: CustomerBook): { date: string; n: number; share: number } | null {
  const all = b.daily.reduce((a, d) => a + d.fresh, 0), top = [...b.daily].sort((x, y) => y.fresh - x.fresh)[0];
  return b.daily.length >= 10 && all > 0 && top.fresh / all >= 0.2 ? { date: top.date, n: top.fresh, share: (top.fresh / all) * 100 } : null;
}
/** Khách mới mỗi ngày: ngày campaign so với ngày thường. null khi thiếu một trong hai loại ngày. */
export function campFresh(b: CustomerBook, isCamp: (date: string) => boolean): { camp: number; normal: number } | null {
  const c = b.daily.filter((d) => isCamp(d.date)), o = b.daily.filter((d) => !isCamp(d.date));
  const avg = (l: typeof c) => l.reduce((a, d) => a + d.fresh, 0) / l.length;
  return c.length && o.length ? { camp: avg(c), normal: avg(o) } : null;
}

/** Tên sản phẩm trên sàn dài và giống nhau ở phần đầu ⇒ giữ phần đầu gọn và phần cuối (màu, cỡ). Hai món ra cùng một tên thì trả tên đủ. */
export function shortProducts(names: string[], brand: string): Map<string, string> {
  const drop = new RegExp(`(^|\\s)${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`, "gi");
  const short = (name: string) => {
    const parts = name.split(/\s+[|–-]\s+/).map((p) => p.replace(drop, " ").replace(/(^|\s)(chính hãng|nam nữ)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!parts.length) return name;
    const tail = parts.length > 1 ? parts[parts.length - 1] : "";
    return tail && tail.length <= 28 ? `${parts[0]}, ${tail}` : parts[0];
  };
  const out = new Map(names.map((n) => [n, short(n)])), seen = new Map<string, number>();
  for (const v of out.values()) seen.set(v, (seen.get(v) ?? 0) + 1);
  for (const [n, v] of out) if (seen.get(v)! > 1) out.set(n, n);
  return out;
}
