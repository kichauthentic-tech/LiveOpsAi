import React from "react";
import { fmtFixed, fmtVndShort } from "../../../lib/format";
import { fmtInt } from "./format";
import { t } from "../../../lib/displayLang";
import { METRIC } from "../../../lib/metricGlossary";
import { isBigChange } from "../../../lib/report/changeThreshold";
import { pct, type FunnelCounts, type FunnelSlice, type SkuVerdict } from "../../../lib/dataraw/productFunnel";
import { funnelHeadline, leakStep, p2, prevConv, skuLabel } from "../../../lib/report/funnelInsight";
import { DemoHead, DemoLegend, DemoPage, DemoPanel, DemoTable, Html } from "./DemoBlocks";
import { esc, hbars, tbl, type TableRow } from "./demoCharts";

// Trang Phễu mua hàng (24/12): khách thấy sản phẩm → bấm → thêm giỏ → mua, tách theo nơi gặp sản phẩm, rồi tới từng sản phẩm.
// Dữ liệu: file Sản Phẩm TikTok (lib/dataraw/productFunnel.ts). Bản nội bộ có thêm số tiền hụt và bảng hoàn tiền.

const clicksPer = (c: FunnelCounts) => pct(c.clicks, c.impressions);
const cartsPer = (c: FunnelCounts) => pct(c.carts, c.clicks);
const buysPer = (c: FunnelCounts) => pct(c.orders, c.clicks);

/** Số kèm mức đổi so tháng trước (chỉ khi đổi từ 10%). */
export function withChange(cur: number | null, prev: number | null | undefined, fmt: (v: number) => string, goodWhenUp: boolean | null = true) {
  if (cur == null) return "—";
  const d = prev != null && prev > 0 ? (cur / prev - 1) * 100 : null;
  if (d == null || !isBigChange(d)) return fmt(cur);
  return { t: `${fmt(cur)} <small>${d > 0 ? "▲" : "▼"} ${Math.abs(Math.round(d))}%</small>`, c: goodWhenUp == null ? "" : d > 0 === goodWhenUp ? "up" : "dn" };
}

/** Bảng sản phẩm so với nhóm cùng tầm giá. `clickLabel`/`convLabel` đổi theo sàn. */
export const VerdictTable: React.FC<{
  rows: SkuVerdict[];
  prevOf: (name: string) => number | null;
  prevLabel: string;
  clickLabel: string;
  convLabel: string;
  gapLabel?: string;
  /** Có thì thêm cột "Rơi ở bước": tỷ lệ thêm giỏ chung của shop. */
  shopCartRate?: number | null;
  tone: "dn" | "up";
}> = ({ rows, prevOf, prevLabel, clickLabel, convLabel, gapLabel, shopCartRate, tone }) => {
  const hasPrev = rows.some((v) => prevOf(v.sku.name) != null);
  const body: TableRow[] = rows.map((v) => [
    { t: esc(skuLabel(v.sku.name)), c: "w" },
    fmtInt(v.sku.clicks),
    p2(pct(v.sku.carts, v.sku.clicks)),
    { t: `<b>${p2(v.conv)}</b>`, c: tone },
    p2(v.peerConv),
    ...(hasPrev ? [p2(prevOf(v.sku.name))] : []),
    fmtVndShort(v.sku.gmv),
    ...(shopCartRate !== undefined ? [leakStep(v, shopCartRate) === "checkout" ? t("Lúc đặt hàng", "At checkout") : t("Trang sản phẩm", "Product page")] : []),
    ...(gapLabel ? [fmtVndShort(v.gapGmv)] : [])
  ]);
  return (
    <DemoTable
      html={tbl(
        [
          t("Sản phẩm", "Product"), clickLabel, t("Thêm giỏ", "Add to cart"), convLabel, t("Nhóm cùng giá", "Same price range"),
          ...(hasPrev ? [prevLabel] : []), "GMV",
          ...(shopCartRate !== undefined ? [t("Khách rơi ở", "Lost at")] : []),
          ...(gapLabel ? [gapLabel] : [])
        ],
        body,
        [0]
      )}
    />
  );
};

