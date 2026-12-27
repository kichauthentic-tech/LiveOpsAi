import React, { useState } from "react";
import { fmtFixed, fmtVndShort } from "../../../lib/format";
import { METRIC, METRIC_SHOPEE, platformText } from "../../../lib/metricGlossary";
import type { PromotionMonthSlice, SkuRankSlice } from "../../../lib/dataraw/monthlyProductSlice";
import type { GiftStats } from "../../../lib/report/deepAnalysis";
import type { SkuMoves } from "../../../lib/report/monthlyReportInsights";
import { chartSkuLabel, shortSku } from "../../../lib/report/sectionInsights";
import { rankBadge, type ScatterPoint } from "../../../lib/report/reportVisuals";
import { fmtInt, fmtPct } from "./format";
import { downscaleImage } from "./Visuals";
import { fmtP, heat, scatter, tbl } from "./demoCharts";
import type { PageMetric } from "./ui";
import { numLocale, t as tr } from "../../../lib/displayLang";
import { normalizeSkuName } from "../../../lib/dataraw/monthlyProductSlice";
import type { OrderBook } from "../../../lib/orders/orderView";
import type { ReportChanges } from "../../../lib/report/monthChanges";
import { dm } from "../../../lib/timeline/dates";
import { useFlow } from "./flow";

// Trang 5 "Sản phẩm & khuyến mãi" dựng theo demo (scratchpad/build/template.html, #p5): KPI → phân tán + quà tặng → bảng Top SKU (ảnh tải lên)
// → bảng khuyến mãi. Markup/class lấy nguyên từ demo (demo.css, tiền tố .rt); số lấy từ bản chụp tháng.

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c as "&" | "<" | ">" | '"']));
const dec = (v: number, d: number) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const disp = (n: string) => shortSku(n).replace(/ - /g, " ");
const signed = (v: number, d = 1) => fmtP(v, d);
const TONE_VAR = { up: "var(--green)", down: "var(--red)", flat: "var(--gold)" } as const;

export interface ProductsPageData {
  sku: SkuMoves | null;
  skuRank: SkuRankSlice | null;
  gift: GiftStats | null;
  giftSlice: { giftItems: number } | null;
  giftByMonth: (GiftStats | null)[];
  /** Tháng không tính được quà/UPT vì file Shop Analytics thiếu ngày so với file Sản Phẩm — câu nhắc cho ops. */
  giftGapNote?: string | null;
  giftMonthLabels: string[];
  giftPeriodLabel: string;
  giftMaxPriceLabel: string;
  promo: PromotionMonthSlice | null;
  /** Tiền giảm giá khuyến mãi tháng trước, để ô KPI có ±% (chỉ khi `comparable` = tháng report đủ ngày; file khuyến mãi là số cả kỳ). */
  promoPrev?: { totalDiscount: number; label: string; comparable: boolean } | null;
  prevMonthNo: number;
  points: ScatterPoint[];
  /** Report Shopee: Product List không có Product Impressions/Seller LIVE ⇒ bảng dùng Orders/Product Clicks, biểu đồ = tỷ trọng Product Clicks × Orders/Product Clicks. */
  variant?: "shopee";
}

const SHOPEE_CONV = `${METRIC.orders}/Product Clicks`;

/** Danh sách chỉ giữ top 10 ⇒ bản chụp cũ (không có insideCount) mà đủ 10 dòng thì không nêu số. */
export function promoCountNote(promo: PromotionMonthSlice): string {
  const n = promo.insideCount ?? (promo.items.length < 10 ? promo.items.length : null);
  const open = promo.openCount ?? 0;
  if (n == null) return tr("các chương trình có kỳ chạy trong tháng", "programmes whose period falls in the month");
  return (
    tr(`${n} chương trình có kỳ chạy trong tháng`, `${n} programmes whose period falls in the month`) +
    (open > 0 ? tr(`, ${open} còn đang chạy`, `, ${open} still running`) : "")
  );
}

const promoChg = (c: number) => `${c < 0 ? "−" : "+"}${fmtFixed(Math.abs(c), 0)}%`;

