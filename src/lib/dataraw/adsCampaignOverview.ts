import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { CAMP_DAY_BUCKET_ORDER, type CampDayBucket } from "../campaignDays";

// "Campaign overview data" — TikTok Ads Manager, quảng cáo toàn cửa hàng (LIVE GMV Max + Product GMV Max), 1 dòng /
// ngày (migration 0137, 2026-10-05). Hàm thuần — không import supabaseClient, test chạy được không cần .env.
//
// Định dạng đối chiếu bằng 2 file thật (Franklin T9, cùng số, khác ngôn ngữ giao diện TikTok lúc tải):
//   By Day | Cost | SKU orders (Current shop) | Cost per order (Current shop) | Gross revenue (Current shop) | ROI (Current shop) | Currency
//   Theo ngày | Chi phí | Số lượng đơn hàng SKU (Cửa hàng hiện tại) | Chi phí mỗi đơn hàng (…) | Doanh thu gộp (…) | ROI (…) | Tiền tệ
// - Ngày là CHỮ "2026-09-01 00:00:00"; Chi phí/đơn và ROI cũng là chữ ("62770", "10.11") — không đọc 2 cột đó,
//   tự tính lại từ Chi phí/Đơn/Doanh thu.
// - Dòng cuối là dòng tổng, ô đầu "-". Doanh thu ở dòng tổng lệch Σ từng ngày 2đ (TikTok làm tròn) ⇒ so có dung sai.
// - File KHÔNG ghi tên shop ⇒ brand là brand của màn đang tải lên.
// - Doanh thu gộp tính theo đơn gốc TRƯỚC huỷ/hoàn (Franklin T9: 798tr > GMV cả shop 771tr) ⇒ không bao giờ trình
//   bày như "% của GMV".

/** Một phần (LIVE GMV Max hoặc Product GMV Max) của một ngày. `views` = "Số lượt xem phiên LIVE" (chỉ LIVE). */
export interface AdsPart {
  cost: number;
  orders: number;
  revenue: number;
  views?: number;
}

export interface AdsDay {
  date: string; // YYYY-MM-DD
  cost: number;
  orders: number;
  revenue: number;
  /** Chỉ có khi tháng tải bằng 2 file Live + Product campaign data (theo ngày); file "Campaign overview data" không tách. */
  live?: AdsPart;
  product?: AdsPart;
}

const COL = {
  date: /^(by day|theo ngày)$/i,
  cost: /^(cost|chi phí)$/i,
  orders: /^(sku orders|số lượng đơn hàng sku)/i,
  revenue: /^(gross revenue|doanh thu gộp)/i,
  currency: /^(currency|tiền tệ)$/i
};
// Cột đầu của file khi chọn mức gộp khác "theo ngày" (By Week/Theo tuần, By Hour…) — báo đúng lỗi thay vì "sai định dạng".
const GRANULARITY_HEAD = /^(by |theo )/i;
// Mã tiền tệ cột Currency/Tiền tệ của file (viết thường để quy ước "không in đơn vị tiền" của uiReadability không bắt nhầm).
const VIET_DONG = /^vnd$/i;

const blank = (v: unknown) => v === null || v === undefined || v === "";

/** Số của file Ads: số giữ nguyên; chữ thì bỏ dấu phẩy nghìn/khoảng trắng, dấu chấm là thập phân (TikTok Ads luôn vậy). */
export function adsNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (blank(v) || v === "-") return 0;
  const n = parseFloat(String(v).replace(/[,\s₫]/g, ""));
  return Number.isNaN(n) ? 0 : n;
}

/** "2026-09-01 00:00:00" | "01/09/2026" | số ngày Excel → "2026-09-01"; không đọc được → null. */
export function adsDate(v: unknown): string | null {
  if (typeof v === "number" && v > 20000 && v < 80000) {
    return new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10);
  }
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const vn = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (vn) return `${vn[3]}-${vn[2]}-${vn[1]}`;
  return null;
}

function colKey(columns: DataRawColumn[], pattern: RegExp): string | undefined {
  return columns.find((c) => pattern.test(c.label.trim()))?.key;
}

