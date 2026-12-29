import React from "react";
import { isCampDay } from "../../../lib/report/monthChanges";
import type { CampOverrides } from "../../../lib/campaignDays";
import type { CustomerBook } from "../../../lib/customers/customerBook";
import { customerHeadline, customerKpis, CustomerPanels, customerSpan } from "../customers/CustomerPanels";
import { METRIC } from "../../../lib/metricGlossary";
import { DemoHead, DemoKpis, DemoPage } from "./DemoBlocks";

// Khối đầu trang Khách hàng của Report Tháng TikTok (29/12/2026): khách mới, khách quen. Cùng số với tab Khách hàng của Analytics.
// Shopee đã có phần này ở "Khách mua".
export const CustomersPage: React.FC<{ no: string; title: string; book: CustomerBook; prev: CustomerBook | null; brand: string; camps: CampOverrides | null }> = ({ no, title, book, prev, brand, camps }) => {
  const isCamp = React.useCallback((d: string) => isCampDay(d, "TikTok", camps), [camps]);
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={customerHeadline(book)} />
      <DemoKpis items={customerKpis(book, prev)} />
      <p className="pns">{customerSpan(book)}.</p>
      <CustomerPanels b={book} brand={brand} word={METRIC.gmv} isCamp={isCamp} />
    </DemoPage>
  );
};