/** Bốn ô KPI đầu trang (đúng thứ tự demo): Top 1 SKU · Độ tập trung SKU · Quà tặng kèm · Tiền giảm giá khuyến mãi. */
export function productsKpis(d: ProductsPageData): PageMetric[] {
  const out: PageMetric[] = [];
  // Top 1 SKU (dòng 1 bảng Top 10) và quà tặng/đơn (dòng của bảng Quà tặng kèm và UPT) không lặp thành ô — audit trùng lặp 30/10.
  if (d.skuRank?.skusFor80Pct != null && d.skuRank.sellingSkus > 0) {
    const g = platformText("GMV", d.variant === "shopee" ? "Shopee" : "TikTok");
    const share = fmtFixed((d.skuRank.skusFor80Pct / d.skuRank.sellingSkus) * 100, 0);
    out.push({ label: tr("Độ tập trung SKU", "SKU concentration"), value: `${fmtInt(d.skuRank.skusFor80Pct)} / ${fmtInt(d.skuRank.sellingSkus)}`, note: tr(`SKU đầu bảng tạo 80% ${g} (${share}%)`, `top SKUs making 80% of ${g} (${share}%)`) });
  }
  if (d.promo?.totalDiscount != null && d.promo.totalDiscount > 0) {
    out.push({ label: tr("Tiền giảm giá khuyến mãi", "Promotion discounts"), value: fmtVndShort(d.promo.totalDiscount), note: promoCountNote(d.promo) + (d.promoPrev?.comparable && d.promoPrev.totalDiscount > 0 ? ` · ${tr("so", "vs")} ${d.promoPrev.label} ${promoChg((d.promo.totalDiscount / d.promoPrev.totalDiscount - 1) * 100)}` : "") });
  }
  return out;
}

// ---- Biểu đồ phân tán Product CTR × CTOR (hàm scatter nguyên văn từ demo; chỉ tính trục + vị trí nhãn từ dữ liệu) ----
const medianOf = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pctAxis = (v: number) => dec(v, 1) + "%";

