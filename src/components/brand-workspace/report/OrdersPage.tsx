import React from "react";
import { t } from "../../../lib/displayLang";
import { isCampDay } from "../../../lib/report/monthChanges";
import type { CampOverrides } from "../../../lib/campaignDays";
import type { OrderBook } from "../../../lib/orders/orderView";
import { orderHeadline, orderKpis, OrderPanels, orderSpan, type OrderPart } from "../orders/OrderPanels";
import { DemoHead, DemoKpis, DemoPage, DemoPanel } from "./DemoBlocks";

// Trang "Đơn hàng" của Report Tháng (26/12/2026): khách đặt giờ nào, kênh nào, thực trả bao nhiêu, hủy vì sao. Phí sàn không có ở đây.
const FILE: Record<"TikTok" | "Shopee", string> = { TikTok: "Đơn hàng (Quản lý đơn hàng → Xuất)", Shopee: "Đơn hàng (Order.all)" };

export const OrdersPage: React.FC<{ no: string; title: string; platform: "TikTok" | "Shopee"; book: OrderBook | null; prev: OrderBook | null; camps: CampOverrides | null; canManage: boolean;
  /** Flow 7 trang rải phần đơn hàng ra nhiều trang: chỉ vẽ các phần này. */ parts?: OrderPart[]; hideItems?: boolean; /** Câu thêm dưới hàng ô số. */ note?: React.ReactNode }> = ({ no, title, platform, book, prev, camps, canManage, parts, hideItems, note }) => {
  const isCamp = React.useCallback((d: string) => isCampDay(d, platform, camps), [camps, platform]);
  const pay = parts?.includes("pay");
  if (parts && !pay) return book ? <OrderPanels b={book} prev={prev} isCamp={isCamp} parts={parts} /> : null;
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
      <DemoHead no={no} title={title} headline={orderHeadline(book, pay ? "pay" : undefined)} />
      <DemoKpis items={orderKpis(book, prev).slice(0, pay ? 3 : 4)} />
      <p className="pns">{orderSpan(book)}{note && <>. {note}</>}</p>
      <OrderPanels b={book} prev={prev} isCamp={isCamp} parts={parts} hideItems={hideItems} />
    </DemoPage>
  );
};
