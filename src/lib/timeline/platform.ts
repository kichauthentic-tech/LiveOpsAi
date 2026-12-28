import type { CampaignRow } from "../dataraw/platformCampaigns";
import { addDays } from "../dateUtils";
import { between, overlaps } from "./build";
import { daysBetween, dm, mil, vn } from "./dates";
import type { Finding, FlashSlot, TimelineBar, TimelineDay } from "./types";

// Campaign shop đăng ký với sàn, và khung Flash Sale của shop → thanh trên trục ngày + nhận xét.
//   • Voucher sàn: mỗi đợt (cùng ngày bắt đầu, kết thúc) một thanh. Đơn lấy ở bảng điều khiển chiến dịch, sàn không ghi cho mọi đợt.
//   • Tên đăng ký tiếng Việt, tên trong bảng kết quả tiếng Anh ⇒ ghép theo ngày, không ghép theo tên.
//   • Đơn của đợt là cả đợt, không tách theo tháng.

const date = (t: string) => t.slice(0, 10);
const TAG = /(?<!\d)(\d{1,2}\.\d{1,2})(?!\d)|black friday|payday/i;
const title = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);
/** Bỏ nhãn trong ngoặc, năm, và phần quảng cáo sau tên. */
export const campaignName = (s: string): string => {
  const x = s.replace(/【[^】]*】|\[[^\]]*\]/g, " ").replace(/\s*-+\s*năm \d{4}.*$/i, "").split(/\s+[l|]\s+|\s+-\s+|\.\s/)[0].replace(/\s+/g, " ").trim();
  return title(x || s.trim());
};
const waveTag = (names: string[], start: string): string => {
  const m = names.map((n) => n.match(TAG)?.[0]).find(Boolean);
  return m ? (/\d/.test(m) ? m : m.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())) : `từ ${dm(start)}`;
};

/** Nhiều file (mỗi tháng một) ghi lại cùng một campaign ⇒ giữ bản của file mới nhất. */
export function latestCampaigns(files: { month: string; rows: CampaignRow[] }[]): CampaignRow[] {
  const map = new Map<string, CampaignRow>();
  for (const f of [...files].sort((a, b) => a.month.localeCompare(b.month))) for (const r of f.rows) if (r.t !== "pending") map.set(`${r.t}|${r.name}|${r.start}`, r);
  return [...map.values()];
}

/** Mọi campaign trong file, gồm cả các đợt trước kỳ xem (để so). `asOf` = ngày lấy số. */
export function platformBars(rows: CampaignRow[], asOf: string): TimelineBar[] {
  const out: TimelineBar[] = [];
  const waves: { start: string; end: string; regs: CampaignRow[]; results: CampaignRow[] }[] = [];
  const waveOf = (r: CampaignRow) => {
    const a = date(r.start), z = date(r.end);
    let w = waves.find((x) => Math.abs(daysBetween(x.start < a ? x.start : a, x.start < a ? a : x.start).length - 1) <= 1 && x.start <= z && x.end >= a);
    if (!w) waves.push((w = { start: a, end: z, regs: [], results: [] }));
    return w;
  };
  for (const r of rows.filter((x) => x.t === "reg")) {
    if (/voucher/i.test(r.name)) { waveOf(r).regs.push(r); continue; }
    const start = date(r.start), end = date(r.end), idle = !!r.products && r.active === 0 && start <= asOf && end >= asOf;
    out.push({
      id: `pf${out.length}`, lane: "platform", name: campaignName(r.name), start, end, orders: null, gmv: null, products: r.products ?? undefined, idle: idle || undefined,
      detail: idle ? `${vn(r.products!)} sản phẩm đã đăng ký đều hết hạn` : r.products && r.products > 1 ? `${vn(r.products)} sản phẩm đăng ký. Sàn không cung cấp số đơn` : "Sàn không cung cấp số đơn"
    });
  }
  for (const r of rows.filter((x) => x.t === "result")) waveOf(r).results.push(r);
  for (const w of waves) {
    const got = w.results.filter((r) => r.orders != null), sum = (k: "orders" | "sales") => got.reduce((a, r) => a + (r[k] ?? 0), 0);
    const regs = w.regs.filter((r) => r.products).map((r) => `${campaignName(r.name)} ${vn(r.products!)} sản phẩm`).join(", ");
    out.push({
      id: `pf${out.length}`, lane: "platform", name: `Voucher sàn ${waveTag([...w.regs, ...w.results].map((r) => r.name), w.start)}`, start: w.start, end: w.end,
      orders: got.length ? sum("orders") : null, gmv: got.length ? sum("sales") : null, products: w.regs.reduce((a, r) => a + (r.products ?? 0), 0) || undefined,
      detail: [regs, got.length ? "" : "Sàn không cung cấp số đơn"].filter(Boolean).join(". ") || undefined
    });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** "2026-12-12 20:00", "2026-12-12 22:00" → { date, from: "20h", to: "22h" }. */
export function flashSlot(start: string, end: string): FlashSlot | null {
  const a = start.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})/), z = end.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})/);
  if (!a || !z) return null;
  // Sàn ghi giờ cuối là 21:59 ⇒ đọc là 22h.
  const h = (m: RegExpMatchArray) => (m[3] === "59" ? `${+m[2] + 1}h` : `${+m[2]}h${m[3] === "00" ? "" : m[3]}`);
  const to = z[1] === a[1] ? h(z) : z[1] === addDays(a[1], 1) && z[2] === "00" ? "24h" : `${h(z)} ${dm(z[1])}`;
  return { date: a[1], from: h(a), to };
}
/** "12/12: 0h–2h, 12h–14h; 13/12: 20h–22h". */
export function slotText(slots: FlashSlot[], max = 6): string {
  const xs = [...slots].sort((a, b) => a.date.localeCompare(b.date) || parseInt(a.from) - parseInt(b.from)), by = new Map<string, string[]>();
  for (const s of xs.slice(0, max)) by.set(s.date, [...(by.get(s.date) ?? []), `${s.from}–${s.to}`]);
  return [...by].map(([d, hs]) => `${dm(d)}: ${hs.join(", ")}`).join("; ") + (xs.length > max ? ` và ${xs.length - max} khung khác` : "");
}
const sum = (a: number | null | undefined, b: number | null | undefined) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

