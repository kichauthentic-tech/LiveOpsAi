// Đường link cho từng trang (audit UX 2026-09-26, P1). App không có router — tab và workspace là state
// trong App.tsx, lưu localStorage — nên URL luôn là "/": không gửi được link "Report Tháng CROCS" cho
// ai, nút Back thoát khỏi app, F5 phụ thuộc localStorage của máy. Module này chỉ ánh xạ hai chiều
// (tab + workspace) ↔ pathname; App.tsx đẩy URL theo state và đọc lại khi mở link / bấm Back.
//
// Slug cố định theo id tab (KHÔNG suy từ nhãn menu) để đổi tên menu không làm gãy link đã gửi.
//   Agency:  /so-ca, /ke-hoach-thang, ...        Brand: /brand/crocs/report-thang, ...

import type { ChannelScope } from "./reportPlatform";

export type RouteWorkspace = { type: "agency" } | { type: "brand"; brandId: string };

const AGENCY_TAB_SLUGS: Record<string, string> = {
  agency_overview: "dashboard",
  month_plan: "ke-hoach-thang",
  shift_scheduling: "nhan-su-ca",
  calendar: "bang-van-hanh",
  studio_calendar: "lich-studio",
  sessions: "so-ca",
  finalize: "chot-so-ca",
  roster: "dieu-phoi-lich",
  open_vacancies: "ca-thieu-nguoi",
  host_performance: "hieu-suat-host",
  weekly_report: "bao-cao-tuan",
  leaderboard: "leader-board",
  talents: "talent-pool",
  studios: "studios",
  crm: "crm",
  tiktok_api: "tiktok-api",
  pnl: "pnl",
  accounting: "ke-toan",
  hr_timesheet: "hcns",
  user_settings: "phan-quyen",
  ai_training: "ai-training",
  account_settings: "tai-khoan",
  // talent
  my_shifts: "ca-cua-toi",
  shift_registered: "da-dang-ky",
  talent_history: "lich-su-ca",
  my_talent_profile: "ho-so"
};

const BRAND_TAB_SLUGS: Record<string, string> = {
  brand_dashboard: "dashboard",
  brand_calendar: "lich",
  brand_sessions: "so-ca",
  brand_skus: "sku",
  brand_live_basket: "gio-live",
  brand_monthly_report: "report-thang",
  brand_month_timeline: "analytics",
  brand_commitment_view: "cam-ket",
  brand_next_month_plan: "ke-hoach-thang-sau",
  brand_affiliate: "affiliate",
  brand_ads_report: "nhap-ads",
  brand_dataraw: "du-lieu-goc",
  brand_price_plan: "gia-du-kien",
  account_settings: "tai-khoan"
};

const invert = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));
// Link cũ của tab đã gộp (gộp cấu hình 06/10) vẫn mở được: "Cam Kết Hợp Đồng" bên Agency → CRM, "Rate Card" của
// brand → tab Hợp Đồng của brand. Run-rate gộp vào Dashboard (22/10). Toàn Cảnh Brand (và Điều Phối Phát Hành đã gộp vào nó) gỡ 06/12 ⇒ mở Bảng Vận Hành · Cả tháng như Phòng Điều Hành.
// Phòng Điều Hành gộp vào Bảng Vận Hành (24/10): trả id cũ "control_room" để App mở đúng chế độ "Cả tháng" rồi đổi về "calendar".
// Bàn Trainer đổi tên thành Điều Phối Lịch Live (24/10): link cũ /ban-trainer vẫn mở màn này.
const AGENCY_SLUG_TO_TAB: Record<string, string> = { ...invert(AGENCY_TAB_SLUGS), "cam-ket-hop-dong": "crm", "ho-tro-van-hanh": "calendar", "hom-nay": "my_shifts", "run-rate": "agency_overview", "phat-hanh-report": "control_room", "toan-canh-brand": "control_room", "phong-dieu-hanh": "control_room", "ban-trainer": "roster", "cai-dat": "account_settings", finance: "pnl" };
// Toàn Cảnh Tháng đổi tên thành Analytics (27/12): link cũ /toan-canh-thang vẫn mở màn này.
const BRAND_SLUG_TO_TAB: Record<string, string> = { ...invert(BRAND_TAB_SLUGS), "rate-card": "brand_commitment_view", "toan-canh-thang": "brand_month_timeline" };