/** Dòng đã lưu (raw, khoá = tên cột gốc của file) → ngày Ads. Đọc theo tên cột nên nhận cả bản Anh lẫn Việt. */
export function readAdsDays(columns: DataRawColumn[], rows: Record<string, unknown>[]): AdsDay[] {
  const k = { date: colKey(columns, COL.date), cost: colKey(columns, COL.cost), orders: colKey(columns, COL.orders), revenue: colKey(columns, COL.revenue) };
  if (!k.date || !k.cost) return [];
  // Cột tách LIVE/Product do app tự đặt tên lúc gộp 2 file (mergeTikTokCampaignDayFiles) — khoá = nhãn.
  const labels = new Set(columns.map((c) => c.key));
  const split = labels.has(SPLIT_COLS.live.cost) && labels.has(SPLIT_COLS.product.cost);
  const hasViews = labels.has(LIVE_VIEWS_COL);
  const out: AdsDay[] = [];
  for (const r of rows) {
    const date = adsDate(r[k.date]);
    if (!date) continue;
    const day: AdsDay = { date, cost: adsNum(r[k.cost]), orders: k.orders ? adsNum(r[k.orders]) : 0, revenue: k.revenue ? adsNum(r[k.revenue]) : 0 };
    if (split) {
      day.live = { cost: adsNum(r[SPLIT_COLS.live.cost]), orders: adsNum(r[SPLIT_COLS.live.orders]), revenue: adsNum(r[SPLIT_COLS.live.revenue]) };
      if (hasViews) day.live.views = adsNum(r[LIVE_VIEWS_COL]);
      day.product = { cost: adsNum(r[SPLIT_COLS.product.cost]), orders: adsNum(r[SPLIT_COLS.product.orders]), revenue: adsNum(r[SPLIT_COLS.product.revenue]) };
    }
    out.push(day);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Tách bảng của file (đã đọc thành mảng dòng) — ném lỗi tiếng Việt nói rõ cần tải lại thế nào. */
export function parseAdsCampaignOverview(rows: unknown[][]): ParsedDataRawImport {
  const headerIdx = rows.findIndex((r) => Array.isArray(r) && r.some((c) => COL.cost.test(String(c ?? "").trim())) && GRANULARITY_HEAD.test(String(r[0] ?? "").trim()));
  if (headerIdx === -1) {
    // "Live campaign data" / "Product campaign data": mỗi chiến dịch một dòng, gộp cả kỳ — không có số từng ngày.
    // Bản có cột "Theo ngày" thứ hai thì mỗi dòng = một chiến dịch × một ngày — vẫn chưa phải file tổng toàn cửa hàng.
    const campaignHead = rows.slice(0, 5).find((r) => Array.isArray(r) && /^(campaign id|id chiến dịch)$/i.test(String(r[0] ?? "").trim().normalize("NFC")));
    if (campaignHead) {
      const perDay = campaignHead.some((c) => COL.date.test(String(c ?? "").trim().normalize("NFC")));
      throw new Error(
        perDay
          ? 'Đây là 1 trong 2 file theo chiến dịch từng ngày ("Live campaign data" / "Product campaign data"). Thả CẢ 2 file cùng lúc — app cộng LIVE + Product theo ngày. Hoặc dùng 1 file "Campaign overview data" xem Theo ngày.'
          : 'Đây là file theo CHIẾN DỊCH gộp cả kỳ ("Live campaign data" / "Product campaign data") — không có số liệu từng ngày. Tải lại 2 file này ở chế độ xem Theo ngày (có cột "Theo ngày") rồi thả cả 2 file cùng lúc, hoặc dùng 1 file "Campaign overview data" xem Theo ngày.'
      );
    }
    throw new Error('Không thấy dòng tiêu đề ("By Day / Cost" hoặc "Theo ngày / Chi phí") — file có đúng là "Campaign overview data" tải từ TikTok Ads (GMV Max) không?');
  }
  const header = rows[headerIdx];
  const first = String(header[0] ?? "").trim();
  if (!COL.date.test(first)) {
    throw new Error(`File đang gộp "${first}". Tải lại từ TikTok Ads với chế độ xem "Theo ngày" (By Day) — report cần số từng ngày.`);
  }
  let width = header.length;
  while (width > 0 && blank(header[width - 1])) width--;
  const columns: DataRawColumn[] = header.slice(0, width).map((h, i) => {
    const label = blank(h) ? `Cột ${i + 1}` : String(h).trim();
    return { key: label, label };
  });
  for (const need of [COL.cost, COL.orders, COL.revenue]) {
    if (!colKey(columns, need)) throw new Error("File thiếu cột Chi phí / Số đơn SKU / Doanh thu gộp — tải lại bản đủ cột từ TikTok Ads.");
  }

  const dataRows: Record<string, unknown>[] = [];
  let totals: Record<string, unknown> | undefined;
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every(blank)) continue;
    const raw: Record<string, unknown> = {};
    columns.forEach((c, idx) => { raw[c.key] = r[idx] ?? null; });
    if (String(r[0] ?? "").trim() === "-") totals = raw;
    else dataRows.push(raw);
  }

  const days = readAdsDays(columns, dataRows);
  if (days.length !== dataRows.length) throw new Error("Có dòng không đọc được ngày — file có bị sửa tay không?");
  if (days.length === 0) throw new Error("File không có ngày nào.");
  const dates = new Set(days.map((d) => d.date));
  if (dates.size !== days.length) throw new Error("File có ngày bị lặp — tải lại từ TikTok Ads.");
  const months = new Set(days.map((d) => d.date.slice(0, 7)));
  if (months.size > 1) {
    throw new Error(`File trải ${months.size} tháng (${[...months].sort().join(", ")}). Mỗi file một tháng — chọn lại khoảng ngày trong TikTok Ads rồi tải lại.`);
  }
  const curKey = colKey(columns, COL.currency);
  const currencies = new Set(curKey ? dataRows.map((r) => String(r[curKey] ?? "").trim()).filter(Boolean) : []);
  if ([...currencies].some((c) => !VIET_DONG.test(c))) throw new Error(`File tính bằng ${[...currencies].join(", ")} — app chỉ nhận tiền Việt (đồng).`);

  if (totals) {
    for (const [pattern, field] of [[COL.cost, "cost"], [COL.orders, "orders"], [COL.revenue, "revenue"]] as const) {
      const key = colKey(columns, pattern)!;
      const fileTotal = adsNum(totals[key]);
      const sum = days.reduce((a, d) => a + d[field], 0);
      // Dung sai: TikTok làm tròn từng ngày (Franklin T9 lệch 2đ / 798tr). Lệch hơn ⇒ thiếu/sửa dòng.
      if (Math.abs(fileTotal - sum) > Math.max(days.length, Math.abs(fileTotal) * 0.0005)) {
        throw new Error(`Dòng tổng của file (${key}: ${fileTotal}) không khớp cộng từng ngày (${sum}) — file bị thiếu hoặc sửa dòng?`);
      }
    }
  }

  const periodStart = days[0].date;
  const periodEnd = days[days.length - 1].date;
  return {
    periodLabel: `${periodStart} ~ ${periodEnd}`,
    periodStart,
    periodEnd,
    columns,
    // `totals` cùng hình Shop Analytics ⇒ Dữ Liệu Gốc tự hiện bảng "Tổng quan" nếu sau này liệt kê loại này.
    summary: totals ? { totals } : undefined,
    rows: dataRows
  };
}