/** Đơn từng ngày của hai phần gộp lại; một phần không tách được thì cả thanh không tách được. */
export function mergeDaily(a?: Record<string, number>, b?: Record<string, number>): Record<string, number> | undefined {
  if (!a || !b) return undefined;
  const out = { ...a };
  for (const [d, n] of Object.entries(b)) out[d] = (out[d] ?? 0) + n;
  return out;
}

/** Các khung ở những ngày liền nhau thành một thanh. */
export function mergeFlash(raw: TimelineBar[]): TimelineBar[] {
  const out: TimelineBar[] = [];
  for (const b of [...raw].sort((x, y) => x.start.localeCompare(y.start) || x.end.localeCompare(y.end))) {
    const cur = out[out.length - 1];
    if (!cur || b.start > addDays(cur.end, 1)) { out.push({ ...b }); continue; }
    if (b.end > cur.end) { cur.end = b.end; cur.endEstimated = b.endEstimated; }
    if (b.name !== cur.name) cur.name = "Flash Sale";
    cur.orders = sum(cur.orders, b.orders); cur.gmv = sum(cur.gmv, b.gmv);
    cur.views = sum(cur.views, b.views) ?? undefined; cur.clicks = sum(cur.clicks, b.clicks) ?? undefined;
    // Vài khung kéo qua nhiều ngày không xếp được vào ngày nào: giữ phần biết được, `orders` vẫn là đủ.
    cur.daily = cur.daily || b.daily ? mergeDaily(cur.daily ?? {}, b.daily ?? {}) : undefined;
    cur.lifetime = cur.lifetime || b.lifetime;
    cur.slots = [...(cur.slots ?? []), ...(b.slots ?? [])];
    cur.count = (cur.count ?? 1) + (b.count ?? 1);
  }
  return out.map((b) => (b.slots?.length ? { ...b, detail: slotText(b.slots) } : b));
}