/** "Franklin Sports" → "franklin-sports". Bỏ dấu tiếng Việt, đ → d. */
export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function brandSlug(brand: { id: string; name: string }): string {
  return slugify(brand.name) || brand.id;
}

/** null khi chưa dựng được link (brand chưa nạp xong / tab không có slug) — App giữ nguyên URL. */
export function routeToPath(
  workspace: RouteWorkspace,
  tab: string,
  brands: { id: string; name: string }[]
): string | null {
  if (workspace.type === "agency") {
    const slug = AGENCY_TAB_SLUGS[tab];
    return slug ? `/${slug}` : null;
  }
  const brand = brands.find((b) => b.id === workspace.brandId);
  const slug = BRAND_TAB_SLUGS[tab];
  if (!brand || !slug) return null;
  return `/brand/${brandSlug(brand)}/${slug}`;
}

export type ParsedPath =
  | { type: "agency"; tab: string }
  | { type: "brand"; brandSlug: string; tab: string | null };

/** Đọc pathname. Brand chỉ trả slug — App đối chiếu với danh sách brand khi đã nạp. */
export function parsePath(pathname: string): ParsedPath | null {
  const parts = pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
  if (parts.length === 0) return null;
  if (parts[0] === "brand") {
    if (!parts[1]) return null;
    return { type: "brand", brandSlug: parts[1], tab: parts[2] ? BRAND_SLUG_TO_TAB[parts[2]] ?? null : null };
  }
  const tab = AGENCY_SLUG_TO_TAB[parts[0]];
  return tab ? { type: "agency", tab } : null;
}

export function findBrandBySlug<B extends { id: string; name: string }>(brands: B[], slug: string): B | undefined {
  return brands.find((b) => brandSlug(b) === slug || b.id === slug);
}

// Sàn đang xem ở Brand workspace (06/10) — query `?san=tiktok|shopee|tong` để link gửi đi mở đúng sàn. Không có ⇒ mặc định
// (App: mở sàn đầu của brand; không còn "tong" từ 07/10).
// `?san=` của bộ lọc kênh (Bước 3 đa sàn): một sàn, hoặc "tat-ca" ở màn mọi kênh (khối riêng từng sàn, không cộng số).
const SAN_SLUGS: Record<ChannelScope, string> = { TikTok: "tiktok", Shopee: "shopee", all: "tat-ca" };

export function parsePlatformParam(search: string): ChannelScope | null {
  const v = new URLSearchParams(search).get("san")?.toLowerCase();
  const hit = (Object.keys(SAN_SLUGS) as ChannelScope[]).find((k) => SAN_SLUGS[k] === v);
  return hit ?? null;
}

/** `search` mới với `san` = scope (null = bỏ tham số). Giữ nguyên các tham số khác. */
export function withPlatformParam(search: string, scope: ChannelScope | null): string {
  const q = new URLSearchParams(search);
  if (scope) q.set("san", SAN_SLUGS[scope]);
  else q.delete("san");
  const out = q.toString();
  return out ? `?${out}` : "";
}

// Tab của màn Analytics (27/12), nhớ ở `?phan=` để tải lại trang, đổi sàn và gửi link vẫn mở đúng phần. Tab đầu là mặc định,
// không ghi lên địa chỉ. Thêm phần mới = thêm một dòng ở đây và một nhánh vẽ ở MonthTimeline.
export const ANALYTICS_TABS = [
  { id: "overview", slug: "toan-canh", label: "Toàn cảnh" },
  { id: "orders", slug: "don-hang", label: "Đơn hàng" },
  { id: "traffic", slug: "nguon-khach", label: "Nguồn khách" },
  { id: "customers", slug: "khach-hang", label: "Khách hàng" }
] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number]["id"];

export function parseAnalyticsTab(search: string): AnalyticsTab {
  const v = new URLSearchParams(search).get("phan");
  return ANALYTICS_TABS.find((t) => t.slug === v)?.id ?? ANALYTICS_TABS[0].id;
}

/** `search` mới với tab đang xem. Tab mặc định hoặc null (rời màn) = bỏ tham số. */
export function withAnalyticsTab(search: string, tab: AnalyticsTab | null): string {
  const q = new URLSearchParams(search);
  const hit = ANALYTICS_TABS.find((t) => t.id === tab);
  if (hit && hit !== ANALYTICS_TABS[0]) q.set("phan", hit.slug);
  else q.delete("phan");
  const out = q.toString();
  return out ? `?${out}` : "";
}
