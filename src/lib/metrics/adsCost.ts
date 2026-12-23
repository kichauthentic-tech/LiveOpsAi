import { LiveSession } from "../../types";

// Ads cost của MỘT ca = `live_session_reports.ads_cost`, một con số nhập ở hai cửa (0262): khối file số liệu lúc giao ca và màn
// "Lịch sử ca" của host/trợ. Ads của cả tháng lấy từ file TikTok/Shopee Ads ở Nhập Ads — KHÔNG cộng hai số.
// Không phải chi phí agency: ngân sách Ads do brand trả (`adsBudgetBy: "brand"`) ⇒ P&L và Kế Toán không trừ số này (23/12; trước
// đó công thức có trừ nhưng 0 ca nào có số — để nguyên thì team vừa nhập là lãi tụt sai).
export function sessionAdsCost(session: LiveSession): number | undefined {
  return session.report?.adsCost;
}