// ---------- 2 file theo chiến dịch × ngày → cùng khuôn "Campaign overview data" (2026-11-29) ----------
// "Live campaign data" + "Product campaign data" tải ở chế độ có cột "Theo ngày": mỗi dòng = một chiến dịch trong một ngày
// (VERA T11: LIVE 18.357 dòng / 633 chiến dịch, phần lớn toàn 0; Product 261 dòng / 9 chiến dịch). Cộng cả 2 file theo
// ngày = Ads toàn cửa hàng (LIVE GMV Max + Product GMV Max), đúng thứ Report đọc (readAdsDays: ngày, chi phí, đơn, doanh
// thu). Chỉ lưu 1 dòng / ngày (đỡ tải dữ liệu về); thêm 6 cột tách LIVE/Product — tên cột cố ý KHÔNG bắt đầu bằng "Chi
// phí"/"Số lượng đơn hàng SKU"/"Doanh thu gộp" để readAdsDays không đọc nhầm.

export type TikTokCampaignDayKind = "live" | "product";

const CAMPAIGN_ID = /^(campaign id|id chiến dịch)$/i;
const norm = (v: unknown) => String(v ?? "").trim().normalize("NFC");

/** File theo chiến dịch có cột ngày → "live" | "product"; khác → null. LIVE có cột lượt xem phiên LIVE, Product thì không. */
export function detectTikTokCampaignDayFile(rows: unknown[][], fileName = ""): TikTokCampaignDayKind | null {
  const head = rows.slice(0, 5).find((r) => Array.isArray(r) && CAMPAIGN_ID.test(norm(r[0])));
  if (!head) return null;
  const h = head.map(norm);
  if (!h.some((c) => COL.date.test(c))) return null;
  if (h.some((c) => /\bLIVE\b/.test(c))) return "live";
  if (/^live/i.test(fileName.trim())) return "live";
  return "product";
}

