import { byLang, t } from "../displayLang";

// MẪU REPORT THÁNG (23/12, làm lại 25/12) — tách "report gửi brand" khỏi "phân tích nội bộ".
// Trên màn chỉ có 2 nút (user chốt 26/12): "Gửi brand" = brand, "Nội bộ" = analysis + full.
//   brand    = 5 trang: kết quả → vì sao → do kênh nào → do sản phẩm nào → tháng sau làm gì. Bản duy nhất gửi brand;
//   analysis = các trang phân tích, CHỈ vai nội bộ mở được, không vào file gửi brand;
//   full     = mẫu cũ, đủ trang: chỗ tra số của đội. Brand chỉ còn thấy ở report ĐÃ phát hành trước T12/2026 (không đổi một dòng nào).
// Mẫu của từng THÁNG × SÀN lưu ở section_notes (khoá REPORT_LAYOUT_KEY); app tự ghi khi phát hành, không bắt ops chọn.

export type ReportLayout = "full" | "brand" | "analysis";
export const REPORT_LAYOUT_KEY = "report_layout";
/** Report đã phát hành trước tháng này mà chưa lưu mẫu ⇒ brand đã đọc bản đủ trang, giữ nguyên. */
export const STORY_FROM_MONTH = "2026-12";

/** Mẫu gửi brand của tháng: theo mẫu đã lưu; chưa lưu thì 5 trang, trừ report cũ đã phát hành. */
export function savedReportLayout(notes: Record<string, { text: string }> | null | undefined, month: string, published: boolean): "full" | "brand" {
  const saved = notes?.[REPORT_LAYOUT_KEY]?.text;
  return saved === "brand" || saved === "full" ? saved : published && month < STORY_FROM_MONTH ? "full" : "brand";
}

/** Trang chỉ có ở mẫu câu chuyện / phân tích (các trang khác là của mẫu đầy đủ). */
export type CompactPageId = "result" | "reasons" | "sources" | "items" | "plan" | "answers";
export type BrandPageId = "result" | "reasons" | "sources" | "items" | "plan";
export type AnalysisPageId = "answers" | "why" | "shop" | "sources" | "items" | "people" | "products" | "keymetrics";

/** Năm trang cho mọi brand. Dịch vụ YFB nhận chỉ đổi khối BÊN TRONG trang (Ads, phiên creator, khuyến mãi). */
export const BRAND_PAGES: BrandPageId[] = ["result", "reasons", "sources", "items", "plan"];

export const BRAND_PAGE_META: Record<BrandPageId, { label: string; title: string }> = byLang(() => ({
  result: { label: t("Kết quả", "Results"), title: t("Kết quả tháng", "Results of the month") },
  reasons: { label: t("Vì sao", "Why"), title: t("Vì sao GMV đổi", "Why GMV changed") },
  sources: { label: t("Do kênh nào", "Which channel"), title: t("Do kênh nào", "Which channel drove it") },
  items: { label: t("Do sản phẩm nào", "Which product"), title: t("Do sản phẩm nào", "Which products drove it") },
  plan: { label: t("Tháng sau làm gì", "Next month"), title: t("Tháng sau làm gì", "What to do next month") }
}));

// Phân tích là màn nội bộ ⇒ luôn tiếng Việt. Tiêu đề là câu hỏi, câu kết luận và việc nên làm nằm ngay dưới.
export const ANALYSIS_PAGES: AnalysisPageId[] = ["answers", "why", "shop", "sources", "items", "people", "products", "keymetrics"];
export const ANALYSIS_PAGE_META: Record<AnalysisPageId, { label: string; title: string }> = {
  answers: { label: "Kết luận và việc", title: "Mỗi câu hỏi một kết luận, một việc" },
  why: { label: "GMV đổi do đâu", title: "GMV đổi do đâu?" },
  shop: { label: "Livestream hay cả shop", title: "Do livestream hay do cả shop?" },
  sources: { label: "Kênh nào nghẽn", title: "Video, creator, Product card: chỗ nào nghẽn?" },
  items: { label: "Sản phẩm cần sửa", title: "Khách bấm mà không mua sản phẩm nào?" },
  people: { label: "Khung giờ, host", title: "Khung giờ và host nào nên thêm, nên giảm?" },
  products: { label: "Sản phẩm, khuyến mãi", title: "Sản phẩm nào đẩy, sửa, bỏ? Khuyến mãi nào giữ?" },
  keymetrics: { label: "Mọi chỉ số", title: "Chỉ số nào đổi nhiều nhất?" }
};