export function skuScatterHtml(points: ScatterPoint[], axes: { xl: string; yl: string } = { xl: METRIC.productCtr, yl: METRIC.ctor }): string {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  // Trục có đúng k khoảng chia tròn (bước là bội của 0,1) bao trùm dữ liệu.
  const nice = (a: number[], k: number) => {
    const lo = Math.min(...a);
    const hi = Math.max(...a);
    const g = Math.max((hi - lo) * 0.12, 0.05);
    let step = Math.max(0.1, Math.ceil((hi - lo + 2 * g) / k / 0.1) * 0.1);
    for (;;) {
      // Tỷ trọng/tỷ lệ không âm ⇒ trục bắt đầu từ 0 (Franklin 30/11 từng vẽ −9,6%).
      const a0 = Math.max(lo >= 0 ? 0 : -Infinity, Math.floor((lo - g) / step) * step);
      if (a0 + k * step >= hi + g) return [Math.round(a0 * 10) / 10, Math.round((a0 + k * step) * 10) / 10] as const;
      step += 0.1;
    }
  };
  const [x0, x1] = nice(xs, 6);
  const [y0, y1] = nice(ys, 4);
  const o = { x0, x1, kx: 6, ky: 4, y0, y1, xf: pctAxis, yf: pctAxis, xl: axes.xl, yl: axes.yl, vx: medianOf(xs), vy: medianOf(ys), h: 340 };
  // Toạ độ trong SVG (khung 640×340, lề như hàm scatter) để nhãn điểm sát nhau chuyển xuống dưới.
  const sx = (v: number) => 48 + ((v - x0) / (x1 - x0)) * (640 - 48 - 14);
  const sy = (v: number) => 14 + ((y1 - v) / (y1 - y0)) * (340 - 14 - 42);
  // Đặt nhãn (Franklin 30/11 "bảng rối"): mỗi nhãn thử 8 vị trí sát chấm; cụm dày hết chỗ thì thử các vòng xa dần (26→110px)
  // và kẻ đường mảnh nối về chấm. Chọn chỗ ít đè nhất (đè chấm khác phạt gấp 40 lần đè nhãn — dễ đọc nhầm chấm), ưu tiên gần.
  // Hộp chữ ước theo cỡ 11px đậm (~6,4px/ký tự).
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const textBox = (x: number, y: number, w: number, a: string): Box => {
    const x0 = a === "end" ? x - w : a === "start" ? x : x - w / 2;
    return { x0: x0 - 2, y0: y - 10, x1: x0 + w + 2, y1: y + 3 };
  };
  const quad = [
    { x: 56, y: 28, t: `${axes.xl} ${tr("thấp", "low")} · ${axes.yl} ${tr("cao", "high")}`, a: "start" },
    { x: 628, y: 292, t: `${axes.xl} ${tr("cao", "high")} · ${axes.yl} ${tr("thấp", "low")}`, a: "end" }
  ];
  const sized = [...points].sort((a, b) => b.size - a.size).map((p) => ({ p, r: Math.max(Math.sqrt(p.size / 1e6) * 0.62, 3), px: sx(p.x), py: sy(p.y) }));
  const dots = sized.map((s) => ({ x0: s.px - s.r - 2, y0: s.py - s.r - 2, x1: s.px + s.r + 2, y1: s.py + s.r + 2 }));
  const taken: Box[] = quad.map((q) => textBox(q.x, q.y, q.t.length * 6.4, q.a));
  const pts = sized.map(({ p, r, px, py }) => {
    const l = chartSkuLabel(p.label);
    const w = l.length * 6.4;
    const g = r + 4;
    const cands: { dx: number; dy: number; a: string; lead: boolean; far: number }[] = [
      { dx: 0, dy: -g - 1, a: "middle" }, { dx: 0, dy: g + 10, a: "middle" },
      { dx: g, dy: 4, a: "start" }, { dx: -g, dy: 4, a: "end" },
      { dx: g - 2, dy: -g, a: "start" }, { dx: -g + 2, dy: -g, a: "end" },
      { dx: g - 2, dy: g + 9, a: "start" }, { dx: -g + 2, dy: g + 9, a: "end" }
    ].map((c) => ({ ...c, lead: false, far: 0 }));
    for (const R of [26, 40, 56, 74, 92, 110])
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * 2 * Math.PI;
        const cx = Math.cos(ang);
        const cy = -Math.sin(ang);
        cands.push({ dx: (R + r) * cx, dy: (R + r) * cy + 4, a: cx > 0.35 ? "start" : cx < -0.35 ? "end" : "middle", lead: true, far: R });
      }
    const scored = cands.map((c, i) => {
      const b = textBox(px + c.dx, py + c.dy, w, c.a);
      const out = b.x0 < 50 || b.x1 > 630 || b.y0 < 12 || b.y1 > 298 ? 1e6 : 0;
      const hit = taken.reduce((s, t) => s + overlap(b, t), 0) + dots.reduce((s, t) => s + overlap(b, t) * 40, 0);
      return { c, b, cost: out + hit + (c.lead ? 12 + c.far * 0.4 : 0) + i * 0.001 };
    });
    const best = scored.reduce((m, s) => (s.cost < m.cost ? s : m));
    taken.push(best.b);
    return { x: p.x, y: p.y, r, color: TONE_VAR[p.tone], l: esc(l), dx: best.c.dx, dy: best.c.dy, a: best.c.a, lead: best.c.lead };
  });
  return scatter(pts, { ...o, quad });
}

// ---- Bảng Top SKU ----
const rankCell = (rank: number, prevRank: number | null) => {
  const b = rankBadge(prevRank, rank);
  if (b.tone === "new") return `<b>${rank}</b> <span class="rk nt" title="${tr("Ngoài bảng tháng trước", "Not in last month's table")}">${b.text}</span>`;
  if (b.tone === "flat") return `<b>${rank}</b> <span class="rk nt" title="${tr("Giữ hạng so với tháng trước", "Same rank as last month")}">=</span>`;
  return `<b>${rank}</b> <span class="rk ${b.tone === "up" ? "up" : "dn"}" title="${tr("Hạng tháng trước", "Last month's rank")}: ${prevRank}">${b.text}</span>`;
};

const thumbCell = (name: string, src: string | undefined, editable: boolean) => {
  const img = src && src.startsWith("data:image/") ? src : undefined;
  const inner = img
    ? `<img src="${img}" alt="${esc(name)}">${editable ? '<button type="button" class="rm" aria-label="Xoá ảnh" data-rm="1">×</button>' : ""}`
    : editable
      ? `<span>+<br>${tr("Tải ảnh", "Upload")}</span>`
      : "<span>—</span>";
  return { t: `<div class="thumb" data-n="${esc(name)}"${editable ? ' tabindex="0" role="button"' : ""} aria-label="${editable ? tr("Tải ảnh cho ", "Upload image for ") : tr("Ảnh ", "Image of ")}${esc(name)}">${inner}${editable ? '<input type="file" accept="image/*" hidden>' : ""}</div>`, c: "imgc" };
};