const SPLIT_COLS = {
  live: { cost: "LIVE GMV Max · chi phí", orders: "LIVE GMV Max · đơn SKU", revenue: "LIVE GMV Max · doanh thu gộp" },
  product: { cost: "Product GMV Max · chi phí", orders: "Product GMV Max · đơn SKU", revenue: "Product GMV Max · doanh thu gộp" }
} as const;
// Lượt xem phiên LIVE do LIVE GMV Max mang về (cột "Số lượt xem phiên LIVE" của file Live campaign data). Tháng gộp trước 30/11 không có.
const LIVE_VIEWS_COL = "LIVE GMV Max · lượt xem phiên LIVE";
const VIEWS_SRC = /^(số lượt xem phiên live|live (session )?views)/i;
const KIND_LABEL: Record<TikTokCampaignDayKind, string> = { live: '"Live campaign data"', product: '"Product campaign data"' };

/** Cộng 2 file (LIVE + Product) theo ngày → bảng cùng khuôn file "Campaign overview data" bản tiếng Việt. */
export function mergeTikTokCampaignDayFiles(files: { kind: TikTokCampaignDayKind; rows: unknown[][] }[]): ParsedDataRawImport {
  for (const kind of ["live", "product"] as const) {
    const n = files.filter((f) => f.kind === kind).length;
    if (n === 0) throw new Error(`Còn thiếu file ${KIND_LABEL[kind]} (theo ngày). Thả CẢ 2 file Live + Product cùng lúc — thiếu một file thì chi phí và ROI tháng sẽ sai.`);
    if (n > 1) throw new Error(`Có ${n} file ${KIND_LABEL[kind]} — mỗi loại chỉ một file.`);
  }
  type Acc = { cost: number; orders: number; revenue: number; views: number; live: [number, number, number]; product: [number, number, number] };
  const byDate = new Map<string, Acc>();
  const currencies = new Set<string>();
  for (const f of files) {
    const headIdx = f.rows.findIndex((r) => Array.isArray(r) && CAMPAIGN_ID.test(norm(r[0])));
    const h = f.rows[headIdx].map(norm);
    const idx = (p: RegExp) => h.findIndex((c) => p.test(c));
    const [di, ci, oi, ri, cur, vi] = [idx(COL.date), idx(COL.cost), idx(COL.orders), idx(COL.revenue), idx(COL.currency), idx(VIEWS_SRC)];
    if (ci < 0 || oi < 0 || ri < 0) throw new Error(`File ${KIND_LABEL[f.kind]} thiếu cột Chi phí / Số lượng đơn hàng SKU / Doanh thu gộp — tải lại bản đủ cột.`);
    const seen = new Set<string>();
    for (const r of f.rows.slice(headIdx + 1)) {
      if (!Array.isArray(r) || r.every(blank)) continue;
      if (norm(r[0]) === "-" || norm(r[0]) === "") continue; // dòng tổng (nếu có)
      const date = adsDate(r[di]);
      if (!date) throw new Error(`File ${KIND_LABEL[f.kind]} có dòng không đọc được ngày ("${norm(r[di])}") — file có bị sửa tay không?`);
      const key = `${norm(r[0])}|${date}`;
      if (seen.has(key)) throw new Error(`File ${KIND_LABEL[f.kind]} có chiến dịch ${norm(r[0])} lặp ngày ${date} — tải lại từ TikTok Ads.`);
      seen.add(key);
      if (cur >= 0 && norm(r[cur])) currencies.add(norm(r[cur]));
      const [c, o, v] = [adsNum(r[ci]), adsNum(r[oi]), adsNum(r[ri])];
      const a = byDate.get(date) ?? { cost: 0, orders: 0, revenue: 0, views: 0, live: [0, 0, 0], product: [0, 0, 0] };
      if (f.kind === "live" && vi >= 0) a.views += adsNum(r[vi]);
      a.cost += c;
      a.orders += o;
      a.revenue += v;
      a[f.kind][0] += c;
      a[f.kind][1] += o;
      a[f.kind][2] += v;
      byDate.set(date, a);
    }
  }
  if ([...currencies].some((c) => !VIET_DONG.test(c))) throw new Error(`File tính bằng ${[...currencies].join(", ")} — app chỉ nhận tiền Việt (đồng).`);
  const dates = [...byDate.keys()].sort();
  if (dates.length === 0) throw new Error("2 file không có ngày nào.");
  const months = new Set(dates.map((d) => d.slice(0, 7)));
  if (months.size > 1) throw new Error(`2 file trải ${months.size} tháng (${[...months].sort().join(", ")}). Mỗi lần một tháng — chọn lại khoảng ngày trong TikTok Ads rồi tải lại.`);

  // Không lưu cột tiền tệ: đã kiểm ở trên là tiền Việt, report không đọc cột đó.
  const D = "Theo ngày", C = "Chi phí", O = "Số lượng đơn hàng SKU (Cửa hàng hiện tại)", R = "Doanh thu gộp (Cửa hàng hiện tại)";
  const labels = [D, C, O, R, ...Object.values(SPLIT_COLS.live), LIVE_VIEWS_COL, ...Object.values(SPLIT_COLS.product)];
  const columns: DataRawColumn[] = labels.map((l) => ({ key: l, label: l }));
  // Làm tròn từng ngày: doanh thu trong file có số lẻ (TikTok) — giữ số nguyên như file tổng.
  const round = (n: number) => Math.round(n);
  const rows = dates.map((date) => {
    const a = byDate.get(date)!;
    return {
      [D]: date, [C]: round(a.cost), [O]: round(a.orders), [R]: round(a.revenue),
      [SPLIT_COLS.live.cost]: round(a.live[0]), [SPLIT_COLS.live.orders]: round(a.live[1]), [SPLIT_COLS.live.revenue]: round(a.live[2]), [LIVE_VIEWS_COL]: round(a.views),
      [SPLIT_COLS.product.cost]: round(a.product[0]), [SPLIT_COLS.product.orders]: round(a.product[1]), [SPLIT_COLS.product.revenue]: round(a.product[2])
    } as Record<string, unknown>;
  });
  const sumOf = (k: string) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const totals: Record<string, unknown> = Object.fromEntries(labels.filter((l) => l !== D).map((l) => [l, sumOf(l)]));
  return {
    periodLabel: `${dates[0]} ~ ${dates[dates.length - 1]}`,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    columns,
    summary: { totals: { [D]: "-", ...totals }, source: "live_product_campaign_day_files" },
    rows
  };
}