export interface FlashDay { orders: number; sales: number; views: number; clicks: number }
/** Shopee: giờ của từng khung lấy ở danh sách khung, đơn lấy ở file Flash Sale theo ngày. */
export function shopeeFlashBars(rows: CampaignRow[], days: Map<string, FlashDay>): TimelineBar[] {
  const by = new Map<string, FlashSlot[]>();
  for (const r of rows) if (r.t === "slot") { const s = flashSlot(r.start, r.end); if (s) by.set(s.date, [...(by.get(s.date) ?? []), s]); }
  // Khung hiện trên sàn trước giờ mở vài ngày: lượt xem, nhấp của ngày không có khung thuộc về khung kế tiếp.
  const open = [...by.keys()].sort(), early = new Map<string, { views: number; clicks: number }>();
  for (const [d, v] of days) {
    if (by.has(d) || !(v.views || v.clicks) || !open.length) continue;
    const to = open.find((x) => x > d) ?? open[open.length - 1], e = early.get(to) ?? { views: 0, clicks: 0 };
    early.set(to, { views: e.views + v.views, clicks: e.clicks + v.clicks });
  }
  return mergeFlash([...by].map(([d, slots], i) => {
    const v = days.get(d), e = early.get(d);
    return { id: `fs${i}`, lane: "flash", name: "Flash Sale", start: d, end: d, orders: v ? v.orders : null, gmv: v ? v.sales : null, ...(v ? { daily: { [d]: v.orders } } : {}), views: v && v.views + (e?.views ?? 0), clicks: v && v.clicks + (e?.clicks ?? 0), slots, count: slots.length > 1 ? slots.length : undefined };
  }));
}

const ran = (b: TimelineBar) => `${vn(b.orders!)} đơn trong ${daysBetween(b.start, b.end).length} ngày`;

/** Nhận xét về campaign sàn và Flash Sale. `all` gồm cả các đợt trước kỳ. */
export function platformFindings(days: TimelineDay[], all: TimelineBar[], flash: TimelineBar[], gmvName: string, pending = 0): Finding[] {
  if (!days.length) return [];
  const a = days[0].date, z = days[days.length - 1].date, out: Finding[] = [];
  const cut = (b: TimelineBar) => ({ start: b.start < a ? a : b.start, end: b.end > z ? z : b.end });
  const seen = all.filter((b) => overlaps(b, a, z));
  const rated = seen.filter((b) => b.orders != null);
  const now = rated[rated.length - 1];
  if (now) {
    const before = all.filter((b) => b.orders != null && b !== now && b.start < now.start), best = [...before].sort((x, y) => y.orders! - x.orders!)[0];
    const less = !!best && best.orders! >= now.orders! * 2;
    const ds = between(days, now.start, now.end), shop = ds.reduce((t, d) => t + (d.gmv ?? 0), 0), whole = now.start >= a && now.end <= z && ds.every((d) => d.gmv != null);
    const share = whole && shop > 0 ? `, bằng ${vn((now.gmv! / shop) * 100, now.gmv! / shop < 0.1 ? 1 : 0)}% ${gmvName} toàn shop những ngày đó` : "";
    const others = before.filter((b) => b !== best).map((b) => `${b.name.replace("Voucher sàn ", "")} ${vn(b.orders!)} đơn`);
    out.push({
      title: `${now.name} ${less ? "chỉ " : ""}ra ${ran(now)}${less ? `, đợt ${best.name.replace("Voucher sàn ", "")} ra ${ran(best)}` : ""}`,
      body: `Bán được ${mil(now.gmv!)}${share}.${others.length ? ` Các đợt khác: ${others.join(", ")}.` : ""}${now.detail ? ` Đăng ký ${now.detail}.` : ""}`, ...cut(now)
    });
  }
  const idle = seen.filter((b) => b.idle);
  if (idle.length || pending > 0) {
    const names = idle.map((b) => b.name).join(", ");
    out.push({
      title: idle.length ? `${idle.length} campaign sàn còn mở mà shop hết sản phẩm` : `Sàn mời ${vn(pending)} sản phẩm, shop chưa xác nhận`,
      body: idle.length ? `${names}: sản phẩm đã đăng ký đều hết hạn.${pending ? ` Có ${vn(pending)} lời mời của sàn chờ shop xác nhận.` : ""}` : "Đang chờ ở mục Nhiệm vụ chiến dịch trên Seller Center.",
      ...(idle.length ? cut(idle[0]) : { start: z, end: z })
    });
  }
  const zero = flash.filter((b) => b.orders === 0 && overlaps(b, a, z));
  if (zero.length) {
    const n = zero.reduce((t, b) => t + (b.count ?? 1), 0), slots = zero.flatMap((b) => b.slots ?? []);
    const views = zero.reduce((t, b) => t + (b.views ?? 0), 0), clicks = zero.reduce((t, b) => t + (b.clicks ?? 0), 0);
    out.push({
      title: `${n} khung Flash Sale không có đơn nào`,
      body: `${slots.length ? `${slotText(slots)}.` : ""}${views ? ` ${vn(views)} lượt xem, ${vn(clicks)} lượt nhấp.` : ""}`.trim(),
      start: cut(zero[0]).start, end: cut(zero[zero.length - 1]).end
    });
  }
  return out;
}