/** Hai cột ghép vào Top SKU ở flow 7 trang: đơn hủy (file đơn hàng) và tồn cuối kỳ (file tồn kho). Không khớp SKU nào thì không có cột. */
export interface SkuExtras { cancel?: Map<string, { n: number; x: number }>; stock?: { at: string; left: Record<string, number> } }
export function skuExtras(sku: SkuMoves | null, book: OrderBook | null, changes: ReportChanges | null): SkuExtras {
  const names = (sku?.rows ?? []).map((r) => normalizeSkuName(r.name));
  const cancel = new Map<string, { n: number; x: number }>();
  for (const i of book?.items ?? []) { const k = normalizeSkuName(i.name), o = cancel.get(k) ?? { n: 0, x: 0 }; cancel.set(k, { n: o.n + i.n, x: o.x + i.x }); }
  const left = changes?.stockEnd, at = changes?.stockCover?.end;
  return { ...(names.some((n) => cancel.has(n)) ? { cancel } : {}), ...(left && at && names.some((n) => left[n] != null) ? { stock: { at, left } } : {}) };
}
type Extra = { h: string; cell: (name: string) => string | { t: string; c?: string } };
const extraCols = (x: SkuExtras): Extra[] => [
  ...(x.cancel ? [{ h: tr("Đơn hủy", "Cancelled"), cell: (name: string) => { const c = x.cancel!.get(normalizeSkuName(name)); return !c ? { t: "—", c: "nt" } : { t: `${fmtInt((c.x / c.n) * 100)}%<br><span class="nt">${c.x}/${c.n} ${tr("đơn", "orders")}</span>` }; } }] : []),
  ...(x.stock ? [{ h: `${tr("Tồn", "Stock")} ${dm(x.stock.at)}`, cell: (name: string) => { const v = x.stock!.left[normalizeSkuName(name)]; return v == null ? { t: "—", c: "nt" } : v <= 1 ? { t: tr("hết", "out"), c: "dn" } : fmtInt(v); } }] : [])
];

export function skuTableHtml(sku: SkuMoves, images: (name: string) => string | undefined, editable: boolean, variant?: "shopee", extras: SkuExtras = {}): string {
  const more = extraCols(extras);
  const prevLabel = tr("so với tháng trước", "vs last month");
  if (variant === "shopee") {
    return tbl(
      [tr("Ảnh sản phẩm", "Image"), `${tr("Hạng", "Rank")} · ${prevLabel}`, tr("Sản phẩm", "Product"), METRIC_SHOPEE.gmv, sku.perDay ? `± ${METRIC_SHOPEE.gmv}/${tr("ngày", "day")}` : `± ${METRIC_SHOPEE.gmv}`, "Orders", METRIC.itemsSoldShopee, SHOPEE_CONV, ...more.map((m) => m.h)],
      sku.rows.map((r) => [
        thumbCell(r.name, images(r.name), editable),
        { t: rankCell(r.rank, r.prevRank), c: "hm" },
        { t: esc(disp(r.name)), c: "w" },
        fmtVndShort(r.gmv),
        r.gmvChange == null ? { t: "—", c: "hm" } : { t: signed(r.gmvChange), c: "hm", s: heat(r.gmvChange, 60) + (Math.abs(r.gmvChange) >= 30 ? ";font-weight:800" : "") },
        fmtInt(r.orders),
        r.itemsSold != null ? fmtInt(r.itemsSold) : "—",
        r.ctor != null ? fmtPct(r.ctor) : "—",
        ...more.map((m) => m.cell(r.name))
      ]),
      [2]
    );
  }
  return tbl(
    [tr("Ảnh sản phẩm", "Image"), `${tr("Hạng", "Rank")} · ${prevLabel}`, tr("Sản phẩm", "Product"), "GMV", sku.perDay ? tr("± GMV/ngày", "± GMV/day") : "± GMV", tr("Tỷ trọng Seller LIVE Direct", "Seller LIVE Direct share"), "Orders", "Items sold", METRIC.productCtr, METRIC.ctor, ...more.map((m) => m.h)],
    sku.rows.map((r) => [
      thumbCell(r.name, images(r.name), editable),
      { t: rankCell(r.rank, r.prevRank), c: "hm" },
      { t: esc(disp(r.name)), c: "w" },
      fmtVndShort(r.gmv),
      r.gmvChange == null ? { t: "—", c: "hm" } : { t: signed(r.gmvChange), c: "hm", s: heat(r.gmvChange, 60) + (Math.abs(r.gmvChange) >= 30 ? ";font-weight:800" : "") },
      r.gmv > 0 ? fmtPct((r.gmvLive / r.gmv) * 100) : "—",
      fmtInt(r.orders),
      r.itemsSold != null ? fmtInt(r.itemsSold) : "—",
      r.ctr != null ? fmtPct(r.ctr) : "—",
      { t: r.ctor != null ? fmtPct(r.ctor) : "—", c: r.ctor == null ? "" : r.ctor < 1 ? "dn" : r.ctor >= 1.6 ? "up" : "" },
      ...more.map((m) => m.cell(r.name))
    ]),
    [2]
  );
}

