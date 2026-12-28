import React from "react";
import { t } from "../../../lib/displayLang";
import type { CampOverrides } from "../../../lib/campaignDays";
import type { OrderBook } from "../../../lib/orders/orderView";
import { orderHeadline, orderKpis } from "../orders/OrderPanels";
import { DemoHead, DemoKpis, DemoPage, DemoPanel, type DemoKpi } from "./DemoBlocks";
import { fmtM } from "./demoCharts";
import { type HostPageData, type HostSlotRow, metricOf, SlotPanel } from "./HostPage";
import { OrdersPage } from "./OrdersPage";

// Trang "Khung giờ" của Report Tháng (28/12/2026): phiên bắt đầu giờ nào có GMV/giờ cao, khách đặt hàng giờ nào.

/** Khung dưới 3 phiên chưa đủ để gọi là cao nhất hay thấp nhất (cùng mức với câu Insight). */
const MIN_SLOT = 3;

export const slotEnds = (slots: HostSlotRow[]): { best: HostSlotRow | null; worst: HostSlotRow | null } => {
  const xs = slots.filter((s) => s.cur != null && s.curN >= MIN_SLOT).sort((a, b) => b.cur! - a.cur!);
  return { best: xs[0] ?? null, worst: xs.length > 1 ? xs[xs.length - 1] : null };
};

export const SlotsPage: React.FC<{ no: string; title: string; platform: "TikTok" | "Shopee"; data: HostPageData; book: OrderBook | null; prev: OrderBook | null; camps: CampOverrides | null; canManage: boolean; insight?: React.ReactNode }> = ({ no, title, platform, data, book, prev, camps, canManage, insight }) => {
  const word = metricOf(data).gmvPerHour;
  const { best, worst } = slotEnds(data.slots);
  const tile = (lab: string, s: HostSlotRow): DemoKpi => ({ lab, val: s.label, note: `${fmtM(s.cur!)}, ${s.curN} ${t("phiên", "sessions")}` });
  const kpis: DemoKpi[] = [
    ...(best ? [tile(t(`Khung có ${word} cao nhất`, `Highest ${word} by start time`), best)] : []),
    ...(worst ? [tile(t(`Khung có ${word} thấp nhất`, `Lowest ${word} by start time`), worst)] : []),
    ...(book ? [orderKpis(book, prev)[3]] : [])
  ];
  const headline = [
    best && worst ? t(`Phiên bắt đầu trong khung ${best.label.toLowerCase()} có ${word} cao nhất`, `Sessions starting in the ${best.label.toLowerCase()} have the highest ${word}`) : "",
    book ? orderHeadline(book, "hours") : ""
  ].filter(Boolean).join(". ") || t("Chưa đủ phiên để so các khung giờ", "Not enough sessions to compare start times");
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      {kpis.length > 0 && <DemoKpis items={kpis} />}
      <SlotPanel data={data} />
      {book
        ? <OrdersPage no="" title="" platform={platform} book={book} prev={prev} camps={camps} canManage={canManage} parts={["hours"]} />
        : canManage && <div data-export-hide><DemoPanel title={t("Cần cập nhật", "Update needed")}><p className="pns">Tải file Đơn hàng của tháng này lên Dữ Liệu Gốc, rồi bấm "Cập nhật số liệu" ở trên để có giờ khách đặt.</p></DemoPanel></div>}
      {insight}
    </DemoPage>
  );
};
