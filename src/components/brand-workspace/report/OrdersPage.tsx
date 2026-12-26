import React from "react";
import { t } from "../../../lib/displayLang";
import { isCampDay } from "../../../lib/report/monthChanges";
import type { CampOverrides } from "../../../lib/campaignDays";
import type { OrderBook } from "../../../lib/orders/orderView";
import { orderHeadline, orderKpis, OrderPanels, orderSpan } from "../orders/OrderPanels";
import { DemoHead, DemoKpis, DemoPage, DemoPanel } from "./DemoBlocks";

// Trang "Đơn hàng" của Report Tháng (26/12/2026): khách đặt giờ nào, kênh nào, thực trả bao nhiêu, hủy vì sao. Phí sàn không có ở đây.
const FILE: Record<"TikTok" | "Shopee", string> = { TikTok: "Đơn hàng (Quản lý đơn hàng → Xuất)", Shopee: "Đơn hàng (Order.all)" };

export const OrdersPage: React.FC<{ no: string; title: string; platform: "TikTok" | "Shopee"; book: OrderBook | null; prev: OrderBook | null; camps: CampOverrides | null; canManage: boolean }> = ({ no, title, platform, book, prev, camps, canManage }) => {
  const isCamp = React.useCallback((d: string) => isCampDay(d, camps), [camps]);
  if (!book) {
    return (
      <DemoPage>
        <DemoHead no={no} title={title} headline={t("Chưa có file đơn hàng", "No order file yet")} />
        {canManage && <DemoPanel title={t("Cần cập nhật", "Update needed")}><p className="pns">Tải file {FILE[platform]} của tháng này lên Dữ Liệu Gốc, rồi bấm "Cập nhật số liệu" ở trên.</p></DemoPanel>}
      </DemoPage>
    );
  }
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={orderHeadline(book)} />
      <DemoKpis items={orderKpis(book, prev)} />
      <p className="pns">{orderSpan(book)}</p>
      <OrderPanels b={book} prev={prev} isCamp={isCamp} />
    </DemoPage>
  );
};
