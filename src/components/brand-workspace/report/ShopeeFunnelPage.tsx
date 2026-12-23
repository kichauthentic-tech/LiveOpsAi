import React from "react";
import { fmtFixed, fmtVndFull, fmtVndShort } from "../../../lib/format";
import { fmtInt } from "./format";
import { t } from "../../../lib/displayLang";
import { SHOPEE_SHOP } from "../../../lib/metricGlossary";
import { isBigChange } from "../../../lib/report/changeThreshold";
import { pct } from "../../../lib/dataraw/productFunnel";
import type { ShopeeFunnel } from "../../../lib/report/shopeeFunnel";
import { shopeeFunnelHeadline, skuLabel } from "../../../lib/report/funnelInsight";
import { DemoHead, DemoLegend, DemoPage, DemoPanel, DemoTable, Html } from "./DemoBlocks";
import { esc, hbars, tbl } from "./demoCharts";
import { VerdictTable, withChange } from "./FunnelPage";

// Trang Phễu mua hàng của report Shopee (24/12): khách vào shop → xem sản phẩm → thêm giỏ → đặt, rồi từng sản phẩm.
// Dữ liệu: bốn file 0263 (lib/dataraw/shopeeTraffic.ts), dựng ở lib/report/shopeeFunnel.ts. Thiếu file nào thì ẩn khối đó.

const p1 = (v: number) => `${fmtFixed(v, 1)}%`;

