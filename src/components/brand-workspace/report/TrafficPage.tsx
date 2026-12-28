import React from "react";
import { t } from "../../../lib/displayLang";
import { METRIC } from "../../../lib/metricGlossary";
import type { TrafficBook } from "../../../lib/traffic/trafficBook";
import { trafficHeadline, trafficKpis, TrafficPanels, trafficSpan } from "../traffic/TrafficPanels";
import { DemoHead, DemoKpis, DemoPage, DemoPanel } from "./DemoBlocks";
import { fmtM } from "./demoCharts";

// Trang "Nguồn khách" của Report Tháng (27/12/2026): khách vào thẻ sản phẩm từ đâu. Cùng số với tab Nguồn khách của Analytics.
type Platform = "TikTok" | "Shopee";
const FILE: Record<Platform, string> = { TikTok: "Nguồn khách (nguon-khach_TikTok_….csv)", Shopee: "Shop Stats" };
const WORD: Record<Platform, () => string> = { TikTok: () => METRIC.gmv, Shopee: () => t("Doanh số", "Sales") };

export const TrafficPage: React.FC<{ no: string; title: string; platform: Platform; book: TrafficBook | null; prev: TrafficBook | null; canManage: boolean }> = ({ no, title, platform, book, prev, canManage }) => {
  if (!book) {
    return (
      <DemoPage>
        <DemoHead no={no} title={title} headline={t("Chưa có số liệu nguồn khách", "No traffic source data yet")} />
        {canManage && <DemoPanel title={t("Cần cập nhật", "Update needed")}><p className="pns">Tải file {FILE[platform]} của tháng này lên Dữ Liệu Gốc, rồi bấm "Cập nhật số liệu" ở trên.</p></DemoPanel>}
      </DemoPage>
    );
  }
  const word = WORD[platform]();
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={trafficHeadline(book, word)} />
      <DemoKpis items={trafficKpis(book, prev, word)} />
      <p className="pns">{trafficSpan(book)}.{book.gifts > 0 && ` ${t(`Doanh số gồm ${fmtM(book.gifts)} quà tặng mà Shopee vẫn ghi giá.`, `Sales include ${fmtM(book.gifts)} of free gifts that Shopee records with a price.`)}`}</p>
      <TrafficPanels b={book} prev={prev} word={word} />
    </DemoPage>
  );
};