export const ProductsPageBody: React.FC<{
  data: ProductsPageData;
  images: (name: string) => string | undefined;
  canManage: boolean;
  onSaveImage: (name: string, dataUrl: string | null) => Promise<void>;
  curDaysLabel: string;
  prevMonthLabel: string;
  empty?: React.ReactNode;
  extras?: SkuExtras;
}> = ({ data, images, canManage, onSaveImage, curDaysLabel, empty, extras }) => {
  const { lean } = useFlow();
  const [status, setStatus] = useState("");
  const sku = data.sku;
  const shopee = data.variant === "shopee";
  const giftHas = data.giftByMonth.some((g) => g && g.giftPerOrder != null);
  const put = async (name: string, file: File | undefined | null) => {
    if (!file || !file.type.startsWith("image/")) {
      setStatus("Chọn một tệp ảnh (JPG, PNG, WebP)");
      return;
    }
    try {
      await onSaveImage(name, await downscaleImage(file, 160));
      setStatus("Đã lưu cùng báo cáo");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Không lưu được ảnh");
    }
  };
  const clear = async (name: string) => {
    try {
      await onSaveImage(name, null);
      setStatus("Đã xoá ảnh");
    } catch {
      setStatus("Không xoá được ảnh");
    }
  };
  const thumbOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest(".thumb") as HTMLElement | null) : null);
  const giftRows: [string, (g: GiftStats) => number][] = [
    [tr("Quà tặng mỗi đơn (toàn shop)", "Gifts per order (whole shop)"), (g) => g.giftPerOrder],
    [`${METRIC.upt} ${tr("toàn shop", "whole shop")}`, (g) => g.uptShop],
    [`${METRIC.upt} ${tr("không tính quà tặng", "excluding gifts")}`, (g) => g.uptExGift]
  ];
  return (
    <>
      {canManage && data.giftGapNote && <p className="pns" style={{ color: "var(--gold)" }}>{data.giftGapNote}</p>}
      {!lean && <div className="stk">
        {data.points.length >= 3 && (
          <div className="pn">
            <div className="pnh">
              {shopee
                ? tr(`Tỷ trọng Product Clicks và ${SHOPEE_CONV} của Top ${data.points.length} sản phẩm`, `Product Clicks share and ${SHOPEE_CONV} of the top ${data.points.length} products`)
                : tr(`${METRIC.productCtr} và ${METRIC.ctor} của Top ${data.points.length} SKU`, `${METRIC.productCtr} and ${METRIC.ctor} of the top ${data.points.length} SKUs`)}
            </div>
            <div className="pns">
              {tr(
                `${shopee ? "Tỷ trọng Product Clicks = Product Clicks của sản phẩm ÷ tổng của nhóm · " : ""}Kích thước điểm = ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv} · màu = thay đổi hạng so với tháng ${data.prevMonthNo} · đường nét đứt = trung vị Top ${data.points.length}.`,
                `${shopee ? "Product Clicks share = the product's Product Clicks ÷ the group total · " : ""}Dot size = ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv} · colour = rank change vs month ${data.prevMonthNo} · dashed line = top-${data.points.length} median.`
              )}
            </div>
            <div dangerouslySetInnerHTML={{ __html: shopee ? skuScatterHtml(data.points, { xl: tr("Tỷ trọng Product Clicks", "Product Clicks share"), yl: SHOPEE_CONV }) : skuScatterHtml(data.points) }} />
            <div className="legend">
              <span><i style={{ background: "var(--green)" }} />{tr("tăng hạng", "moved up")}</span>
              <span><i style={{ background: "var(--red)" }} />{tr("giảm hạng", "moved down")}</span>
              <span><i style={{ background: "var(--gold)" }} />{tr("giữ hạng", "same rank")}</span>
            </div>
          </div>
        )}
        {giftHas && (
          <div className="pn">
            <div className="pnh">{tr(`Quà tặng kèm và ${METRIC.upt}, ${data.giftPeriodLabel}`, `Free gifts and ${METRIC.upt}, ${data.giftPeriodLabel}`)}</div>
            <div className="pns">{tr(`Quà tặng: sản phẩm giá dưới ${data.giftMaxPriceLabel}/món. ${METRIC.upt} không tính quà tặng phản ánh cách bán thực.`, `Gifts: items priced under ${data.giftMaxPriceLabel}. ${METRIC.upt} excluding gifts reflects actual selling.`)}</div>
            <div className="tw">
              <table
                dangerouslySetInnerHTML={{
                  __html: tbl(
                    ["", ...data.giftMonthLabels],
                    giftRows.map(([label, get]) => [label, ...data.giftByMonth.map((g) => (g ? dec(get(g), 2) : "—"))])
                  )
                }}
              />
            </div>
          </div>
        )}
      </div>}
      {sku ? (
        <div className="pn">
          <div className="pnh">{tr(`Top ${sku.rows.length} SKU theo ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv}`, `Top ${sku.rows.length} SKUs by ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv}`)}</div>
          <div className="pns">
            {tr(
              `Nguồn file ${shopee ? "Product List của Shopee Live · Sales(Placed Order)" : "Sản Phẩm"}${curDaysLabel} · hạng so với tháng ${data.prevMonthNo}${sku.gmvNotComparable ? ` · cột ± GMV để trống vì file tháng trước phủ nhiều tháng, GMV không tách riêng được từng tháng` : sku.perDay ? ` · % tính trên ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv} mỗi ngày` : ""}${shopee ? "" : ` · Seller LIVE Direct chỉ tính đơn chốt ngay trong phiên, không gồm đơn về sau như Seller LIVE ở trang ${lean ? "Kết quả" : "Toàn shop"}`}.`,
              `Source: ${shopee ? "Shopee Live Product List · Sales(Placed Order)" : "Product file"}${curDaysLabel} · rank vs month ${data.prevMonthNo}${sku.gmvNotComparable ? ` · ± GMV left blank: the previous file spans several months, so GMV can't be split by month` : sku.perDay ? ` · % based on ${shopee ? METRIC_SHOPEE.gmv : METRIC.gmv} per day` : ""}${shopee ? "" : ` · Seller LIVE Direct counts only orders closed during the session, not later orders as in Seller LIVE on the ${lean ? "results" : "shop"} page`}.`
            )}
          </div>
          <div
            className="tw"
            onClick={(e) => {
              const t = thumbOf(e.target);
              if (!t || !canManage) return;
              if ((e.target as Element).closest("[data-rm]")) {
                void clear(t.dataset.n!);
                return;
              }
              const inp = t.querySelector("input");
              if (inp && e.target !== inp) inp.click();
            }}
            onKeyDown={(e) => {
              const t = thumbOf(e.target);
              if (t && canManage && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                t.querySelector("input")?.click();
              }
            }}
            onChange={(e) => {
              const inp = e.target as HTMLInputElement;
              const t = thumbOf(inp);
              if (t && inp.type === "file") {
                void put(t.dataset.n!, inp.files?.[0]);
                inp.value = "";
              }
            }}
            onDragOver={(e) => {
              if (canManage && thumbOf(e.target)) e.preventDefault();
            }}
            onDrop={(e) => {
              const t = thumbOf(e.target);
              if (t && canManage) {
                e.preventDefault();
                void put(t.dataset.n!, e.dataTransfer.files[0]);
              }
            }}
          >
            <table id={extras && Object.keys(extras).length ? "skuTbl" : undefined} dangerouslySetInnerHTML={{ __html: skuTableHtml(sku, images, canManage, data.variant, extras) }} />
          </div>
          {canManage && (
            <div className="legend">
              <span>Bấm vào ô ảnh (hoặc kéo thả tệp) để tải ảnh sản phẩm; bấm × để xoá. Ảnh được thu nhỏ và lưu cùng báo cáo.</span>
              <span className="st" aria-live="polite">{status}</span>
            </div>
          )}
        </div>
      ) : (
        empty
      )}
    </>
  );
};
