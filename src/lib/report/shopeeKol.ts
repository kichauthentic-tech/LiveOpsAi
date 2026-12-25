import { t } from "../displayLang";
import { fmtFixed, fmtVndShort } from "../format";
import type { IssueItem } from "./brandHighlights";

// Phần KOL của Report Tháng Shopee (25/12), dựng từ file "AMSAffiliatePerformance". Câu hỏi chính: doanh thu KOL đổi vì KOL cũ bán
// ít đi, hay vì đổi người. Hàm thuần. Doanh thu ở đây do trang KOL của Shopee ghi nhận, CHỒNG lên các kênh của Shop Stats ⇒ không cộng.

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export interface KolItem { id: string; name: string; sales: number; orders: number }
export interface ShopeeKol {
  /** Kỳ của file; chỉ so hai tháng khi cả hai trọn tháng. */
  start: string;
  end: string;
  sales: number;
  orders: number;
  buyers: number;
  newBuyers: number;
  /** Mọi KOL có doanh thu, bán nhiều trước. Giữ đủ để tháng sau dò ai còn, ai mất. */
  list: KolItem[];
}

export function buildShopeeKol(rows: Row[] | undefined, period: { start: string; end: string } | null): ShopeeKol | null {
  const xs = (rows ?? []).filter((r) => r.t === "kol" && num(r.sales) > 0);
  if (!xs.length || !period) return null;
  const sum = (k: string) => xs.reduce((a, r) => a + num(r[k]), 0);
  return {
    ...period, sales: sum("sales"), orders: sum("orders"), buyers: sum("buyers"), newBuyers: sum("newBuyers"),
    list: xs.map((r) => ({ id: str(r.id), name: str(r.name), sales: num(r.sales), orders: num(r.orders) })).sort((a, b) => b.sales - a.sales)
  };
}

const whole = (k: ShopeeKol) => k.start.endsWith("-01") && Number(k.end.slice(8)) === new Date(Number(k.end.slice(0, 4)), Number(k.end.slice(5, 7)), 0).getDate();

export interface KolMoves {
  prevCount: number;
  prevSales: number;
  /** Bán được tháng trước, tháng này không đơn nào. */
  lost: { count: number; sales: number; top: KolItem[] };
  fresh: { count: number; sales: number };
  kept: { count: number; prev: number; cur: number };
  /** Số người dừng vượt xa mức tự nhiên. Phần lớn KOL chỉ có 1–2 đơn, nên không làm gì cũng có người về 0. */
  unusual: boolean;
}

export function kolMoves(cur: ShopeeKol | null | undefined, prev: ShopeeKol | null | undefined): KolMoves | null {
  if (!cur || !prev || !whole(cur) || !whole(prev)) return null;
  const [now, before] = [new Map(cur.list.map((x) => [x.id, x])), new Map(prev.list.map((x) => [x.id, x]))];
  const sales = (xs: KolItem[]) => xs.reduce((a, x) => a + x.sales, 0);
  const lost = prev.list.filter((x) => !now.has(x.id)), fresh = cur.list.filter((x) => !before.has(x.id)), kept = cur.list.filter((x) => before.has(x.id));
  // Nếu mỗi KOL giữ nguyên sức bán, khả năng về 0 đơn là e^-đơn (Poisson).
  const zero = prev.list.map((x) => Math.exp(-Math.max(1, x.orders)));
  const expect = zero.reduce((a, p) => a + p, 0), sd = Math.sqrt(zero.reduce((a, p) => a + p * (1 - p), 0));
  return {
    prevCount: prev.list.length, prevSales: prev.sales,
    lost: { count: lost.length, sales: sales(lost), top: lost.slice(0, 6) },
    fresh: { count: fresh.length, sales: sales(fresh) },
    kept: { count: kept.length, prev: kept.reduce((a, x) => a + before.get(x.id)!.sales, 0), cur: sales(kept) },
    unusual: lost.length >= 3 && lost.length > expect + 2 * sd
  };
}

export function kolSentence(k: ShopeeKol, m: KolMoves | null, prevLabel: string): string {
  const n = k.list.length;
  if (!m) return t(`${n} KOL ra ${fmtFixed(k.orders)} đơn, ${fmtVndShort(k.sales)}.`, `${n} KOLs brought ${fmtFixed(k.orders)} orders, ${fmtVndShort(k.sales)}.`);
  const head = t(`${n} KOL ra đơn, ${prevLabel} có ${m.prevCount}; doanh thu ${fmtVndShort(m.prevSales)} → ${fmtVndShort(k.sales)}.`, `${n} KOLs brought orders vs ${m.prevCount} in ${prevLabel}; sales ${fmtVndShort(m.prevSales)} → ${fmtVndShort(k.sales)}.`);
  return m.lost.count > 0 ? `${head} ${t(`${m.lost.count} KOL bán được ở ${prevLabel} không ra đơn nào tháng này.`, `${m.lost.count} KOLs who sold in ${prevLabel} brought no order this month.`)}` : head;
}

/** Việc tháng sau: gọi lại KOL đã bán được. Chỉ báo khi người dừng nhiều bất thường VÀ KOL mới chưa bù nổi. */
export function kolIssue(m: KolMoves | null, prevLabel: string, owned: boolean): (IssueItem & { impact: number }) | null {
  if (!m?.unusual || m.fresh.sales >= m.lost.sales) return null;
  const n = m.lost.top.length, back = Math.ceil(n / 2);
  return {
    impact: m.lost.top.reduce((a, x) => a + x.sales, 0) / 2,
    text: t(`${m.lost.count} KOL Shopee bán được ở ${prevLabel} không ra đơn nào tháng này (${fmtVndShort(m.lost.sales)}); KOL mới bù ${fmtVndShort(m.fresh.sales)}.`, `${m.lost.count} Shopee KOLs who sold in ${prevLabel} brought no order this month (${fmtVndShort(m.lost.sales)}); new KOLs made up ${fmtVndShort(m.fresh.sales)}.`),
    fix: t(`Nhắn lại ${n} KOL bán nhiều nhất trong nhóm này, hẹn video hoặc phiên live mới.`, `Contact the top ${n} KOLs in this group again and agree on a new video or session.`),
    owner: owned ? "YFB" : "Brand",
    goal: t(`${back} trong ${n} KOL ra đơn trở lại`, `${back} of ${n} KOLs selling again`)
  };
}
