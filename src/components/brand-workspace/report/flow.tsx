import React, { createContext, useContext } from "react";
import { byLang, t } from "../../../lib/displayLang";
import type { InsightBlocks } from "../../../lib/report/pageInsights";
import type { ReportSectionId } from "./theme";

// Flow Report Tháng 11 trang (28/12/2026), chung cho TikTok và Shopee: mỗi trang một chủ đề, ghép từ các phần của bản
// 12–15 trang cũ. User 28/12: khung giờ, hàng, khách, Ads, Affiliate mỗi thứ một tab, đừng gộp lại; Key Metrics đứng trước Nguyên nhân. Phần nào của bản cũ thành phần con thì chỉ còn một dòng tiêu đề; khối bị cắt không vẽ khi `lean`.
// Report phát hành TRƯỚC mốc này giữ nguyên bố cục cũ (`isClassicReport`), vì brand đã đọc bản đó.

/** Report phát hành trước lúc này vẫn mở bằng bố cục cũ. */
export const FLOW_START = "2026-12-28T00:00:00+07:00";
export const isClassicReport = (r: { status?: string; publishedAt?: string | null } | null | undefined): boolean =>
  r?.status === "published" && !!r.publishedAt && Date.parse(r.publishedAt) < Date.parse(FLOW_START);

export interface FlowState {
  /** Đang vẽ theo flow mới: khối đã cắt thì bỏ. */
  lean: boolean;
  /** Phần con: thay đầu trang bằng tiêu đề này; null = không có tiêu đề (khối đầu tiên đã tự nói). */
  part?: string | null;
  /** Phần con vẫn giữ hàng ô số của nó. */
  kpis?: boolean;
  /** Phần con vẫn giữ ô Insight của nó (thiếu = chỉ hiện khi đội từng sửa tay). */
  insight?: boolean;
}
const FlowContext = createContext<FlowState>({ lean: false });
export const useFlow = (): FlowState => useContext(FlowContext);

export const FlowPage: React.FC<{ children: React.ReactNode }> = ({ children }) => <FlowContext.Provider value={{ lean: true }}>{children}</FlowContext.Provider>;
export const FlowPart: React.FC<{ title?: string | null; kpis?: boolean; insight?: boolean; children: React.ReactNode }> = ({ title = null, kpis, insight, children }) => (
  <FlowContext.Provider value={{ lean: true, part: title, kpis, insight }}>{children}</FlowContext.Provider>
);

/** Tiêu đề của một phần trong trang. */
export const PartHead: React.FC<{ title: string; text?: React.ReactNode }> = ({ title, text }) => (
  <div className="ph part">
    <h3>{title}</h3>
    {text && <p>{text}</p>}
  </div>
);

/** Quan sát lặp lại tiêu đề trang, Tác động lặp lại ô số ⇒ bản tự sinh chỉ còn Nguyên nhân và Đề xuất. Câu đội sửa tay vẫn hiện. */
export const leanBlocks = (b: InsightBlocks): InsightBlocks => ({ ...b, observe: "", impact: "" });

export type FlowPageId = "summary" | "changes" | "why" | "people" | "slots" | "products" | "customers" | "ads" | "affiliate" | "next" | "keymetrics";
/** Trang trong thanh mục lục: bố cục cũ hoặc flow mới. */
export type PageId = ReportSectionId | FlowPageId;
// Nhãn ngắn để 11 mục nằm vừa một hàng.
export const FLOW_PAGES: { id: FlowPageId; label: string; title: string }[] = byLang(
  () => [
    { id: "summary", label: t("Kết quả", "Results"), title: t("Kết quả", "Results") },
    { id: "changes", label: t("Diễn biến", "Timeline"), title: t("Diễn biến tháng", "How the month unfolded") },
    { id: "keymetrics", label: "Key Metrics", title: "Key Metrics" },
    { id: "why", label: t("Nguyên nhân", "Root cause"), title: t("Nguyên nhân livestream tăng, giảm", "What drove livestream results") },
    { id: "people", label: "Host", title: "Host" },
    { id: "slots", label: t("Khung giờ", "Time slots"), title: t("Khung giờ", "Time slots") },
    { id: "products", label: t("Sản phẩm", "Products"), title: t("Sản phẩm", "Products") },
    { id: "customers", label: t("Khách hàng", "Customers"), title: t("Khách hàng", "Customers") },
    { id: "ads", label: "Ads", title: "Ads" },
    { id: "affiliate", label: "Affiliate", title: "Affiliate" },
    { id: "next", label: t("Tháng sau", "Next month"), title: t("Tháng sau", "Next month") }
  ],
  []
);

/** Link cũ `#mr-orders` mở đúng trang đang chứa phần đó. */
const HOME: Record<string, FlowPageId> = { shop: "why", orders: "customers", traffic: "customers", nmv: "customers", growth: "customers", channels: "summary", promo: "products" };
export const flowPageOf = (id: string): FlowPageId | null => (FLOW_PAGES.some((p) => p.id === id) ? (id as FlowPageId) : HOME[id] ?? null);

export interface FlowNav { pages: { id: FlowPageId; label: string; title: string }[]; no: (id: string) => string; title: (id: string) => string }
export function flowNav(shown: Record<FlowPageId, boolean>): FlowNav {
  const pages = FLOW_PAGES.filter((p) => shown[p.id]);
  const at = (id: string) => { const home = flowPageOf(id); return pages.find((p) => p.id === home) ?? null; };
  return { pages, no: (id) => { const p = at(id); return p ? String(pages.indexOf(p) + 1) : ""; }, title: (id) => at(id)?.title ?? "" };
}