export const FunnelPage: React.FC<{
  no: string;
  title: string;
  cur: FunnelSlice;
  /** Đã qua comparablePrev — null ⇒ không so tháng. */
  prev: FunnelSlice | null;
  prevLabel: string;
  /** Người trong đội xem: thêm cột tiền hụt/dư và bảng hoàn tiền. */
  internal?: boolean;
}> = ({ no, title, cur, prev, prevLabel, internal = false }) => {
  const groups = [
    { label: t("Livestream, video, nhà sáng tạo", "Livestream, video, creators"), c: cur.content, p: prev?.content },
    { label: t("Product card (tự tìm, đề xuất)", "Product card (search, recommendations)"), c: cur.card, p: prev?.card },
    { label: t("Cả shop", "Whole shop"), c: cur.all, p: prev?.all }
  ];
  const shopCart = cartsPer(cur.all);
  const prevOf = (name: string) => prevConv(prev, name);
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={funnelHeadline(cur)} />
      <DemoPanel
        title={t("Khách gặp sản phẩm ở đâu, mua ở đâu", "Where shoppers see products and where they buy")}
        sub={t("Thanh là phần trong GMV, vạch là phần trong lượt hiển thị.", "Bar = share of GMV, line = share of impressions.")}
      >
        <Html
          className="hb stack"
          html={hbars(
            groups.slice(0, 2).map((g) => {
              const gmv = pct(g.c.gmv, cur.content.gmv + cur.card.gmv) ?? 0, imp = pct(g.c.impressions, cur.all.impressions) ?? 0;
              return { name: g.label, value: gmv, mark: imp, text: t(`${Math.round(gmv)}% GMV · ${Math.round(imp)}% hiển thị`, `${Math.round(gmv)}% GMV · ${Math.round(imp)}% impressions`) };
            }),
            100
          )}
        />
        <DemoTable
          html={tbl(
            [t("Nơi gặp sản phẩm", "Where"), t("Lượt hiển thị", "Impressions"), METRIC.productCtr, t("Thêm giỏ / lượt bấm", "Add to cart / clicks"), METRIC.ctor, t("Giá trị mỗi đơn", "Order value"), "GMV"],
            groups.map((g, i) => ({
              hl: i === 2,
              c: [
                `<b>${esc(g.label)}</b>`,
                withChange(g.c.impressions, g.p?.impressions, fmtInt),
                withChange(clicksPer(g.c), g.p && clicksPer(g.p), p2),
                withChange(cartsPer(g.c), g.p && cartsPer(g.p), p2),
                withChange(buysPer(g.c), g.p && buysPer(g.p), p2),
                withChange(g.c.orders > 0 ? g.c.gmv / g.c.orders : null, g.p && g.p.orders > 0 ? g.p.gmv / g.p.orders : null, fmtVndShort),
                withChange(g.c.gmv, g.p?.gmv, fmtVndShort)
              ]
            }))
          )}
        />
        {prev && <DemoLegend><span>{t(`Mũi tên: đổi từ 10% so với ${prevLabel}.`, `Arrows: change of 10% or more vs ${prevLabel}.`)}</span></DemoLegend>}
      </DemoPanel>
      {cur.leaks.length > 0 && (
        <DemoPanel title={t("Nhiều người bấm, ít người mua", "Many clicks, few orders")} sub={t(`${METRIC.ctor} thấp hơn sản phẩm cùng tầm giá từ 30%.`, `${METRIC.ctor} at least 30% below items in the same price range.`)}>
          <VerdictTable rows={cur.leaks} prevOf={prevOf} prevLabel={prevLabel} clickLabel={t("Lượt bấm", "Clicks")} convLabel={METRIC.ctor} shopCartRate={shopCart} gapLabel={internal ? "GMV đang hụt (chỉ OPS thấy)" : undefined} tone="dn" />
        </DemoPanel>
      )}
      {cur.hidden.length > 0 && (
        <DemoPanel title={t("Chốt tốt nhưng ít người thấy", "Sells well but seen by few")} sub={t(`${METRIC.ctor} cao hơn nhóm cùng giá từ 30%, phần hiển thị nhỏ hơn phần GMV.`, `${METRIC.ctor} at least 30% above its price range, with a smaller share of impressions than of GMV.`)}>
          <VerdictTable rows={cur.hidden} prevOf={prevOf} prevLabel={prevLabel} clickLabel={t("Lượt bấm", "Clicks")} convLabel={METRIC.ctor} tone="up" />
        </DemoPanel>
      )}
      {internal && cur.refundTop.length > 0 && (
        <DemoPanel title="Sản phẩm hoàn tiền nhiều (chỉ OPS thấy)" sub={`Cả shop hoàn ${fmtVndShort(cur.refunds)}, bằng ${fmtFixed(pct(cur.refunds, cur.all.gmv) ?? 0, 0)}% GMV. Tiền hoàn trong tháng có cả đơn đặt từ tháng trước.`}>
          <DemoTable
            html={tbl(
              ["Sản phẩm", "Tiền hoàn", "Phần trong tiền hoàn cả shop", "Refund rate"],
              cur.refundTop.map((r) => [{ t: esc(skuLabel(r.sku.name)), c: "w" }, fmtVndShort(r.sku.refunds), `${Math.round(pct(r.sku.refunds, cur.refunds) ?? 0)}%`, { t: `${Math.round(r.rate)}%`, c: "dn" }]),
              [0]
            )}
          />
        </DemoPanel>
      )}
    </DemoPage>
  );
};