export const ShopeeFunnelPage: React.FC<{
  no: string;
  title: string;
  cur: ShopeeFunnel;
  prev: ShopeeFunnel | null;
  prevLabel: string;
  /** Người trong đội xem: thêm cột GMV đang hụt. */
  internal?: boolean;
}> = ({ no, title, cur, prev, prevLabel, internal = false }) => {
  const { traffic: tr, steps: s } = cur;
  const [ptr, ps] = [prev?.traffic, prev?.steps];
  const prevOf = (name: string) => {
    const x = prev?.clicked[name];
    return x && x[0] >= 50 ? pct(x[1], x[0]) : null;
  };
  /** "17,6% ▲ 12%": tỷ lệ so với khách xem, kèm mức đổi từ 10% so tháng trước. */
  const stepText = (k: "cartVisitors" | "buyers" | "buyersConfirmed") => {
    const now = pct(s![k], s!.visitors), before = ps ? pct(ps[k], ps.visitors) : null;
    const d = now != null && before != null && before > 0 ? (now / before - 1) * 100 : null;
    return `${fmtInt(s![k])} · ${p1(now ?? 0)}${d != null && isBigChange(d) ? ` ${d > 0 ? "▲" : "▼"} ${Math.abs(Math.round(d))}%` : ""}`;
  };
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={shopeeFunnelHeadline(cur)} />
      {s && s.visitors > 0 && (
        <DemoPanel title={t("Từ xem đến mua", "From view to order")} sub={t("Khách tính theo từng ngày.", "Shoppers counted per day.")}>
          <Html
            className="hb"
            html={hbars(
              [
                { name: t("Xem sản phẩm", "View a product"), value: s.visitors, text: fmtInt(s.visitors) },
                { name: t("Thêm vào giỏ", "Add to cart"), value: s.cartVisitors, text: stepText("cartVisitors") },
                { name: t("Đặt mua", "Place an order"), value: s.buyers, text: stepText("buyers") },
                { name: t("Đơn đã xác nhận", "Order confirmed"), value: s.buyersConfirmed, text: stepText("buyersConfirmed") }
              ]
            )}
          />
        </DemoPanel>
      )}
      {tr && (
        <DemoPanel title={t("Khách vào shop", "Shop visitors")}>
          <DemoTable
            html={tbl(
              [t("Khách", "Visitors"), t("Khách mới", "New"), t("Khách từng vào", "Returning"), t("Vào rồi thoát ngay", "Left right away"), t("Thời gian xem", "Time spent"), t("Người theo dõi mới", "New followers")],
              [[
                withChange(tr.visitors, ptr?.visitors, fmtInt), withChange(tr.newVisitors, ptr?.newVisitors, fmtInt), withChange(tr.oldVisitors, ptr?.oldVisitors, fmtInt),
                withChange(tr.bounceRate, ptr?.bounceRate, p1, false), withChange(tr.seconds, ptr?.seconds, (v) => t(`${Math.round(v)} giây`, `${Math.round(v)}s`)), withChange(tr.newFollowers, ptr?.newFollowers, fmtInt)
              ]]
            )}
          />
        </DemoPanel>
      )}
      {prev && <DemoLegend><span>{t(`Mũi tên: đổi từ 10% so với ${prevLabel}.`, `Arrows: change of 10% or more vs ${prevLabel}.`)}</span></DemoLegend>}
      {cur.leaks.length > 0 && (
        <DemoPanel title={t("Nhiều người xem, ít người mua", "Many viewers, few buyers")} sub={t("Tỷ lệ chuyển đổi thấp hơn sản phẩm cùng tầm giá từ 30%.", "Conversion rate at least 30% below items in the same price range.")}>
          <VerdictTable rows={cur.leaks} prevOf={prevOf} prevLabel={prevLabel} clickLabel={t("Khách xem", "Viewers")} convLabel={t("Tỷ lệ chuyển đổi", "Conversion rate")} shopCartRate={cur.cartRate} gapLabel={internal ? "GMV đang hụt (chỉ OPS thấy)" : undefined} tone="dn" />
        </DemoPanel>
      )}
      {cur.hidden.length > 0 && (
        <DemoPanel title={t("Bán tốt nhưng ít người thấy", "Sells well but seen by few")} sub={t("Tỷ lệ chuyển đổi cao hơn nhóm cùng giá từ 30%, phần hiển thị nhỏ hơn phần GMV.", "Conversion rate at least 30% above its price range, with a smaller share of impressions than of GMV.")}>
          <VerdictTable rows={cur.hidden} prevOf={prevOf} prevLabel={prevLabel} clickLabel={t("Khách xem", "Viewers")} convLabel={t("Tỷ lệ chuyển đổi", "Conversion rate")} tone="up" />
        </DemoPanel>
      )}
      {cur.priceAlerts.length > 0 && (
        <DemoPanel title={t("Shopee xếp giá kém cạnh tranh", "Flagged by Shopee as uncompetitive price")}>
          <DemoTable
            html={tbl(
              [t("Sản phẩm", "Product"), t("Giá đang bán", "Current price"), t("Khách xem", "Viewers"), t("Tỷ lệ chuyển đổi", "Conversion rate"), SHOPEE_SHOP.totalSales],
              cur.priceAlerts.map((r) => [{ t: esc(skuLabel(r.name)), c: "w" }, fmtVndFull(r.price), fmtInt(r.visitors), r.visitors > 0 ? p1((r.buyers / r.visitors) * 100) : "—", fmtVndShort(r.sales)]),
              [0]
            )}
          />
        </DemoPanel>
      )}
      {cur.repeat.length > 0 && (
        <DemoPanel title={t("Sản phẩm khách mua lại nhiều", "Most repurchased products")}>
          <Html className="hb" html={hbars(cur.repeat.map((r) => ({ name: skuLabel(r.name), value: r.rate, text: `${p1(r.rate)} · ${fmtInt(r.orders)} ${t("đơn", "orders")}` })))} />
        </DemoPanel>
      )}
      {cur.flash && cur.flash.orders > 0 && (
        <DemoPanel title={t("Flash Sale của shop", "In-shop Flash Sale")}>
          <DemoTable
            html={tbl(
              [SHOPEE_SHOP.totalSales, t("Đơn", "Orders"), t("Người mua", "Buyers"), t("Lượt hiển thị", "Impressions"), t("Lượt bấm", "Clicks")],
              [[
                withChange(cur.flash.sales, prev?.flash?.sales, fmtVndShort), withChange(cur.flash.orders, prev?.flash?.orders, fmtInt), withChange(cur.flash.buyers, prev?.flash?.buyers, fmtInt),
                fmtInt(cur.flash.impressions), fmtInt(cur.flash.clicks)
              ]]
            )}
          />
        </DemoPanel>
      )}
    </DemoPage>
  );
};
