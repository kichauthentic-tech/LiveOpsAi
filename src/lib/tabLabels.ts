// Tên hiển thị của từng tab, tra được cả khi KHÔNG đứng ở workspace đó — màn "Lượt Mở Tab" cần gọi tên mọi tab,
// còn menu trong App.tsx chỉ dựng mục của workspace + role hiện tại. Giữ khớp nhãn menu: tests/routes.test.ts
// so từng `{ id, label }` trong App.tsx với bảng này.

export const AGENCY_TAB_LABELS: Record<string, string> = {
  agency_overview: "Dashboard",
  month_plan: "Kế Hoạch Tháng",
  shift_scheduling: "Nhân sự ca", // màn agency đã bỏ 08/10 (chốt người ở Bảng Vận Hành) — giữ tên để "Lượt Mở Tab" đọc được lượt cũ; talent vẫn dùng id này (Đăng Ký Ca)
  calendar: "Bảng Vận Hành",
  studio_calendar: "Lịch & Studio",
  sessions: "Sổ Ca",
  finalize: "Chốt số ca",
  run_rate: "Run-rate",
  control_room: "Phòng Điều Hành", // gộp vào Bảng Vận Hành (chế độ "Cả tháng") 24/10 — giữ tên để "Lượt Mở Tab" đọc được lượt cũ
  roster: "Điều Phối Lịch Live",
  open_vacancies: "Ca thiếu người",
  ops_support: "Hỗ Trợ Vận Hành", // gộp vào Dashboard brand 28/09, tab agency 07/10, gộp vào Bảng Vận Hành 08/10 — giữ tên để "Lượt Mở Tab" đọc được lượt cũ
  weekly_report: "Báo Cáo Tuần",
  host_performance: "Review Đội Live",
  leaderboard: "Leader Board",
  talents: "Talent Pool",
  studios: "Studios & Gear",
  crm: "CRM",
  brand_commitment: "Cam Kết Hợp Đồng", // tab đã gộp vào CRM + Kế Hoạch Tháng (06/10) — giữ tên để "Lượt Mở Tab" đọc được lượt cũ
  tiktok_api: "TikTok API",
  pnl: "P&L",
  finance: "Finance", // đến 06/12 là "Finance & P&L" — khối lãi chuyển sang menu P&L
  accounting: "Kế Toán",
  hr_timesheet: "HCNS",
  user_settings: "Phân Quyền & Role",
  ai_training: "AI Training Center",
  account_settings: "Tài Khoản Của Tôi",
  my_shifts: "Ca của tôi", // 11–16/10 là "Hôm Nay" (app talent T1); bản 2 16/10 về lại "Ca Của Tôi"
  shift_registered: "Ca đã đăng ký",
  talent_history: "Lịch sử ca",
  talent_calendar: "Lịch & Studio", // đã bỏ khỏi app talent 08/11 — giữ tên để "Lượt Mở Tab" đọc được lượt cũ,
  my_talent_profile: "Tôi",
  talent_settings: "Cài đặt" // đã gộp vào Tài khoản 09/11 — giữ tên để "Lượt Mở Tab" đọc được lượt cũ
};

// Cùng id nhưng talent thấy tên khác (menu talent).
export const TALENT_TAB_LABELS: Record<string, string> = {
  shift_scheduling: "Đăng ký ca"
};

export const BRAND_TAB_LABELS: Record<string, string> = {
  brand_dashboard: "Dashboard",
  brand_calendar: "Lịch Vận Hành",
  brand_sessions: "Sổ Ca",
  brand_skus: "Sản phẩm lên live",
  brand_live_basket: "Giỏ live đề xuất",
  brand_monthly_report: "Report Tháng",
  brand_month_timeline: "Analytics",
  brand_commitment_view: "Hợp Đồng",
  brand_next_month_plan: "Kế Hoạch Tháng Sau",
  brand_rate_card: "Rate Card", // đã gộp vào tab Hợp Đồng (06/10) — giữ tên cho lượt mở cũ
  brand_affiliate: "Affiliate",
  brand_ads_report: "Nhập Ads",
  brand_dataraw: "Dữ Liệu Gốc",
  brand_price_plan: "Scheme & Giá",
  account_settings: "Tài Khoản Của Tôi"
};

export function tabLabel(workspace: "agency" | "brand", tab: string, role?: string): string {
  if (workspace === "brand") return BRAND_TAB_LABELS[tab] ?? tab;
  if (role === "talent" && TALENT_TAB_LABELS[tab]) return TALENT_TAB_LABELS[tab];
  return AGENCY_TAB_LABELS[tab] ?? tab;
}