/** Tách LIVE / Product từ bảng đã gộp (chỉ có khi tải bằng 2 file theo chiến dịch); file tổng → null. */
export function adsSplitTotals(rows: Record<string, unknown>[]): Record<TikTokCampaignDayKind, { cost: number; orders: number; revenue: number }> | null {
  if (!rows.length || !(SPLIT_COLS.live.cost in rows[0])) return null;
  const sum = (k: string) => rows.reduce((s, r) => s + adsNum(r[k]), 0);
  const of = (kind: TikTokCampaignDayKind) => ({ cost: sum(SPLIT_COLS[kind].cost), orders: sum(SPLIT_COLS[kind].orders), revenue: sum(SPLIT_COLS[kind].revenue) });
  return { live: of("live"), product: of("product") };
}

// ---------- số của một tháng ----------

export interface AdsBucketStats {
  cost: number;
  revenue: number;
  orders: number;
  days: number;
  roi: number | null;
}

export interface AdsMonthStats {
  days: AdsDay[];
  cost: number;
  orders: number;
  revenue: number;
  /** Doanh thu gộp ÷ chi phí — cùng cách TikTok tính cột ROI. */
  roi: number | null;
  /** Chi phí ÷ đơn SKU. */
  costPerOrder: number | null;
  /** Ngày có chi tiêu. */
  spendDays: number;
  /** Ngày tiêu tiền mà 0 đơn. */
  zeroOrderDays: AdsDay[];
  /** Ngày có đơn, chi tiêu đáng kể (≥ nửa mức chi trung bình/ngày), ROI thấp nhất trước — tối đa 3. */
  lowRoiDays: (AdsDay & { roi: number })[];
  byBucket: Record<CampDayBucket, AdsBucketStats> | null;
  firstDate: string | null;
  lastDate: string | null;
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export function adsMonthStats(days: AdsDay[], bucketOf?: (date: string) => CampDayBucket): AdsMonthStats {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const cost = sorted.reduce((a, d) => a + d.cost, 0);
  const orders = sorted.reduce((a, d) => a + d.orders, 0);
  const revenue = sorted.reduce((a, d) => a + d.revenue, 0);
  const spending = sorted.filter((d) => d.cost > 0);
  const avgCost = spending.length ? cost / spending.length : 0;
  const lowRoiDays = spending
    .filter((d) => d.orders > 0 && d.cost >= avgCost / 2)
    .map((d) => ({ ...d, roi: d.revenue / d.cost }))
    .sort((a, b) => a.roi - b.roi)
    .slice(0, 3);
  let byBucket: AdsMonthStats["byBucket"] = null;
  if (bucketOf) {
    byBucket = Object.fromEntries(CAMP_DAY_BUCKET_ORDER.map((b) => [b, { cost: 0, revenue: 0, orders: 0, days: 0, roi: null }])) as unknown as Record<CampDayBucket, AdsBucketStats>;
    for (const d of sorted) {
      const s = byBucket[bucketOf(d.date)];
      s.cost += d.cost;
      s.revenue += d.revenue;
      s.orders += d.orders;
      s.days += 1;
    }
    for (const s of Object.values(byBucket)) s.roi = ratio(s.revenue, s.cost);
  }
  return {
    days: sorted,
    cost,
    orders,
    revenue,
    roi: ratio(revenue, cost),
    costPerOrder: ratio(cost, orders),
    spendDays: spending.length,
    zeroOrderDays: spending.filter((d) => d.orders === 0),
    lowRoiDays,
    byBucket,
    firstDate: sorted[0]?.date ?? null,
    lastDate: sorted.at(-1)?.date ?? null
  };
}

/** Tháng trước cắt cùng số ngày với tháng này khi tháng này chưa đủ ngày (so cùng kỳ — luật §5.6: cắt theo ngày
 *  cuối CÓ SỐ). Tháng này đủ tới ngày cuối tháng ⇒ giữ nguyên cả tháng trước. */
export function adsPrevSameCut(cur: AdsDay[], prev: AdsDay[], monthEnd: string): AdsDay[] {
  const last = cur.reduce<string | null>((m, d) => (m === null || d.date > m ? d.date : m), null);
  if (!last || last >= monthEnd) return prev;
  const cutDay = last.slice(8);
  return prev.filter((d) => d.date.slice(8) <= cutDay);
}
