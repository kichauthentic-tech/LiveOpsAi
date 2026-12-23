import { byLang, t } from "../displayLang";
import type { ReportScope } from "./reportScope";

// MẪU REPORT THÁNG (23/12) — tách "report gửi brand" khỏi "phân tích nội bộ".
//   full     = mẫu cũ, đủ trang (mặc định: chưa chọn gì thì report không đổi một dòng nào);
//   brand    = mẫu gọn gửi brand, 5–9 trang theo dịch vụ đã khai ở CRM;
//   analysis = các trang phân tích, CHỈ vai nội bộ mở được, không vào file gửi brand.
// Lựa chọn lưu theo THÁNG × SÀN ở section_notes (khoá REPORT_LAYOUT_KEY) — report đã gửi các tháng trước giữ nguyên mẫu cũ.

export type ReportLayout = "full" | "brand" | "analysis";
export const REPORT_LAYOUT_KEY = "report_layout";

/** Mẫu brand đang thấy của tháng. Giá trị lạ hoặc chưa lưu ⇒ mẫu đầy đủ. */
export function savedReportLayout(notes: Record<string, { text: string }> | null | undefined): "full" | "brand" {
  return notes?.[REPORT_LAYOUT_KEY]?.text === "brand" ? "brand" : "full";
}

/** Trang chỉ có ở mẫu gọn / phân tích (các trang khác dùng lại của mẫu đầy đủ). */
export type CompactPageId = "growth" | "live" | "channels" | "customers" | "highlights" | "answers";
export type BrandPageId = "summary" | "growth" | "live" | "channels" | "customers" | "ads" | "affiliate" | "highlights" | "next";
export type AnalysisPageId = "answers" | "why" | "shop" | "people" | "products" | "keymetrics";

/** Trang của report gửi brand theo dịch vụ YFB nhận: chỉ live = 5, thêm Ads + Affiliate = 7, vận hành shop = 9. */
export function brandPages(scope: Pick<ReportScope, "ads" | "affiliate" | "shopOps">): BrandPageId[] {
  return [
    "summary",
    "growth",
    "live",
    ...(scope.shopOps ? (["channels", "customers"] as const) : []),
    ...(scope.ads ? (["ads"] as const) : []),
    ...(scope.affiliate ? (["affiliate"] as const) : []),
    "highlights",
    "next"
  ];
}

export const BRAND_PAGE_META: Record<BrandPageId, { label: string; title: string }> = byLang(() => ({
  summary: { label: t("Tổng quan", "Overview"), title: t("Tổng quan & KPI", "Overview & KPI") },
  growth: { label: t("Tăng trưởng", "Growth"), title: t("Tăng trưởng so với các tháng trước", "Growth vs previous months") },
  live: { label: "Livestream", title: t("Hiệu suất livestream", "Livestream performance") },
  channels: { label: t("Kênh bán", "Sales channels"), title: t("Kênh bán", "Sales channels") },
  customers: { label: t("Khách, khuyến mãi", "Customers, promotions"), title: t("Khách, khuyến mãi và vận hành", "Customers, promotions and operations") },
  ads: { label: "Ads", title: t("Quảng cáo", "Advertising") },
  affiliate: { label: "Affiliate", title: "Affiliate" },
  highlights: { label: t("Nổi bật và vấn đề", "Highlights & issues"), title: t("Nổi bật và vấn đề", "Highlights & issues") },
  next: { label: t("Tháng sau", "Next month"), title: t("Kế hoạch tháng sau & hành động", "Next month's plan & actions") }
}));

// Phân tích là màn nội bộ ⇒ luôn tiếng Việt. Tiêu đề là câu hỏi, câu kết luận và việc nên làm nằm ngay dưới.
export const ANALYSIS_PAGES: AnalysisPageId[] = ["answers", "why", "shop", "people", "products", "keymetrics"];
export const ANALYSIS_PAGE_META: Record<AnalysisPageId, { label: string; title: string }> = {
  answers: { label: "Kết luận và việc", title: "Mỗi câu hỏi một kết luận, một việc" },
  why: { label: "GMV đổi do đâu", title: "GMV đổi do đâu?" },
  shop: { label: "Livestream hay cả shop", title: "Do livestream hay do cả shop?" },
  people: { label: "Khung giờ, host", title: "Khung giờ và host nào nên thêm, nên giảm?" },
  products: { label: "Sản phẩm, khuyến mãi", title: "Sản phẩm nào đẩy, sửa, bỏ? Khuyến mãi nào giữ?" },
  keymetrics: { label: "Mọi chỉ số", title: "Chỉ số nào đổi nhiều nhất?" }
};
