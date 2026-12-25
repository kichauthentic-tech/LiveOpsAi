import React from "react";
import { fmtFixed } from "../../../lib/format";
import { t } from "../../../lib/displayLang";
import { said } from "../../../lib/report/funnelInsight";
import { cancelProducts, cancelRate, cancelSentence, isHighCancel, oneBuyerNote, reasonLabel, type ShopeeCancel } from "../../../lib/report/shopeeCancel";
import { DemoLegend, DemoPanel, Html } from "./DemoBlocks";
import { hbars } from "./demoCharts";

// Vì sao khách huỷ đơn (report Shopee, trang Vì sao). Chỉ có số tổng, không có thông tin khách.

export const CancelPanel: React.FC<{ cancel: ShopeeCancel; prev?: ShopeeCancel | null; prevLabel: string }> = ({ cancel: c, prev, prevLabel }) => {
  const products = cancelProducts(c);
  const one = oneBuyerNote(c);
  return (
    <DemoPanel title={t("Vì sao khách hủy đơn", "Why shoppers cancel")}>
      <p className="say">{cancelSentence(c, prev, prevLabel)}{one ? ` ${one}` : ""}</p>
      {c.reasons.length > 0 && (
        <Html className="hb wide" html={hbars(c.reasons.slice(0, 7).map((r) => ({
          name: reasonLabel(r.key), value: r.cancelled, cls: r.key === "other" ? undefined : "red", dim: r.key === "other",
          text: `${fmtFixed(r.cancelled)} ${t("đơn", r.cancelled === 1 ? "order" : "orders")}<small>${fmtFixed(r.lostBuyers)} ${t("khách bỏ hẳn", "lost")}</small>`
        })))} />
      )}
      {products.length > 0 && (
        <>
          <div className="pnh" style={{ marginTop: 18 }}>{t("Sản phẩm hay bị hủy", "Products cancelled most often")}</div>
          <Html className="hb wide" html={hbars(products.map((x) => ({
            name: said(x.name), value: x.rate, mark: cancelRate(c), cls: isHighCancel(x.rate, c) ? "red" : undefined,
            text: `${fmtFixed(x.rate, 0)}%<small>${t(`${fmtFixed(x.cancelled)} trên ${fmtFixed(x.orders)} đơn`, `${fmtFixed(x.cancelled)} of ${fmtFixed(x.orders)}`)}</small>`
          })), 100)} />
        </>
      )}
      <DemoLegend><span>{products.length > 0 ? t("Vạch là mức chung của shop. ", "The line is the shop average. ") : ""}{t("Khách bỏ hẳn: hủy và không còn đơn nào khác trong tháng.", "Lost: cancelled and no other order that month.")}{c.giftOrders > 0 ? t(` Không tính ${c.giftOrders} đơn chỉ có quà tặng.`, ` Excludes ${c.giftOrders} gift-only orders.`) : ""}</span></DemoLegend>
    </DemoPanel>
  );
};
