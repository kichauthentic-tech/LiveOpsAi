import React from "react";
import { fmtFixed, fmtVndShort } from "../../../lib/format";
import { t } from "../../../lib/displayLang";
import { signedVnd } from "../../../lib/report/story";
import { kolSentence, type KolItem, type KolMoves, type ShopeeKol } from "../../../lib/report/shopeeKol";
import { DemoLegend, DemoPanel, Html } from "./DemoBlocks";
import { diverge, hbars } from "./demoCharts";

// KOL trên Shopee (report Shopee, trang Do kênh nào): doanh thu đổi vì ai ngừng, ai mới, rồi KOL bán nhiều nhất.

const rows = (xs: KolItem[], cls?: string) => xs.map((x) => ({ name: x.name, value: x.sales, cls, text: `${fmtVndShort(x.sales)}<small>${fmtFixed(x.orders)} ${t("đơn", x.orders === 1 ? "order" : "orders")}</small>` }));

export const KolPanel: React.FC<{ kol: ShopeeKol; moves: KolMoves | null; prevLabel: string }> = ({ kol, moves: m, prevLabel }) => (
  <DemoPanel title="KOL">
    <p className="say">{kolSentence(kol, m, prevLabel)}</p>
    {m && (
      <Html className="dv" html={diverge([
        { name: t(`${m.lost.count} KOL không còn ra đơn`, `${m.lost.count} KOLs stopped selling`), value: -m.lost.sales, text: signedVnd(-m.lost.sales) },
        { name: t(`${m.fresh.count} KOL mới ra đơn`, `${m.fresh.count} KOLs newly selling`), value: m.fresh.sales, text: signedVnd(m.fresh.sales) },
        { name: t(`${m.kept.count} KOL bán cả hai tháng`, `${m.kept.count} KOLs in both months`), sub: `${fmtVndShort(m.kept.prev)} → ${fmtVndShort(m.kept.cur)}`, value: m.kept.cur - m.kept.prev, text: signedVnd(m.kept.cur - m.kept.prev) }
      ].filter((r) => r.value !== 0))} />
    )}
    <div className="pnh" style={{ marginTop: 18 }}>{t("KOL bán nhiều nhất tháng này", "Top KOLs this month")}</div>
    <Html className="hb wide" html={hbars(rows(kol.list.slice(0, 6)))} />
    {m && m.lost.top.length > 0 && (
      <>
        <div className="pnh" style={{ marginTop: 18 }}>{t(`Bán được ở ${prevLabel}, tháng này không ra đơn`, `Sold in ${prevLabel}, no order this month`)}</div>
        <Html className="hb wide" html={hbars(rows(m.lost.top, "red"))} />
      </>
    )}
    <DemoLegend><span>{kol.buyers > 0 ? t(`${fmtFixed(kol.newBuyers)} trong ${fmtFixed(kol.buyers)} người mua qua KOL là khách mới. `, `${fmtFixed(kol.newBuyers)} of ${fmtFixed(kol.buyers)} buyers through KOLs are new. `) : ""}{t("Đơn đã xác nhận, theo trang KOL của Shopee; đã nằm trong các kênh ở trên, không cộng thêm.", "Confirmed orders from Shopee's KOL page; already counted in the channels above, not additional.")}</span></DemoLegend>
  </DemoPanel>
);
