import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, Suspense } from "react";
import { rememberBrandId } from "./lib/defaultBrand";
import { requestCrmFocus } from "./lib/crmFocus";
import { todayVn } from "./lib/performance/brandCommitment";
import { UserRole, LiveSession, PermissionKey, RolePermissionsMap, SystemUser, AuditLogEntry, Talent, Studio, Equipment, Brand, SessionFinance, ShiftSlot, BrandSku, PromoScheme, AppNotification, BrandChannel } from "./types";
import { ChannelBar } from "./components/common/ChannelBar";
import { PageHeader, PlatformBlockContext } from "./components/common/PageHeader";
import { TabErrorFallback } from "./components/common/TabErrorFallback";
import { ErrorBoundary } from "./lib/errorReporting";
import { fetchTalents, updateTalent, updateMyTalentProfile, deleteTalent } from "./lib/db/talents";
import { createStudio, updateStudio, deleteStudio } from "./lib/db/studios";
import { createEquipment, updateEquipment, deleteEquipment } from "./lib/db/equipments";
import { fetchSessions, finalizeShiftSlot, updateSession, switchSessionPlatform, deleteSession, cancelSession, setSessionExcluded, setSessionStaffSegments } from "./lib/db/sessions";
import { SessionActionsContext } from "./lib/sessionActionsContext";
import { planScheduledChange, type ScheduleEdit } from "./lib/scheduling/scheduledChange";
import { rosterMoveSession, rosterReassign } from "./lib/db/roster";
import { CLOSED_MONTH_NOTICE, isSessionMonthClosed } from "./lib/closedMonth";
import { createBrand, updateBrand, deleteBrand } from "./lib/db/brands";
import { fetchUsers, updateUserProfile, inviteUser, deleteUserAccount, InviteUserPayload, setUserEmail, resetUserPassword } from "./lib/db/users";
import type { GrantResult } from "./lib/talentAccounts";
import { createAuditLog } from "./lib/db/auditLogs";
import { updateRolePermissions } from "./lib/db/rolePermissions";
import { upsertSessionFinance, setSessionFinanceApproval } from "./lib/db/finance";
import { updateAiAgentPrompt } from "./lib/db/aiAgentPrompts";
import { upsertBrandPlatformCommissionRate, upsertBrandPlatformRate, upsertBrandPlatformReturnRate, upsertBrandServiceScope, type ServiceScopePatch } from "./lib/db/brandPlatformRates";
import { setBrandStudio } from "./lib/db/brandStudios";
import { refreshShiftSlots, createShiftSlot, deleteShiftSlot } from "./lib/db/shiftSlots";
import { refreshShiftRegistrations, registerForSlot, unregisterFromSlot } from "./lib/db/shiftRegistrations";
import { fetchTalentRateHistory } from "./lib/db/talentRateHistory";
import { fetchBrandPlatformRateHistory } from "./lib/db/brandPlatformRateHistory";
import { createBrandSku, importBrandSkus, updateBrandSku, deleteBrandSku } from "./lib/db/brandSkus";
import { createPromoScheme, updatePromoScheme, deletePromoScheme } from "./lib/db/promoSchemes";
import { fetchBoostTargets, fetchLockedPlanTargets } from "./lib/db/monthPlans";
import { errorMessage } from "./lib/errorMessage";
import { requestShiftDropout } from "./lib/db/notifications";
import { createShiftSwap, respondShiftSwap, cancelShiftSwap, decideShiftSwap, type CreateSwapInput } from "./lib/db/shiftSwaps";
import { useShiftSwaps } from "./hooks/useShiftSwaps";
import {
  Menu,
  ShieldCheck,
  Lock,
  ShieldAlert,
  PanelLeftClose,
  PanelLeftOpen
} from "lucide-react";
import { AppSidebar } from "./components/AppSidebar";
import { TalentTabBar } from "./components/talent/TalentTabBar";
import { myClashes, mySessions, openSlotsFrom } from "./lib/talent/myShifts";
import { myBadgeCount } from "./lib/talent/agenda";
import { myPendingAcks } from "./lib/talent/acks";
import { useShiftAcks } from "./hooks/useShiftAcks";
import { useShiftExpectations } from "./hooks/useShiftExpectations";
import type { BoardView } from "./lib/todoList";
import type { OpsView } from "./components/OpsBoard";
import { getTodayDate } from "./lib/dateUtils";
import { Header, WorkspaceContext } from "./components/Header";
import { Login } from "./components/Login";
import { ResetPasswordScreen } from "./components/ResetPasswordScreen";
import { useAuth } from "./hooks/useAuth";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useToast } from "./hooks/useToast";
import { useNotifications } from "./hooks/useNotifications";
import type { NewTalentAccountPayload } from "./components/TalentMatcher";
import { saveEngineParams } from "./lib/db/engineParams";
import { logTabView } from "./lib/db/tabViews";
import { findBrandBySlug, parsePath, parsePlatformParam, routeToPath, withPlatformParam } from "./lib/routes";
import { inChannelScope, isScheduleOnly, LEGACY_PLATFORM, REPORT_PLATFORMS, resolveChannelScope, type ChannelScope, type ReportPlatform, type SchedulePlatform } from "./lib/reportPlatform";
import { deriveChannels, platformsOfBrand } from "./lib/channels";
import { profileOf } from "./lib/platforms/profiles";
import { createBrandChannel, updateBrandChannel } from "./lib/db/brandChannels";
import { lazyNamed } from "./lib/lazyNamed";
import { dropPrefetched, type TabPrefetchCtx } from "./lib/db/prefetch";
import { useWorkspaceData, TABS_NEED_BRAND_SKUS } from "./hooks/useWorkspaceData";
import { setDisplayLang } from "./lib/displayLang";
import {
  CALENDAR_TABS,
  TABS_NEEDING_SHELL_ONLY,
  TABS_WITHOUT_CORE_DATA,
  TABS_WITHOUT_NAV_ITEM,
  agencyNavGroups,
  TAB_CHANNEL_SCOPE,
  brandNavGroups,
  getDefaultTabForRole
} from "./lib/appNav";
import { roleLabel } from "./lib/roleLabel";


// Mỗi tab một chunk riêng, tải khi mở tab (xem src/lib/lazyNamed.ts). Chỉ dùng bên trong <Suspense> của khu nội dung tab.
const BrandCalendar = lazyNamed(() => import("./components/brand-workspace/BrandCalendar"), "BrandCalendar");
const BrandLiveBasket = lazyNamed(() => import("./components/brand-workspace/BrandLiveBasket"), "BrandLiveBasket");
const BrandSkuShowcase = lazyNamed(() => import("./components/brand-workspace/BrandSkuShowcase"), "BrandSkuShowcase");
const BrandMonthlyReport = lazyNamed(() => import("./components/brand-workspace/BrandMonthlyReport"), "BrandMonthlyReport");
const BrandDashboard = lazyNamed(() => import("./components/brand-workspace/BrandDashboard"), "default");
const BrandAdsReport = lazyNamed(() => import("./components/brand-workspace/BrandAdsReport"), "BrandAdsReport");
const BrandCommitmentView = lazyNamed(() => import("./components/brand-workspace/BrandCommitmentView"), "BrandCommitmentView");
const BrandAffiliateTable = lazyNamed(() => import("./components/brand-workspace/BrandAffiliateTable"), "BrandAffiliateTable");
const BrandNextMonthPlan = lazyNamed(() => import("./components/brand-workspace/BrandNextMonthPlan"), "BrandNextMonthPlan");
const BrandDataRaw = lazyNamed(() => import("./components/brand-workspace/BrandDataRaw"), "BrandDataRaw");
const AccountSettings = lazyNamed(() => import("./components/AccountSettings"), "AccountSettings");
const MyTalentProfile = lazyNamed(() => import("./components/MyTalentProfile"), "MyTalentProfile");
const SessionLedger = lazyNamed(() => import("./components/SessionLedger"), "SessionLedger");
const LiveCalendar = lazyNamed(() => import("./components/LiveCalendar"), "LiveCalendar");
const TalentMatcher = lazyNamed(() => import("./components/TalentMatcher"), "TalentMatcher");
const StudioEquipment = lazyNamed(() => import("./components/StudioEquipment"), "StudioEquipment");
const CrmProjects = lazyNamed(() => import("./components/CrmProjects"), "CrmProjects");
const TikTokApiAutomation = lazyNamed(() => import("./components/TikTokApiAutomation"), "TikTokApiAutomation");
const FinanceHr = lazyNamed(() => import("./components/FinanceHr"), "FinanceHr");
const Accounting = lazyNamed(() => import("./components/Accounting"), "Accounting");
const PnlDashboard = lazyNamed(() => import("./components/pnl/PnlDashboard"), "PnlDashboard");
const UserRoleSettings = lazyNamed(() => import("./components/UserRoleSettings"), "UserRoleSettings");
const AiTrainingCenter = lazyNamed(() => import("./components/AiTrainingCenter"), "AiTrainingCenter");
const AiTrainingHub = lazyNamed(() => import("./components/AiTrainingHub"), "AiTrainingHub");
const EngineTrainingPanel = lazyNamed(() => import("./components/EngineTrainingPanel"), "EngineTrainingPanel");
const LogicRegistryCard = lazyNamed(() => import("./components/LogicRegistryCard"), "LogicRegistryCard");
const RuleComplianceCard = lazyNamed(() => import("./components/RuleComplianceCard"), "RuleComplianceCard");
const LaneMixCard = lazyNamed(() => import("./components/LaneMixCard"), "LaneMixCard");
const OpsBoard = lazyNamed(() => import("./components/OpsBoard"), "OpsBoard");
const TodoPanel = lazyNamed(() => import("./components/TodoPanel"), "TodoPanel");
const GlossaryDialog = lazyNamed(() => import("./components/GlossaryDialog"), "GlossaryDialog");
const HostPerformance = lazyNamed(() => import("./components/HostPerformance"), "HostPerformance");
const WeeklyReport = lazyNamed(() => import("./components/WeeklyReport"), "WeeklyReport");
const Leaderboard = lazyNamed(() => import("./components/Leaderboard"), "Leaderboard");
const MonthClosePanel = lazyNamed(() => import("./components/MonthClosePanel"), "MonthClosePanel");
const TalentShiftSignup = lazyNamed(() => import("./components/TalentShiftSignup"), "default");
const TalentToday = lazyNamed(() => import("./components/talent/TalentToday"), "TalentToday");
const OpsPlanningTodo = lazyNamed(() => import("./components/OpsPlanningTodo"), "default");
const MonthPlan = lazyNamed(() => import("./components/MonthPlan"), "default");
const OpsSupport = lazyNamed(() => import("./components/OpsSupport"), "default");
const OpsMonthView = lazyNamed(() => import("./components/OpsMonthView"), "default");
const RosterBoard = lazyNamed(() => import("./components/RosterBoard"), "RosterBoard");
const OpenVacanciesBoard = lazyNamed(() => import("./components/OpenVacanciesBoard"), "default");
const AgencyDashboard = lazyNamed(() => import("./components/AgencyDashboard"), "AgencyDashboard");

// Tab đã gộp (08/10: Hỗ Trợ Vận Hành → Bảng Vận Hành) — activeTab đã lưu ở localStorage không được rơi vào màn "Quyền Truy Cập Bị Hạn Chế".
// Tab đã gộp: Hỗ Trợ Vận Hành → Bảng Vận Hành; Run-rate → Dashboard (22/10, tab "Tháng này");
// Phòng Điều Hành → Bảng Vận Hành chế độ "Cả tháng" (24/10 — `opsView`, link /phong-dieu-hanh vẫn mở đúng chế độ).
// Toàn Cảnh Brand (+ Điều Phối Phát Hành đã gộp vào nó 23/10) → Bảng Vận Hành · Cả tháng (06/12): khối Chốt tháng chuyển sang đó.
const MONTH_VIEW_TABS = new Set(["control_room", "brands_overview", "report_publish_board"]);
const RENAMED_TABS: Record<string, string> = { ops_support: "calendar", run_rate: "agency_overview", report_publish_board: "calendar", brands_overview: "calendar", control_room: "calendar" };
const renamedTab = (t: string) => RENAMED_TABS[t] ?? t;

// Chunk của từng tab — để tải SONG SONG với đợt nạp dữ liệu (xem `preload` ở lib/lazyNamed.ts). Phải
// khớp với khối render tab bên dưới; thiếu một tab thì tab đó chỉ chậm như trước, không hỏng.
const TAB_CHUNKS: Record<string, { preload: () => void }[]> = {
  calendar: [OpsBoard, TodoPanel, OpsPlanningTodo, OpsSupport, OpsMonthView],
  studio_calendar: [LiveCalendar],
  sessions: [SessionLedger],
  roster: [RosterBoard],
  open_vacancies: [OpenVacanciesBoard],
  my_shifts: [TalentToday],
  shift_scheduling: [TalentShiftSignup],
  shift_registered: [TalentShiftSignup],
  month_plan: [MonthPlan],
  agency_overview: [AgencyDashboard],
  host_performance: [HostPerformance],
  weekly_report: [WeeklyReport],
  leaderboard: [Leaderboard],
  brand_dashboard: [BrandDashboard],
  brand_calendar: [BrandCalendar],
  brand_sessions: [SessionLedger],
  brand_skus: [BrandSkuShowcase],
  brand_live_basket: [BrandLiveBasket],
  brand_monthly_report: [BrandMonthlyReport],
  brand_commitment_view: [BrandCommitmentView],
  brand_next_month_plan: [BrandNextMonthPlan],
  brand_affiliate: [BrandAffiliateTable],
  brand_ads_report: [BrandAdsReport],
  brand_dataraw: [BrandDataRaw],
  talents: [TalentMatcher],
  my_talent_profile: [MyTalentProfile],
  studios: [StudioEquipment],
  crm: [CrmProjects],
  tiktok_api: [TikTokApiAutomation],
  finance: [FinanceHr],
  accounting: [Accounting],
  pnl: [PnlDashboard],
  ai_training: [AiTrainingHub, AiTrainingCenter, LogicRegistryCard, RuleComplianceCard, LaneMixCard, EngineTrainingPanel],
  user_settings: [UserRoleSettings],
  account_settings: [AccountSettings]
};

// Màn có lượt đọc riêng lúc mount (sau cổng `coreDataReady`) — gọi hàm nạp trước của chính màn đó trong
// lúc đợt nạp chung còn chạy (src/lib/db/prefetch.ts). import() trùng với chunk ở TAB_CHUNKS, không tải hai lần.

const TAB_DATA_PREFETCH: Record<string, (ctx: TabPrefetchCtx) => Promise<void>> = {
  agency_overview: (ctx) => import("./components/AgencyDashboard").then((m) => m.prefetchAgencyDashboard(ctx)),
  brand_dashboard: (ctx) => import("./components/brand-workspace/BrandDashboard").then((m) => m.prefetchBrandDashboard(ctx)),
  brand_monthly_report: (ctx) => import("./components/brand-workspace/BrandMonthlyReport").then((m) => m.prefetchBrandMonthlyReport(ctx)),
  brand_ads_report: (ctx) => import("./components/brand-workspace/BrandAdsReport").then((m) => m.prefetchBrandAdsReport(ctx)),
  calendar: (ctx) => import("./components/OpsPlanningTodo").then((m) => m.prefetchOpsPlanning(ctx)),
  month_plan: (ctx) => import("./components/MonthPlan").then((m) => m.prefetchMonthPlan(ctx)),
  crm: (ctx) => import("./components/CrmProjects").then((m) => m.prefetchCrm(ctx)),
  brand_commitment_view: (ctx) => import("./components/brand-workspace/BrandCommitmentView").then((m) => m.prefetchBrandCommitmentView(ctx)),
  brand_next_month_plan: (ctx) => import("./components/brand-workspace/BrandNextMonthPlan").then((m) => m.prefetchBrandNextMonthPlan(ctx)),
  brand_live_basket: (ctx) => import("./components/brand-workspace/BrandLiveBasket").then((m) => m.prefetchBrandLiveBasket(ctx)),
  brand_skus: (ctx) => import("./components/brand-workspace/BrandSkuShowcase").then((m) => m.prefetchBrandSkuShowcase(ctx)),
  brand_dataraw: (ctx) => import("./components/brand-workspace/BrandDataRaw").then((m) => m.prefetchBrandDataRaw(ctx))
};

const STORAGE_PREFIX = "liveops_os_v2_";

function loadStorage<T>(key: string, fallback: T): T {
  try {
    const item = localStorage.getItem(STORAGE_PREFIX + key);
    return item ? JSON.parse(item) : fallback;
  } catch {
    return fallback;
  }
}

function saveStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch (e) {
    console.error("Failed to save state to localStorage:", e);
  }
}


export default function App() {
  const { session, profile, profileError, loading: authLoading, signOut, passwordRecovery, refreshProfile } = useAuth();
  const { showToast } = useToast();

  const currentRole: UserRole = profile?.role ?? "talent";
  // Đăng ký ca cần tải (egress 22/11): chờ hồ sơ; talent chỉ đăng ký của mình ("" = chưa gắn hồ sơ talent), role khác tải đủ.
  const registrationScope: string | null = !profile ? null : profile.role === "talent" ? (profile.assigned_talent_id ?? "") : "all";
  // Report Tháng bật tiếng Anh thì đặt displayLang = "en" lúc nó render; mọi lần App render (đổi tab…) trả về tiếng Việt
  // trước khi dựng màn khác — rời report là các màn còn lại không bị dính chữ/số kiểu Anh (lib/displayLang.ts).
  setDisplayLang("vi");

  // Audit 2026-09-22 (#2.10): mọi effect nạp dữ liệu dưới đây chạy cho MỌI role đã đăng nhập, kể cả
  // talent và brand — app kéo về danh sách tài khoản, audit log, thiết bị, tham số engine... cho
  // những người không có màn hình nào hiện chúng. Sau migration 0105 thì RLS đã trả 0 dòng nên
  // không còn là lỗ dữ liệu, nhưng vẫn là request thừa mỗi lần đăng nhập. Gate ở client là lớp
  // thứ hai, KHÔNG phải lớp bảo vệ — lớp bảo vệ là RLS.
  //
  // `profile` lúc đầu là null nên currentRole rơi về "talent"; vì vậy mọi effect gate theo cờ này
  // phải có `currentRole` trong mảng dependency để chạy lại khi profile nạp xong.
  const isOpsRole = currentRole === "ceo" || currentRole === "admin" || currentRole === "operations";
  const [helpOpen, setHelpOpen] = useState(false);

  // Chuông thông báo (migration 0083) — gate theo PHIÊN, không theo `profile`; đổi user thì hook tự
  // nạp lại vì RLS lọc theo auth.uid() của phiên hiện tại.
  //
  // Vì sao không phải `!!profile` (đổi 2026-10-02): `fetchMyNotifications` KHÔNG dùng gì từ hồ sơ —
  // "RLS đã lọc theo auth.uid(), không cần truyền user" (lib/db/notifications.ts). Nhưng `profile`
  // chỉ có sau một round-trip (`useAuth.loadProfile`), nên gate theo nó đẩy lượt đọc chuông xuống
  // CHẶNG 2 của đợt nạp: đo 2026-10-02 trên bản build, `notifications` luôn khởi hành sau khi đợt 1
  // xong, ở mọi màn. `session` thì có ngay từ localStorage, không cần mạng.
  //
  // Phạm vi đúng của cái lợi — đừng phóng đại: nó làm CHUÔNG hiện sớm hơn ~1 round-trip (sàn mạng
  // đo được 2026-10-02 là 354–1.660 ms/request), KHÔNG làm nội dung chính của màn ra sớm hơn, vì
  // chuông không nằm trên đường găng của màn nào.
  //
  // An toàn: lớp bảo vệ là RLS phía server theo JWT, nên thời điểm client gọi không thay đổi được
  // kết quả. Phiên có mà hồ sơ chưa về (hoặc nạp lỗi) thì cùng lắm là một request vô ích, và hook đã
  // tự chịu lỗi ("chuông hỏng không được làm hỏng app"). Đăng xuất ⇒ `session` null ⇒ hook xoá items
  // như trước.
  const notifications = useNotifications(!!session);
  // Nhường/đổi ca giữa talent (0212): talent thấy yêu cầu có tên mình, ops/trainer thấy tất cả (RLS). Brand không cần.
  const swaps = useShiftSwaps(!!session && (currentRole === "talent" || currentRole === "trainer" || isOpsRole));
  // "shift_scheduling" chỉ là fallback cho lần đầu mở app khi chưa biết role (localStorage rỗng);
  // role thật được set lại ngay bằng getDefaultTabForRole() khi profile load xong (bên dưới).
  // Link riêng cho từng trang (lib/routes.ts, audit UX 2026-09-26): mở app bằng một link cụ thể thì link
  // thắng localStorage. Brand chỉ biết slug lúc này — đối chiếu khi danh sách brand nạp xong (bên dưới).
  const [initialRoute] = useState(() => parsePath(window.location.pathname));
  const [activeTab, setActiveTab] = useState<string>(() =>
    initialRoute ? renamedTab(initialRoute.tab ?? "brand_calendar") : renamedTab(loadStorage("activeTab", "shift_scheduling"))
  );
  // Bảng Vận Hành ("calendar") và Lịch & Studio ("studio_calendar") là hai mục sidebar riêng (2026-10-07). Từ 24/10 `opsView` là chế
  // độ xem của Bảng Vận Hành: "Hôm nay & tuần" | "Cả tháng" (Phòng Điều Hành cũ — id/link cũ `control_room` mở thẳng "Cả tháng").
  const [opsView, setOpsView] = useState<OpsView>(() =>
    MONTH_VIEW_TABS.has(initialRoute ? initialRoute.tab ?? "" : loadStorage("activeTab", "")) ? "month" : "day"
  );
  // Mọi đường mở tab cũ "control_room" (nút "Mô phỏng thêm ca" ở Dashboard gọi thẳng setActiveTab, Back/Forward, navigateTo) đi qua MỘT chỗ:
  // đổi sang Bảng Vận Hành · Cả tháng trước khi vẽ (không lọt vào màn "Quyền truy cập bị hạn chế" — tab không còn trong menu).
  useLayoutEffect(() => {
    if (!MONTH_VIEW_TABS.has(activeTab)) return;
    setOpsView("month");
    setActiveTab("calendar");
  }, [activeTab]);
  // Bấm việc cần làm → Bảng Vận Hành mở sẵn bộ lọc (ca chưa có số / chưa nhận lịch / một ngày; OpsBoard tiêu thụ rồi xoá).
  const [opsRangeRequest, setOpsRangeRequest] = useState<BoardView | null>(null);
  // Q4: ca cần mở sau khi bấm thông báo (OpsBoard tiêu thụ rồi xoá).
  const [notifOpenSessionId, setNotifOpenSessionId] = useState<string | null>(null);
  // Gom việc trên ca (Đợt 2, 21/11): xếp người chỉ ở Điều Phối Lịch Live — màn khác bấm "Xếp người ở Điều Phối" thì mở đúng tuần, chọn sẵn ca.
  const [rosterFocus, setRosterFocus] = useState<{ date: string; slotId?: string; n: number } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Thu gọn sidebar thành thanh icon (w-16) để nhường không gian ngang cho nội dung.
  // Chỉ áp dụng từ breakpoint md trở lên — dưới md sidebar vẫn là drawer trượt như cũ.
  //
  // 3 mảnh state:
  //  - `sidebarPref`: lựa chọn tay của user ở màn rộng (persist).
  //  - `sidebarCollapsed`: trạng thái thật đang render = tự thu gọn ở màn hẹp, ngoài ra đúng `sidebarPref`.
  //
  // Quy tắc CHỈ theo bề ngang màn, KHÔNG theo tab (audit UX 2026-09-29, Đợt 0 #3): trước đây Nhân sự
  // ca / Bảng Vận Hành / Lịch brand tự thu gọn còn tab khác thì không ⇒ đi Kế Hoạch Tháng → Nhân sự
  // ca → Bảng Vận Hành → Sổ Ca thì nội dung nhảy 1.184 ↔ 1.376px và chữ menu mất/hiện liên tục.
  // Ngưỡng 1440px: từ đó lịch còn ≥ 1.136px khi menu mở (đủ 7 cột tháng / lưới phòng theo giờ).
  const [sidebarPref, setSidebarPref] = useState<boolean>(() => loadStorage("sidebarCollapsed", false));
  useEffect(() => saveStorage("sidebarCollapsed", sidebarPref), [sidebarPref]);
  // Lựa chọn tay RIÊNG cho màn hẹp (< 1440px), mặc định thu gọn như cũ. Trước đây mở menu ở màn hẹp chỉ có tác dụng
  // tới lần tải lại — laptop 1.280–1.440px (phổ biến) luôn về ~20 biểu tượng không chữ, người mới phải rê chuột từng
  // cái (audit người mới 2026-10-04, Nhóm 4). Nay mở một lần là nhớ.
  const [sidebarNarrowPref, setSidebarNarrowPref] = useState<boolean>(() => loadStorage("sidebarCollapsedNarrow", true));
  useEffect(() => saveStorage("sidebarCollapsedNarrow", sidebarNarrowPref), [sidebarNarrowPref]);

  const isCalendarModule = CALENDAR_TABS.has(activeTab);
  const isWideScreen = useMediaQuery("(min-width: 1440px)");
  const autoCollapse = !isWideScreen;

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(sidebarPref);
  // Màn hẹp → lựa chọn của màn hẹp (mặc định thu gọn); rộng ra → lựa chọn của màn rộng.
  useEffect(() => {
    setSidebarCollapsed(autoCollapse ? sidebarNarrowPref : sidebarPref);
  }, [autoCollapse, sidebarPref, sidebarNarrowPref]);

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((v) => {
      const next = !v;
      // Màn rộng và màn hẹp nhớ lựa chọn riêng — mở menu ở laptop không làm đổi mặc định ở màn rộng.
      if (autoCollapse) setSidebarNarrowPref(next);
      else setSidebarPref(next);
      return next;
    });
  }, [autoCollapse]);

  // Phím tắt Cmd/Ctrl + B — chuẩn quen thuộc của các app có sidebar (VSCode, Notion...).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  // Giai đoạn A — Workspace Agency ↔ Brand (xem docs/WORKSPACE_HISTORY.md). Chỉ có ý nghĩa với
  // ceo/admin/operations (những role được phép nhìn xuyên brand); role "brand" tự khoá vào
  // đúng 1 brand của họ ở effectiveWorkspace bên dưới, không dùng state raw này.
  const [workspace, setWorkspace] = useState<WorkspaceContext>(() =>
    initialRoute?.type === "agency" ? { type: "agency" } : loadStorage<WorkspaceContext>("workspace", { type: "agency" })
  );
  const [pendingBrandSlug, setPendingBrandSlug] = useState<string | null>(() =>
    initialRoute?.type === "brand" ? initialRoute.brandSlug : null
  );
  // Link /brand/<slug>/… không mở được workspace brand đó: giữ lại lý do để NÓI ĐÚNG.
  //
  // Kiểm 14/11: mở /brand/jockey/dashboard bằng tài khoản admin ra màn "Quyền Truy Cập Bị Hạn Chế … Status:
  // DENIED". Admin không thiếu quyền nào — JOCKEY là brand CÓ THẬT nhưng hợp đồng đã "Đã xong", nên bị ẩn khỏi
  // `visibleBrands`; workspace rơi về Agency trong khi tab vẫn là tab của Brand ⇒ ra màn thiếu quyền. Người đọc
  // đi tìm người cấp quyền, trong khi việc cần làm là mở lại hợp đồng ở CRM.
  //
  // Hai lý do, hai câu khác nhau: brand đã kết thúc hợp tác, hoặc slug không khớp brand nào (đổi tên / gõ sai).
  // Xoá cờ khi người dùng rời trang (navigateTo / bấm menu / Back) — ba lối ra duy nhất khi màn này đang hiện.
  const [brandLinkIssue, setBrandLinkIssue] = useState<{ slug: string; name?: string } | null>(null);
  useEffect(() => saveStorage("workspace", workspace), [workspace]);

  // Dữ liệu nghiệp vụ + các đợt nạp: src/hooks/useWorkspaceData.ts. Trả về state KÈM setter vì các
  // handler bên dưới ghi lạc quan vào state ngay sau khi RPC trả về, không nạp lại cả bảng.
  const {
    rolePermissions,
    setRolePermissions,
    phase6Loading,
    phase6Error,
    financeRecords,
    setFinanceRecords,
    phase7Error,
    tiktokStatus,
    tiktokStatusLoading,
    tiktokStatusError,
    tiktokWebhookEvents,
    aiAgentPrompts,
    setAiAgentPrompts,
    aiAgentPromptsLoading,
    aiAgentPromptsError,
    auditLogs,
    setAuditLogs,
    phase5Error,
    users,
    setUsers,
    phase4Error,
    talents,
    setTalents,
    studios,
    setStudios,
    equipments,
    setEquipments,
    phase1Error,
    setSessions,
    monthlyReports,
    shiftSlots,
    setShiftSlots,
    planTargetsBySlotId,
    setPlanTargetsBySlotId,
    planMonthTotals,
    setPlanMonthTotals,
    planSlotTargets,
    setPlanSlotTargets,
    setBoostTargetsBySlotId,
    engineParams,
    setEngineParams,
    engineParamsUpdatedAt,
    setEngineParamsUpdatedAt,
    engineParamsError,
    engineParamsLoading,
    sessionsError,
    brands,
    setBrands,
    brandsLoaded,
    phase3Error,
    brandPlatformRates,
    setBrandPlatformRates,
    brandStudios,
    setBrandStudios,
    brandChannels,
    setBrandChannels,
    termsPeriods,
    setTermsPeriods,
    termsAvailable,
    monthFeeInputs,
    setMonthFeeInputs,
    talentRules,
    talentBrandRoles,
    setTalentBrandRoles,
    shiftRegistrations,
    setShiftRegistrations,
    phase14Error,
    talentRateHistory,
    setTalentRateHistory,
    brandPlatformRateHistory,
    setBrandPlatformRateHistory,
    phase19Error,
    brandSkus,
    brandSkusReady,
    setBrandSkus,
    phaseB1Error,
    promoSchemes,
    setPromoSchemes,
    phaseC3Error,
    sessions,
    coreDataReady,
    shellDataReady,
    reloadRolePermissions,
    refreshTikTokStatus
  } = useWorkspaceData({ session, currentRole, isOpsRole, activeTab, registrationScope });
  // Cổng dữ liệu của tab đang mở: màn nhập số liệu chỉ cần brand + kênh (TABS_NEEDING_SHELL_ONLY), còn lại chờ đủ ca/talent/report.
  const baseDataReady = TABS_NEEDING_SHELL_ONLY.has(activeTab) ? shellDataReady : coreDataReady;
  // Tab SKU/Giỏ live chờ thêm danh mục SKU (nạp lúc mở tab — egress 22/11).
  const tabDataReady = baseDataReady && (!TABS_NEED_BRAND_SKUS.has(activeTab) || brandSkusReady);
  // Tải chunk tab ngay, không đợi cổng `coreDataReady` ở khối render (cổng đó giữ chunk lại tới khi
  // đợt nạp dữ liệu về xong ⇒ thêm một vòng mạng nối tiếp mỗi lần mở app / đổi tab).
  useEffect(() => {
    TAB_CHUNKS[activeTab]?.forEach((c) => c.preload());
  }, [activeTab]);
  // Previously these fetch errors were only stored in state and never rendered anywhere — a
  // failed fetch left a tab silently empty forever with no indication anything went wrong.
  const [dismissedDataErrorSignature, setDismissedDataErrorSignature] = useState<string | null>(null);
  async function handleUpdateAiAgentPrompt(agentKey: string, systemPrompt: string) {
    const updated = await updateAiAgentPrompt(agentKey, systemPrompt);
    setAiAgentPrompts((prev) => prev.map((p) => (p.agentKey === agentKey ? updated : p)));
  }


  async function handleUpdateSessionFinance(
    sessionId: string,
    patch: Partial<Pick<SessionFinance, "studioCost" | "notes">>
  ) {
    try {
      const updated = await upsertSessionFinance(sessionId, patch);
      setFinanceRecords((prev) => {
        const others = prev.filter((f) => f.sessionId !== sessionId);
        return [...others, updated];
      });
    } catch (e) {
      showToast(`Không thể cập nhật Finance & HR: ${errorMessage(e)}`);
    }
  }

  async function handleSetSessionFinanceApproval(sessionId: string, status: SessionFinance["approvalStatus"]) {
    try {
      const updated = await setSessionFinanceApproval(sessionId, status);
      setFinanceRecords((prev) => {
        const others = prev.filter((f) => f.sessionId !== sessionId);
        return [...others, updated];
      });
    } catch (e) {
      showToast(`Không thể cập nhật trạng thái duyệt: ${errorMessage(e)}`);
    }
  }

  async function handleAddBrandSku(sku: { brandId: string; platform: BrandSku["platform"]; name: string; skuCode: string; flashPrice: number; originalPrice: number }) {
    const created = await createBrandSku({ ...sku, createdBy: profile?.id });
    setBrandSkus((prev) => [...prev, created]);
  }

  async function handleImportBrandSkus(skus: Pick<BrandSku, "brandId" | "platform" | "name" | "flashPrice">[]) {
    const created = await importBrandSkus(skus, profile?.id);
    setBrandSkus((prev) => [...prev, ...created]);
    return created.length;
  }

  async function handleUpdateBrandSku(
    id: string,
    patch: Partial<
      Pick<BrandSku, "name" | "skuCode" | "flashPrice" | "originalPrice" | "isHero" | "pinOrder" | "clearanceRate" | "status" | "notes">
    >
  ) {
    const updated = await updateBrandSku(id, patch);
    setBrandSkus((prev) => prev.map((s) => (s.id === id ? updated : s)));
  }

  async function handleDeleteBrandSku(id: string) {
    await deleteBrandSku(id);
    setBrandSkus((prev) => prev.filter((s) => s.id !== id));
  }

  async function handleAddPromoScheme(scheme: {
    title: string;
    description: string;
    startDate: string;
    endDate: string;
    brandId?: string;
    category?: string;
  }) {
    const created = await createPromoScheme({ ...scheme, createdBy: profile?.id });
    setPromoSchemes((prev) => [...prev, created]);
  }

  async function handleUpdatePromoScheme(
    id: string,
    patch: Partial<Pick<PromoScheme, "title" | "description" | "startDate" | "endDate" | "category">>
  ) {
    const updated = await updatePromoScheme(id, patch);
    setPromoSchemes((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }

  async function handleDeletePromoScheme(id: string) {
    await deletePromoScheme(id);
    setPromoSchemes((prev) => prev.filter((s) => s.id !== id));
  }

  // LocalStorage sync effects
  useEffect(() => saveStorage("activeTab", activeTab), [activeTab]);

  // activeTab và workspace được lưu localStorage nhưng KHÔNG tách theo user, nên trên máy dùng
  // chung chúng đi thẳng từ phiên đăng nhập này sang phiên khác. Cả hai đều mang ý nghĩa phân
  // quyền (tab nào được mở, đang đứng ở brand nào), nên phải reset khi chủ sở hữu đổi.
  // sidebarCollapsed thì không đụng — thuần thẩm mỹ, dùng chung vô hại.
  useEffect(() => {
    if (!profile?.id) return;
    if (loadStorage<string | null>("uiStateOwner", null) === profile.id) return;
    saveStorage("uiStateOwner", profile.id);
    // Mở bằng link cụ thể thì giữ đúng trang của link (quyền vẫn do isTabAllowed/effectiveWorkspace chặn).
    setActiveTab(initialRoute?.tab ?? getDefaultTabForRole(profile.role));
    if (initialRoute?.type !== "brand") setWorkspace({ type: "agency" });
  }, [profile?.id, profile?.role, initialRoute]);

  // 2. DERIVED DATA: Studio equipment count calculated directly from equipment list assignments
  const activeStudios = useMemo(() => {
    return studios.map((s) => {
      const assignedEquips = equipments.filter(
        (e) => e.assignedStudioId === s.id || e.assignedStudioName?.toLowerCase() === s.name?.toLowerCase()
      );
      return {
        ...s,
        equipmentCount: assignedEquips.length
      };
    });
  }, [studios, equipments]);

  // 3. DERIVED DATA: Talent availability status dynamically updated based on active live sessions
  const activeTalents = useMemo(() => {
    return talents.map((t) => {
      const isLiveNow = sessions.some(
        (s) => (s.hostId === t.id || s.hostName?.toLowerCase() === t.name?.toLowerCase()) && s.status === "Live Now"
      );
      // "Đang bận" = có ca chưa diễn ra TRONG HÔM NAY. Trước 06/10 là bất kỳ ca Upcoming nào (kể cả tuần sau) cộng với
      // ô trạng thái gõ tay ở Talent Pool — ô đó đã bỏ, trạng thái chỉ còn suy từ lịch.
      const today = todayVn();
      const isUpcoming = sessions.some(
        (s) => (s.hostId === t.id || s.hostName?.toLowerCase() === t.name?.toLowerCase()) && s.status === "Upcoming" && s.date === today
      );
      let derivedStatus: "Available" | "Busy" | "On Live" = t.availabilityStatus || "Available";
      if (isLiveNow) {
        derivedStatus = "On Live";
      } else if (isUpcoming && derivedStatus === "Available") {
        derivedStatus = "Busy";
      }
      return {
        ...t,
        availabilityStatus: derivedStatus
      };
    });
  }, [talents, sessions]);

  // Đ10/0114: ca đã "loại khỏi báo cáo" bị chặn ĐÚNG MỘT LẦN ở đây. Mọi màn cộng số (Report Tháng,
  // Hiệu Suất Host, cam kết giờ, P&L, Chốt tháng…) nhận `activeSessions`, nên không màn nào
  // phải tự nhớ lọc — đúng loại lỗi sẽ quên ở màn thứ tư. Chỉ Sổ Ca nhận mảng thô (`sessions`) để
  // ops còn tìm lại và bỏ cờ; không có đường đó thì cờ là một chiều.
  // Màn SỐ LIỆU đọc `activeSessions`/`visibleSessions`: bỏ ca Website (sàn chỉ lịch, 20/11) — nó không có GMV/target và `platformOf`
  // sẽ coi nó là TikTok. Lịch + lương đọc `sessions`/`scheduleSessions`/`visibleRawSessions` (có Website).
  const activeSessions = useMemo(() => sessions.filter((s) => !s.excludedFromReports && !isScheduleOnly(s)), [sessions]);
  const scheduleSessions = useMemo(() => sessions.filter((s) => !s.excludedFromReports), [sessions]);
  // Brand đã ngừng hợp tác (CRM → trạng thái "Đã dừng"): ẩn khỏi mọi màn vận hành/số liệu chung, KHÔNG xoá dữ liệu. Các màn cần lịch sử
  // đầy đủ — hồ sơ host (TalentMatcher, MyTalentProfile), Hiệu Suất Host, Finance/Accounting (lương ca cũ), Sổ Ca, CRM (để bật lại) —
  // vẫn nhận `brands`/`activeSessions` nguyên vẹn.
  const hiddenBrandIds = useMemo(() => new Set(brands.filter((b) => b.contractStatus === "Completed").map((b) => b.id)), [brands]);
  const visibleBrands = useMemo(() => brands.filter((b) => !hiddenBrandIds.has(b.id)), [brands, hiddenBrandIds]);
  const visibleSessions = useMemo(() => activeSessions.filter((s) => !hiddenBrandIds.has(s.brandId)), [activeSessions, hiddenBrandIds]);
  const visibleScheduleSessions = useMemo(() => scheduleSessions.filter((s) => !hiddenBrandIds.has(s.brandId)), [scheduleSessions, hiddenBrandIds]);
  const visibleRawSessions = useMemo(() => sessions.filter((s) => !hiddenBrandIds.has(s.brandId)), [sessions, hiddenBrandIds]);
  // Chỉ Sổ Ca nhận danh sách này (prop riêng, không trộn vào `sessions`) — xem SessionLedger.
  const excludedSessions = useMemo(() => sessions.filter((s) => s.excludedFromReports), [sessions]);

  const dataLoadErrors = useMemo(
    () =>
      [
        phase1Error && { key: "phase1", message: phase1Error },
        sessionsError && { key: "sessions", message: sessionsError },
        phase3Error && { key: "phase3", message: phase3Error },
        phase4Error && { key: "phase4", message: phase4Error },
        phase5Error && { key: "phase5", message: phase5Error },
        phase6Error && { key: "phase6", message: phase6Error },
        phase7Error && { key: "phase7", message: phase7Error },
        phase14Error && { key: "phase14", message: phase14Error },
        phase19Error && { key: "phase19", message: phase19Error },
        phaseB1Error && { key: "phaseB1", message: phaseB1Error },
        phaseC3Error && { key: "phaseC3", message: phaseC3Error }
      ].filter((e): e is { key: string; message: string } => Boolean(e)),
    [
      phase1Error,
      sessionsError,
      phase3Error,
      phase4Error,
      phase5Error,
      phase6Error,
      phase7Error,
      phase14Error,
      phase19Error,
      phaseB1Error,
      phaseC3Error
    ]
  );
  const dataLoadErrorSignature = dataLoadErrors.map((e) => e.key + ":" + e.message).join("|");
  const showDataLoadErrorBanner = dataLoadErrors.length > 0 && dismissedDataErrorSignature !== dataLoadErrorSignature;

  // Active User object — derived from the real authenticated Supabase profile, not a fake switcher
  const activeUser: SystemUser = profile
    ? {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: profile.role,
        customRoleTitle: profile.custom_role_title,
        avatar: profile.avatar,
        status: profile.status,
        assignedBrandId: profile.assigned_brand_id ?? undefined,
        assignedTalentId: profile.assigned_talent_id ?? undefined,
        customPermissionOverrides: profile.custom_permission_overrides ?? undefined
      }
    : {
        id: "unknown",
        name: "—",
        email: "",
        role: "talent",
        customRoleTitle: "",
        avatar: "",
        status: "Active",
      };

  // App talent (bản 2, 16/10): ca của chính người này (Đăng Ký Ca chỉ hiện "Bạn đã có", không chặn trùng giờ). Chấm đỏ "Ca của tôi" chỉ đếm việc làm
  // được trên điện thoại — có lịch mới cần xem (1) + chỗ bị xếp trùng giờ; KHÔNG đếm ca "cần giao" (admin giao trên máy phòng
  // live, user chốt 16/10). Chấm của "Đăng ký" = ca đang mở mình chưa đăng ký.
  const myTalentIdForApp = currentRole === "talent" ? activeUser.assignedTalentId : undefined;
  const talentMyShifts = useMemo(() => mySessions(visibleSessions, myTalentIdForApp), [visibleSessions, myTalentIdForApp]);
  const talentClashCount = useMemo(() => myClashes(visibleSessions, myTalentIdForApp, getTodayDate()).length, [visibleSessions, myTalentIdForApp]);
  const talentOpenCount = useMemo(() => {
    if (!myTalentIdForApp) return 0;
    const mine = new Set(shiftRegistrations.filter((r) => r.talentId === myTalentIdForApp).map((r) => r.slotId));
    // 0237: ca đã chốt còn thiếu vai tính vào số ca mở, trừ ca mình đang đứng.
    const mySessionIds = new Set(talentMyShifts.map((m) => m.id));
    return openSlotsFrom(shiftSlots, getTodayDate()).filter((sl) => !mine.has(sl.id) && !(sl.sessionId && mySessionIds.has(sl.sessionId))).length;
  }, [shiftSlots, shiftRegistrations, myTalentIdForApp, talentMyShifts]);
  // T2 (0169): ca mới xếp / đổi giờ chưa bấm "Đã nhận".
  const { acks: talentAcks, loadedAt: talentAcksAt, ack: handleAckShifts } = useShiftAcks(!!myTalentIdForApp);
  const talentAckCount = useMemo(
    () => (talentAcks ? myPendingAcks(visibleSessions, myTalentIdForApp, talentAcks, talentAcksAt).length : 0),
    [visibleSessions, myTalentIdForApp, talentAcks, talentAcksAt]
  );

  // Workspace thật đang áp dụng — role "brand" bị ép cứng vào brand của chính họ (không cho
  // chọn lại); ceo/admin/operations dùng state `workspace` từ switcher; các role khác
  // (talent) luôn ở Agency Workspace vì chưa có nhu cầu nghiệp vụ nhìn theo brand.
  const effectiveWorkspace: WorkspaceContext = useMemo(() => {
    if (currentRole === "brand") {
      return activeUser.assignedBrandId ? { type: "brand", brandId: activeUser.assignedBrandId } : { type: "agency" };
    }
    if (currentRole === "ceo" || currentRole === "admin" || currentRole === "operations") {
      // Audit Module 2 (2026-09-18): `workspace` sống trong localStorage, brand thì có thể đã bị
      // xoá — trước đây Header hiện chữ "Brand" trống, sidebar vẫn là Brand Workspace với dữ liệu
      // rỗng và không có cách nào thoát ngoài mở switcher. Brand đã nạp xong mà không có id đó
      // thì về Agency. Chỉ xét sau khi brands nạp xong, nếu không lần mở đầu (brands = []) sẽ
      // luôn văng về Agency dù workspace hợp lệ.
      if (workspace.type === "brand" && brandsLoaded && !visibleBrands.some((b) => b.id === workspace.brandId)) {
        return { type: "agency" };
      }
      return workspace;
    }
    return { type: "agency" };
  }, [currentRole, workspace, activeUser.assignedBrandId, brandsLoaded, visibleBrands]);
  const currentBrandId = effectiveWorkspace.type === "brand" ? effectiveWorkspace.brandId : undefined;
  // Workspace riêng của kênh Website (chỉ lịch + giờ công): cùng brand nhưng lịch/ca mở chỉ của Website, không số liệu.
  const isWebsiteWs = effectiveWorkspace.type === "brand" && effectiveWorkspace.channel === "Website";
  const currentBrandName = brands.find((b) => b.id === currentBrandId)?.name || "Brand";

  // BỘ LỌC SÀN (Bước 3 lộ trình đa sàn, 07/10): sàn KHÔNG còn là workspace — một workspace Agency + một workspace mỗi brand,
  // sidebar không đổi khi đổi sàn. Màn theo sàn (TAB_CHANNEL_SCOPE) có thanh chọn sàn ở đầu nội dung: màn "mọi kênh" thêm "Tất
  // cả" (khối riêng từng sàn, không cộng số hiệu suất), màn "một kênh" chọn một sàn. Mỗi workspace nhớ lựa chọn + sàn đơn gần
  // nhất (màn một kênh dùng khi lựa chọn đang là "Tất cả"). Link `?san=` thắng lần mở đầu.
  const [urlPlatform] = useState(() => parsePlatformParam(window.location.search));
  const tabScope = TAB_CHANNEL_SCOPE[activeTab];
  const [agencyChoice, setAgencyChoice] = useState<ChannelScope>(() => urlPlatform ?? loadStorage<ChannelScope>("agencyChannelScope", "all"));
  useEffect(() => saveStorage("agencyChannelScope", agencyChoice), [agencyChoice]);
  const [agencySingle, setAgencySingle] = useState<ReportPlatform>(() => (urlPlatform && urlPlatform !== "all" ? urlPlatform : loadStorage<ReportPlatform>("agencyPlatform", "TikTok")));
  useEffect(() => saveStorage("agencyPlatform", agencySingle), [agencySingle]);
  const [brandChoice, setBrandChoice] = useState<Record<string, ChannelScope>>({});
  const [brandSingle, setBrandSingle] = useState<Record<string, ReportPlatform>>({});
  // Kênh brand × sàn (0149) — nguồn DUY NHẤT cho "brand chạy sàn nào". DB chưa có bảng (0149 chưa chạy) ⇒ suy như cũ.
  const channels: BrandChannel[] = useMemo(
    () => brandChannels ?? deriveChannels([...sessions, ...shiftSlots, ...brandStudios, ...brandPlatformRates]),
    [brandChannels, sessions, shiftSlots, brandStudios, brandPlatformRates]
  );
  // Kỳ vọng GMV trên dòng ca của Bảng Vận Hành (25/10) — tính sau khi danh sách đã vẽ.
  const shiftExpect = useShiftExpectations({ enabled: activeTab === "calendar" && isOpsRole, today: todayVn(), sessions: visibleSessions, shiftSlots, brands: visibleBrands, channels, params: engineParams });
  // Sàn agency đang chạy (có ít nhất một kênh).
  const agencyPlatforms: ReportPlatform[] = useMemo(() => {
    const ps = REPORT_PLATFORMS.filter((p) => channels.some((c) => c.platform === p));
    return ps.length > 0 ? ps : [LEGACY_PLATFORM];
  }, [channels]);
  // Brand chưa có kênh nào: workspace vẫn mở được (lịch trống) với sàn mặc định làm khung — CRM nhắc thêm kênh.
  const currentBrandPlatforms: ReportPlatform[] = useMemo(() => {
    const ps = currentBrandId ? platformsOfBrand(channels, currentBrandId) : [];
    return ps.length > 0 ? ps : [LEGACY_PLATFORM];
  }, [currentBrandId, channels]);
  const multiPlatform = currentBrandPlatforms.length > 1;
  // Sàn hợp lệ cho tab đang mở (tab không có nguồn ở một sàn — Affiliate/SKU ở Shopee — thì không chọn được sàn đó).
  const brandTabPlatforms = currentBrandPlatforms.filter((p) => !profileOf(p).hiddenBrandTabs.includes(activeTab));
  const brandPlatformsForTab = brandTabPlatforms.length > 0 ? brandTabPlatforms : currentBrandPlatforms;
  const agencyScope: ChannelScope = resolveChannelScope(agencyChoice, agencySingle, agencyPlatforms, tabScope ?? "one");
  // Sàn đơn của workspace agency (màn một kênh, và màn mọi kênh khi đang lọc một sàn).
  const agencyPlatformState: ReportPlatform = resolveChannelScope(agencyChoice, agencySingle, agencyPlatforms, "one") as ReportPlatform;
  const brandRawChoice: ChannelScope = (currentBrandId && brandChoice[currentBrandId]) || urlPlatform || brandPlatformsForTab[0];
  const brandScope: ChannelScope = resolveChannelScope(brandRawChoice, (currentBrandId && brandSingle[currentBrandId]) || brandPlatformsForTab[0], brandPlatformsForTab, tabScope ?? "one");
  const platformScope: ReportPlatform = resolveChannelScope(brandRawChoice, (currentBrandId && brandSingle[currentBrandId]) || brandPlatformsForTab[0], brandPlatformsForTab, "one") as ReportPlatform;
  const singlePlatform: ReportPlatform = platformScope;
  // Tab của workspace brand nhận ca/ca mở/studio của brand ĐÚNG phạm vi (brand khác giữ nguyên vì engine/OpsSupport đọc lịch toàn agency).
  const inScope = (x: { brandId?: string; platform?: string | null }) => x.brandId !== currentBrandId || (isWebsiteWs ? isScheduleOnly(x) : !isScheduleOnly(x) && inChannelScope(x, brandScope));
  const platformSessions = useMemo(() => (effectiveWorkspace.type === "brand" ? (isWebsiteWs ? visibleScheduleSessions : visibleSessions).filter(inScope) : visibleSessions), [effectiveWorkspace.type, isWebsiteWs, activeSessions, visibleScheduleSessions, currentBrandId, brandScope]); // eslint-disable-line react-hooks/exhaustive-deps
  const platformSlots = useMemo(() => (effectiveWorkspace.type === "brand" ? shiftSlots.filter(inScope) : shiftSlots), [effectiveWorkspace.type, isWebsiteWs, shiftSlots, currentBrandId, brandScope]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickAgencyScope = (scope: ChannelScope) => {
    setAgencyChoice(scope);
    if (scope !== "all") setAgencySingle(scope);
  };
  const pickBrandScope = (brandId: string, scope: ChannelScope) => {
    setBrandChoice((m) => ({ ...m, [brandId]: scope }));
    if (scope !== "all") setBrandSingle((m) => ({ ...m, [brandId]: scope }));
  };
  // Thanh chọn sàn (Bước 3 đa sàn): chỉ ở màn theo sàn và khi có hơn một sàn để chọn. Từ lg nằm trên thanh đầu (Header
  // `scopeControl`), màn hẹp vẽ ở đầu nội dung kèm câu ghi chú (`withNote`). "Mỗi sàn một khối…" đã là mô tả của tiêu đề trang
  // ở chế độ Tất cả kênh (perPlatformBlocks) nên không lặp ở đây.
  const channelBar = (withNote: boolean): React.ReactNode => {
    if (!tabScope || isWebsiteWs) return null;
    if (effectiveWorkspace.type === "brand") {
      if (brandPlatformsForTab.length < 2) return null;
      return (
        <ChannelBar
          platforms={brandPlatformsForTab}
          value={brandScope}
          allowAll={tabScope === "all"}
          onChange={(v) => pickBrandScope(currentBrandId!, v)}
          note={withNote && tabScope === "one" ? "Màn này làm trên một kênh" : undefined}
        />
      );
    }
    if (agencyPlatforms.length < 2) return null;
    return (
      <ChannelBar
        platforms={agencyPlatforms}
        value={agencyScope}
        allowAll={tabScope === "all"}
        onChange={pickAgencyScope}
        note={withNote && tabScope === "one" ? "Màn này làm trên một kênh" : undefined}
      />
    );
  };
  // Kênh brand × sàn cho bộ chọn workspace ở Header (07/10): brand hai sàn hiện thành mục riêng từng sàn + Tổng.
  const brandPlatformsMap = useMemo(
    () => Object.fromEntries(visibleBrands.map((b) => [b.id, platformsOfBrand(channels, b.id)])) as Record<string, ReportPlatform[]>,
    [visibleBrands, channels]
  );

  // Brand có kênh Website (hoặc đã có ca/ca mở Website) ⇒ bộ chọn workspace hiện thêm "<brand> Website".
  const websiteBrandIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of channels) if (c.platform === "Website") ids.add(c.brandId);
    for (const x of sessions) if (isScheduleOnly(x) && x.brandId) ids.add(x.brandId);
    for (const x of shiftSlots) if (isScheduleOnly(x) && x.brandId) ids.add(x.brandId);
    return visibleBrands.filter((b) => ids.has(b.id)).map((b) => b.id);
  }, [channels, sessions, shiftSlots, visibleBrands]);

  // Nạp trước lượt đọc riêng của tab đang mở — CHỈ trong lúc chờ đợt nạp chung (màn chưa mount nên chưa
  // ai `take`; sau đó màn mount ngay và tự đọc, nạp trước chỉ đẻ request thừa). Không đợi `profile`: đo
  // 2026-10-03, có lượt `profiles` về SAU cả đợt chung, chờ nó là mất luôn phần lợi. Chưa có profile thì
  // role là "chưa biết" và brand lấy từ `workspace` thô (ops; role brand bị ép brand theo profile sau).
  // Đổi tab thì bỏ mọi bản nạp trước chưa ai lấy — trong useLayoutEffect: React chạy effect của con TRƯỚC
  // cha, nên xoá trong useEffect sẽ xoá luôn bản mà màn mới vừa nạp trước cho khối con của nó (đo
  // 2026-10-04: Nhập Ads đọc brand_affiliate_plans 2 lần khi đổi tab). Layout effect chạy trước mọi effect thường.
  useLayoutEffect(() => {
    dropPrefetched();
  }, [activeTab]);
  const prefetchBrandId = profile ? currentBrandId : workspace.type === "brand" ? workspace.brandId : undefined;
  useEffect(() => {
    if (!session || tabDataReady) return;
    TAB_DATA_PREFETCH[activeTab]?.({ brandId: prefetchBrandId, role: profile ? currentRole : undefined }).catch(() => {});
    // `session` chỉ cần có/không — object mới mỗi lần làm mới token không đổi gì ở đây.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, !!session, !!profile, tabDataReady, prefetchBrandId, currentRole]);

  // Link /brand/<slug>/… mở lúc brand chưa nạp: đối chiếu slug một lần khi đã nạp xong. Điều chỉnh
  // state ngay trong render (không qua effect) để lần vẽ đầu sau khi nạp đã đúng brand, không nháy Agency.
  if (pendingBrandSlug && brandsLoaded) {
    const b = findBrandBySlug(brands, pendingBrandSlug);
    setPendingBrandSlug(null);
    if (b && !hiddenBrandIds.has(b.id)) setWorkspace({ type: "brand", brandId: b.id });
    else {
      // Brand đã kết thúc hợp tác, hoặc slug không khớp brand nào. Trước 14/11 chỗ này chỉ đẩy về trang mặc
      // định, nhưng tab của link (vd `brand_dashboard`) vẫn còn trong state nên màn hiện ra là "không có
      // quyền" — sai lý do. Nay vẽ thẳng màn nói đúng chuyện gì xảy ra.
      setWorkspace({ type: "agency" });
      setBrandLinkIssue({ slug: pendingBrandSlug, name: b?.name });
    }
  }

  // State → URL. Lần đầu dùng replaceState (không đẻ thêm một bước Back vô nghĩa), sau đó mỗi lần đổi
  // tab/brand là một bước trong lịch sử trình duyệt. Chưa dựng được link (brand chưa nạp, tab không có
  // slug) thì giữ nguyên URL.
  const routeSyncedRef = useRef(false);
  useEffect(() => {
    if (pendingBrandSlug) return;
    const path = routeToPath(effectiveWorkspace, activeTab, brands);
    if (!path) return;
    const search = withPlatformParam(
      window.location.search,
      !tabScope ? null : effectiveWorkspace.type === "brand" ? (multiPlatform ? brandScope : null) : agencyPlatforms.length > 1 ? agencyScope : null
    );
    if (path !== window.location.pathname || search !== window.location.search) {
      const url = path + search + window.location.hash;
      if (routeSyncedRef.current && path !== window.location.pathname) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    }
    routeSyncedRef.current = true;
  }, [effectiveWorkspace, activeTab, brands, pendingBrandSlug, multiPlatform, brandScope, agencyScope, tabScope, agencyPlatforms.length]);

  // URL → state khi bấm Back/Forward.
  useEffect(() => {
    const onPop = () => {
      const r = parsePath(window.location.pathname);
      if (!r) return;
      setBrandLinkIssue(null);
      if (r.type === "agency") {
        const san = parsePlatformParam(window.location.search);
        if (san) pickAgencyScope(san);
        setWorkspace({ type: "agency" });
        setActiveTab(r.tab);
        return;
      }
      const b = findBrandBySlug(brands, r.brandSlug);
      if (!b || hiddenBrandIds.has(b.id)) {
        // Back/Forward về link của brand đã kết thúc / không còn: nói thẳng, không đứng im ở trang cũ trong
        // khi URL đã đổi.
        setWorkspace({ type: "agency" });
        setBrandLinkIssue({ slug: r.brandSlug, name: b?.name });
        return;
      }
      setWorkspace({ type: "brand", brandId: b.id });
      setActiveTab(r.tab ?? "brand_calendar");
      const san = parsePlatformParam(window.location.search);
      if (san) pickBrandScope(b.id, san);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [brands, hiddenBrandIds]);

  // Helper to check permission for a specific key under current role/user
  const checkPermission = (permKey: PermissionKey): boolean => {
    if (activeUser && activeUser.customPermissionOverrides?.[permKey] !== undefined) {
      return !!activeUser.customPermissionOverrides[permKey];
    }
    return !!rolePermissions[currentRole]?.[permKey];
  };

  // Handlers for Users & Permissions
  const pushAuditLog = async (entry: {
    action: string;
    details: string;
    category: AuditLogEntry["category"];
  }) => {
    try {
      const created = await createAuditLog({
        performedByUserId: profile?.id,
        performedByName: `${activeUser.name} (${currentRole.toUpperCase()})`,
        action: entry.action,
        details: entry.details,
        category: entry.category
      });
      setAuditLogs((prev) => [created, ...prev]);
    } catch (e) {
      console.error("Không thể ghi audit log:", e);
    }
  };

  const handleUpdateRolePermissions = async (newMap: RolePermissionsMap) => {
    try {
      const saved = await updateRolePermissions(newMap);
      setRolePermissions(saved);
      await pushAuditLog({
        action: `Cập nhật Ma Trận Phân Quyền Role`,
        details: `Thay đổi cấu hình quyền truy cập tính năng cho các vai trò trong hệ thống.`,
        category: "Permission Change"
      });
    } catch (e) {
      showToast(`Không thể lưu Ma Trận Phân Quyền: ${errorMessage(e)}`);
    }
  };

  const handleAddUser = async (newUser: InviteUserPayload) => {
    try {
      await inviteUser(newUser);
      const refreshed = await fetchUsers();
      setUsers(refreshed);
      await pushAuditLog({
        action: `Tạo tài khoản người dùng mới`,
        details: `Đã gửi lời mời tạo tài khoản ${newUser.name} (${newUser.email}) với role ${newUser.role.toUpperCase()}`,
        category: "User Status"
      });
    } catch (e) {
      showToast(`Không thể tạo tài khoản: ${errorMessage(e)}`);
      throw e;
    }
  };

  const handleUpdateUser = async (updatedUser: SystemUser) => {
    try {
      const saved = await updateUserProfile(updatedUser);
      setUsers((prev) => prev.map((u) => (u.id === saved.id ? saved : u)));
      await pushAuditLog({
        action: `Cập nhật thông tin/quyền người dùng`,
        details: `Chỉnh sửa tài khoản ${updatedUser.name} (${updatedUser.email})`,
        category: "User Status"
      });
    } catch (e) {
      showToast(`Không thể cập nhật tài khoản: ${errorMessage(e)}`);
      throw e;
    }
  };

  const handleDeleteUser = async (userId: string) => {
    const target = users.find((u) => u.id === userId);
    try {
      await deleteUserAccount(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (target) {
        await pushAuditLog({
          action: `Xóa tài khoản người dùng`,
          details: `Đã xóa tài khoản ${target.name} (${target.email}) khỏi hệ thống`,
          category: "User Status"
        });
      }
    } catch (e) {
      showToast(`Không thể xóa tài khoản: ${errorMessage(e)}`);
    }
  };

  // Handlers for Talents — persisted to Supabase
  // Tạo talent mới giờ luôn kèm tạo account đăng nhập thật (mật khẩu NGẪU NHIÊN do server sinh,
  // bắt đổi ngay lần đăng nhập đầu — audit 2026-09-24, xem TalentMatcher.tsx "Thêm Talent Mới")
  // — đi qua endpoint invite thay vì insert `talents` trực tiếp, nên phải refetch cả talents lẫn
  // users sau khi xong. Không catch+alert ở đây — để lỗi propagate lên cho TalentMatcher hiện
  // inline trong modal (tránh double dialog). Trả lại mật khẩu vừa sinh để TalentMatcher hiện
  // 1 lần cho ops (server không lưu lại ở đâu khác).
  const handleCreateTalentAccount = async (payload: NewTalentAccountPayload): Promise<string | undefined> => {
    const { generatedPassword } = await inviteUser({
      name: payload.name,
      email: payload.email,
      role: "talent",
      customRoleTitle: "Talent Host",
      generatePassword: true,
      newTalentProfile: {
        name: payload.name,
        phone: payload.phone,
        role: payload.role,
        gender: payload.gender,
        niches: payload.niches,
        avatar: payload.avatar,
        avgGmvPerSession: payload.avgGmvPerSession,
        totalGmv: payload.totalGmv,
        ctrAvg: payload.ctrAvg,
        cvrAvg: payload.cvrAvg,
        overallScore: payload.overallScore,
        ratePerSession: payload.ratePerSession,
        ratePerHour: payload.ratePerHour,
        assistantRatePerHour: payload.assistantRatePerHour,
        commissionRate: payload.commissionRate,
        availabilityStatus: payload.availabilityStatus
      }
    });
    const [refreshedTalents, refreshedUsers] = await Promise.all([fetchTalents(), fetchUsers()]);
    setTalents(refreshedTalents);
    setUsers(refreshedUsers);
    return generatedPassword;
  };
  // Cấp tài khoản cho hồ sơ talent CÓ SẴN (Phân Quyền & Role → "Host/trợ chưa có tài khoản"): giữ nguyên hồ sơ + ca cũ, mật khẩu
  // tạm do server sinh, trả về một lần. Một người hay cả loạt ("Cấp cho tất cả") đi cùng đường: gọi lần lượt (lỗi một người không
  // dừng cả loạt), nạp lại talents/users + ghi nhật ký MỘT lần ở cuối.
  const handleGrantTalentAccounts = async (
    items: { talentId: string; email: string }[],
    onProgress?: (done: number) => void
  ): Promise<GrantResult[]> => {
    const results: GrantResult[] = [];
    for (const it of items) {
      const t = talents.find((x) => x.id === it.talentId);
      const email = it.email.trim();
      try {
        if (!t) throw new Error("Không thấy hồ sơ talent.");
        const { generatedPassword } = await inviteUser({
          name: t.name,
          email,
          role: "talent",
          customRoleTitle: t.role === "Assistant" ? "Trợ live" : "Host",
          assignedTalentId: it.talentId,
          generatePassword: true
        });
        results.push({ talentId: it.talentId, name: t.name, email, password: generatedPassword });
      } catch (e) {
        results.push({ talentId: it.talentId, name: t?.name ?? it.talentId, email, error: errorMessage(e) });
      }
      onProgress?.(results.length);
    }
    const ok = results.filter((r) => !r.error);
    if (ok.length > 0) {
      const [refreshedTalents, refreshedUsers] = await Promise.all([fetchTalents(), fetchUsers()]);
      setTalents(refreshedTalents);
      setUsers(refreshedUsers);
      await pushAuditLog({
        action: `Cấp tài khoản cho hồ sơ talent`,
        details: `Cấp ${ok.length} tài khoản: ${ok.map((r) => `${r.name} (${r.email})`).join(", ")}`,
        category: "User Status"
      });
    }
    return results;
  };
  // Thêm email cho tài khoản đăng nhập bằng tên / đặt lại mật khẩu (Phân Quyền & Role). Lỗi: toast + ném tiếp để màn giữ hộp mở.
  const handleSetUserEmail = async (userId: string, email: string) => {
    const target = users.find((u) => u.id === userId);
    await setUserEmail(userId, email);
    setUsers(await fetchUsers());
    await pushAuditLog({
      action: `Thêm email đăng nhập`,
      details: `Tài khoản ${target?.name ?? userId}: ${target?.email ?? ""} → ${email}`,
      category: "User Status"
    });
  };
  const handleResetUserPassword = async (userId: string): Promise<string> => {
    const target = users.find((u) => u.id === userId);
    try {
      const password = await resetUserPassword(userId);
      await pushAuditLog({
        action: `Đặt lại mật khẩu`,
        details: `Đặt lại mật khẩu tạm cho ${target?.name ?? userId} (${target?.email ?? ""})`,
        category: "Security Alert"
      });
      return password;
    } catch (e) {
      showToast(`Không đặt lại được mật khẩu: ${errorMessage(e)}`);
      throw e;
    }
  };
  const handleUpdateTalent = async (id: string, patch: Partial<Talent>) => {
    try {
      const saved = await updateTalent(id, patch);
      setTalents(prev => prev.map(t => t.id === saved.id ? saved : t));
      // Đổi rate sẽ khiến DB trigger (migration 0018/0055) mở version mới trong
      // talent_rate_history. State history chỉ nạp 1 lần lúc mở app, nên không nạp lại thì P&L
      // (lib/pnl.ts tra rate theo NGÀY session qua history) vẫn tính bằng rate cũ cho tới khi
      // user F5 — đúng lỗi đã gặp khi verify Giai đoạn 3.
      if (patch.ratePerSession !== undefined || patch.ratePerHour !== undefined || patch.assistantRatePerHour !== undefined || patch.commissionRate !== undefined) {
        setTalentRateHistory(await fetchTalentRateHistory());
      }
    } catch (e) {
      showToast(`Không thể cập nhật Talent: ${errorMessage(e)}`);
    }
  };
  // Talent tự sửa hồ sơ của mình — cố ý KHÔNG bọc try/catch như handleUpdateTalent: lỗi phải
  // nổi lên tới form để hiện đúng thông báo đỏ tại chỗ, thay vì nuốt rồi báo thành công (bug C3).
  const handleSaveMyTalentProfile = async (patch: { phone: string; avatar: string; dateOfBirth?: string }) => {
    const saved = await updateMyTalentProfile(patch);
    setTalents(prev => prev.map(t => t.id === saved.id ? saved : t));
  };
  const handleDeleteTalent = async (id: string) => {
    try {
      await deleteTalent(id);
      setTalents(prev => prev.filter(t => t.id !== id));
    } catch (e) {
      showToast(`Không thể xóa Talent: ${errorMessage(e)}`);
    }
  };

  // Handlers for Studios — persisted to Supabase
  const handleAddStudio = async (newStudio: Studio) => {
    try {
      const created = await createStudio(newStudio);
      setStudios(prev => [created, ...prev]);
    } catch (e) {
      showToast(`Không thể tạo Studio: ${errorMessage(e)}`);
    }
  };
  const handleUpdateStudio = async (updatedStudio: Studio) => {
    try {
      const saved = await updateStudio(updatedStudio);
      setStudios(prev => prev.map(s => s.id === saved.id ? saved : s));
    } catch (e) {
      showToast(`Không thể cập nhật Studio: ${errorMessage(e)}`);
    }
  };
  const handleDeleteStudio = async (id: string) => {
    try {
      await deleteStudio(id);
      setStudios(prev => prev.filter(s => s.id !== id));
    } catch (e) {
      showToast(`Không thể xóa Studio: ${errorMessage(e)}`);
    }
  };

  // Handlers for Equipments — persisted to Supabase
  const handleAddEquipment = async (newEquipment: Equipment) => {
    try {
      const created = await createEquipment(newEquipment);
      setEquipments(prev => [created, ...prev]);
    } catch (e) {
      // Race hiếm: 2 người cùng thêm thiết bị trùng mã QR giữa lúc StudioEquipment đã kiểm tra
      // trùng ở state cục bộ và lúc insert thật chạy tới DB — DB vẫn là nguồn chặn trùng cuối
      // cùng (qr_code unique, 0001_init.sql). Dịch lỗi Postgres thô thành thông báo dễ hiểu (M7).
      if (typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505") {
        showToast(`Mã QR "${newEquipment.qrCode}" vừa bị thiết bị khác dùng mất — vui lòng đổi mã khác rồi thử lại.`);
      } else {
        showToast(`Không thể tạo thiết bị: ${errorMessage(e)}`);
      }
    }
  };
  const handleUpdateEquipment = async (updatedEquipment: Equipment) => {
    try {
      const saved = await updateEquipment(updatedEquipment);
      setEquipments(prev => prev.map(e => e.id === saved.id ? saved : e));
    } catch (e) {
      showToast(`Không thể cập nhật thiết bị: ${errorMessage(e)}`);
    }
  };
  const handleDeleteEquipment = async (id: string) => {
    try {
      await deleteEquipment(id);
      setEquipments(prev => prev.filter(e => e.id !== id));
    } catch (e) {
      showToast(`Không thể xóa thiết bị: ${errorMessage(e)}`);
    }
  };

  // Handlers for Brands — persisted to Supabase
  const handleAddBrand = async (newBrand: Brand) => {
    try {
      const created = await createBrand(newBrand);
      setBrands(prev => [created, ...prev]);
    } catch (e) {
      showToast(`Không thể tạo Brand: ${errorMessage(e)}`);
    }
  };
  const handleUpdateBrand = async (updatedBrand: Brand) => {
    try {
      const saved = await updateBrand(updatedBrand);
      setBrands(prev => prev.map(b => b.id === saved.id ? saved : b));
    } catch (e) {
      showToast(`Không thể cập nhật Brand: ${errorMessage(e)}`);
    }
  };
  const handleDeleteBrand = async (id: string) => {
    try {
      await deleteBrand(id);
      setBrands(prev => prev.filter(b => b.id !== id));
    } catch (e) {
      showToast(`Không thể xóa Brand: ${errorMessage(e)}`);
    }
  };

  // Handlers for Live Sessions — persisted to Supabase. Return a success boolean so callers that
  // manage their own UI state (e.g. the calendars' session modal) know whether to close/reset — only
  // dismiss on caught errors below, not on an unconditional "we sent the request" assumption.
  // `base` = bản ca lúc bắt đầu sửa (SessionWindow giữ lúc bấm "Sửa ca"); vắng thì lấy bản đang có trong state — kéo thẻ
  // đổi phòng/ngày dựng bản sửa từ đúng bản đó. Chỉ trường khác base được ghi (0178).
  const handleUpdateSession = async (updatedSession: LiveSession, base?: LiveSession): Promise<boolean> => {
    if (isSessionMonthClosed(monthlyReports, updatedSession) || (base && isSessionMonthClosed(monthlyReports, base))) {
      showToast(`Không thể cập nhật Live Session: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    try {
      const saved = await updateSession(updatedSession, base ?? sessions.find((x) => x.id === updatedSession.id));
      setSessions(prev => prev.map(s => s.id === saved.id ? saved : s));
      return true;
    } catch (e) {
      showToast(`Không thể cập nhật Live Session: ${errorMessage(e)}`);
      return false;
    }
  };
  // Kéo ca sang phòng của sàn kia (0199): DB đổi sàn + tách/gắn kế hoạch ⇒ nạp lại ca chờ và target kế hoạch.
  const handleSwitchSessionPlatform = async (session: LiveSession, platform: LiveSession["platform"], studioId: string): Promise<boolean> => {
    if (isSessionMonthClosed(monthlyReports, session)) {
      showToast(`Không thể đổi sàn của ca: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    try {
      const saved = await switchSessionPlatform(session.id, platform, studioId);
      setSessions((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
      await reloadShiftSlots();
      await pushAuditLog({
        action: "Đổi sàn của ca",
        details: `Ca ${session.date} ${session.startTime}-${session.endTime} (${session.brandName}): ${session.platform} → ${platform}, phòng ${session.studioName || "—"} → ${saved.studioName || "—"}.`,
        category: "Security Alert"
      });
      return true;
    } catch (e) {
      showToast(`Không thể đổi sàn của ca: ${errorMessage(e)}`);
      return false;
    }
  };
  // Đổi người giữa ca (0138): ghi đoạn giờ từng người, RPC tự đồng bộ người chính của ca → state lấy lại bản ca đầy đủ.
  const handleSetStaffSegments = async (session: LiveSession, segments: Parameters<typeof setSessionStaffSegments>[1], reason: string): Promise<boolean> => {
    if (isSessionMonthClosed(monthlyReports, session)) {
      showToast(`Không thể lưu người theo đoạn giờ: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    try {
      const saved = await setSessionStaffSegments(session.id, segments);
      setSessions((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
      // Đổi HOST giữa ca: 14/11 user chốt HOÀN VỀ CÁCH CŨ — ca giữ MỘT dòng, chỉ lưu đoạn giờ của từng người.
      // Không còn tự gọi split_session_at_host_change (0216) nữa; RPC vẫn còn trên DB nhưng app không dùng. Không đề xuất lại.
      await pushAuditLog({
        action: "Đổi người giữa ca",
        details: `Ca ${session.date} ${session.startTime}-${session.endTime} (${session.brandName}): ${segments.length === 0 ? "bỏ chia đoạn, host/trợ làm cả ca" : `${segments.length} đoạn giờ`}. Lý do: ${reason.trim() || "Không ghi lý do"}.`,
        category: "Security Alert"
      });
      return true;
    } catch (e) {
      showToast(`Không thể lưu người theo đoạn giờ: ${errorMessage(e)}`);
      return false;
    }
  };
  // Đổi người / dời giờ ca chưa diễn ra — MỘT luật cho mọi cửa (Đợt 1 gom việc trên ca, 21/11): cùng RPC với Điều Phối Lịch Live,
  // lý do bắt buộc, ghi sổ roster_changes. Mỗi bước thành công thì ghi state ngay — bước sau lỗi vẫn giữ đúng phần đã lưu.
  const handleRescheduleSession = async (base: LiveSession, next: ScheduleEdit, reason: string): Promise<boolean> => {
    if (isSessionMonthClosed(monthlyReports, base)) {
      showToast(`Không thể đổi lịch ca: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    const why = reason.trim();
    if (!why) {
      showToast("Ghi lý do đổi lịch ca trước khi lưu.");
      return false;
    }
    const plan = planScheduledChange(base, next, getTodayDate());
    let cur = base;
    const keep = (saved: LiveSession) => {
      cur = saved;
      setSessions((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
    };
    try {
      if (plan.timeChanged) keep(await rosterMoveSession(base.id, next.date, next.startTime, next.endTime, why));
      if (plan.peopleChanged) keep(await rosterReassign(base.id, next.hostId, next.coHostId || null, why));
      if (plan.studioChanged) {
        const st = studios.find((x) => x.id === next.studioId);
        keep(await updateSession({ ...cur, studioId: next.studioId, studioName: st?.name ?? cur.studioName }, cur));
      }
      return true;
    } catch (e) {
      showToast(`Không đổi được lịch ca: ${errorMessage(e)}`);
      return false;
    }
  };
  // Giao ca (0144) trả về mọi ca đã đổi số — ca nối phía sau tính lại khi ca giữa được giao/sửa.
  const handleSessionsUpdated = (updated: LiveSession[]) => {
    const byId = new Map(updated.map((u) => [u.id, u]));
    setSessions((prev) => prev.map((s) => byId.get(s.id) ?? s));
  };
  // Đối soát ghi đè nhiều ca cùng lúc trong 1 RPC nên không có danh sách session trả về — nạp lại
  // toàn bộ thay vì cố suy ra ca nào đã đổi.
  const handleReconciliationApplied = async () => {
    setSessions(await fetchSessions());
  };
  const handleDeleteSession = async (id: string) => {
    const target = sessions.find((x) => x.id === id);
    if (target && isSessionMonthClosed(monthlyReports, target)) {
      showToast(`Không thể xóa Live Session: ${CLOSED_MONTH_NOTICE}`);
      return;
    }
    try {
      await deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      // 0097: trigger DB đã trả slot đã chốt về 'open' — đồng bộ lại state slot.
      setShiftSlots((prev) => prev.map((sl) => (sl.sessionId === id ? { ...sl, status: "open", sessionId: undefined } : sl)));
    } catch (e) {
      showToast(`Không thể xóa Live Session: ${errorMessage(e)}`);
    }
  };
  // Huỷ ca (0097): RPC đổi ca + slot trong 1 transaction; trigger 0083 tự báo host/trợ nếu ca chưa diễn ra.
  const handleCancelSession = async (id: string, reason: string, reopenSlot = false): Promise<boolean> => {
    const target = sessions.find((x) => x.id === id);
    if (target && isSessionMonthClosed(monthlyReports, target)) {
      showToast(`Không huỷ được ca: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    try {
      const updated = await cancelSession(id, reason, reopenSlot);
      setSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
      // 0113: "mở lại" nhả luôn session_id ở DB — state phải theo, nếu không card vẫn hiện nhưng
      // bấm Chốt sẽ gắn nhầm ca vừa huỷ.
      setShiftSlots((prev) =>
        prev.map((sl) =>
          sl.sessionId === id && sl.status === "finalized"
            ? reopenSlot
              ? { ...sl, status: "open", sessionId: undefined }
              : { ...sl, status: "cancelled" }
            : sl
        )
      );
      return true;
    } catch (e) {
      showToast(`Không huỷ được ca: ${errorMessage(e)}`);
      return false;
    }
  };

  // Loại ca khỏi báo cáo / đưa trở lại (0114). Không sinh audit riêng: DB đã ghi excluded_by +
  // excluded_at + lý do trên chính dòng ca, đó là nơi người đọc report sẽ tìm.
  const handleSetSessionExcluded = async (id: string, excluded: boolean, reason: string): Promise<boolean> => {
    const target = sessions.find((x) => x.id === id);
    if (target && isSessionMonthClosed(monthlyReports, target)) {
      showToast(`${excluded ? "Không loại được ca" : "Không đưa lại được ca"}: ${CLOSED_MONTH_NOTICE}`);
      return false;
    }
    try {
      const updated = await setSessionExcluded(id, excluded, reason);
      setSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
      return true;
    } catch (e: unknown) {
      showToast(`${excluded ? "Không loại được ca" : "Không đưa lại được ca"}: ${errorMessage(e)}`);
      return false;
    }
  };

  // Đ7 (0116): talent báo không đi được ca đã chốt → thông báo cho ops. KHÔNG đổi lịch gì cả, nên
  // không có state nào phải cập nhật ở đây.
  const handleRequestDropout = async (sessionId: string, reason: string): Promise<boolean> => {
    try {
      await requestShiftDropout(sessionId, reason);
      return true;
    } catch (e: unknown) {
      showToast(`Không gửi được: ${errorMessage(e)}`);
      return false;
    }
  };

  // Nhường/đổi ca giữa talent (0212). Bốn thao tác đều: gọi RPC (DB kiểm luật), báo lỗi bằng toast, nạp lại danh sách yêu cầu;
  // duyệt thì nạp lại cả lịch vì ca vừa đổi người.
  const runSwap = async (fn: () => Promise<void>, okMsg: string, failMsg: string, reloadSessions = false): Promise<boolean> => {
    try {
      await fn();
      if (okMsg) showToast(okMsg);
      await swaps.reload();
      if (reloadSessions) setSessions(await fetchSessions());
      return true;
    } catch (e: unknown) {
      showToast(`${failMsg}: ${errorMessage(e)}`);
      await swaps.reload();
      return false;
    }
  };
  const swapActions = {
    requests: swaps.items,
    talents,
    create: (input: CreateSwapInput) =>
      runSwap(async () => void (await createShiftSwap(input)), "Đã gửi — chờ người kia đồng ý, rồi trainer/OPs duyệt. Lịch chưa đổi.", "Không gửi được"),
    respond: (id: string, accept: boolean) =>
      runSwap(() => respondShiftSwap(id, accept), accept ? "Đã đồng ý — chờ trainer/OPs duyệt." : "Đã từ chối.", "Không trả lời được"),
    cancel: (id: string) => runSwap(() => cancelShiftSwap(id), "Đã thu hồi yêu cầu.", "Không thu hồi được"),
    decide: (id: string, approve: boolean, note: string) =>
      runSwap(() => decideShiftSwap(id, approve, note), approve ? "Đã duyệt — lịch đã đổi." : "Đã từ chối.", "Không duyệt được", approve)
  };
  // Yêu cầu của mình vừa được duyệt (người kia/ops bấm ở máy khác) ⇒ lịch đã đổi, nạp lại ca. Lần nạp đầu không tính.
  const approvedSwapKey = swaps.items.filter((r) => r.status === "approved").map((r) => r.id).sort().join(",");
  const approvedSwapSeen = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!swaps.loaded) return;
    if (approvedSwapSeen.current === null) {
      approvedSwapSeen.current = approvedSwapKey;
      return;
    }
    if (approvedSwapSeen.current === approvedSwapKey) return;
    approvedSwapSeen.current = approvedSwapKey;
    void fetchSessions().then(setSessions).catch(() => undefined);
  }, [swaps.loaded, approvedSwapKey, setSessions]);

  // Handlers for "Đăng Ký & Chốt Lịch Host" (Giai đoạn 14a)
  const handleCreateShiftSlot = async (slot: ShiftSlot): Promise<boolean> => {
    try {
      const created = await createShiftSlot(slot);
      setShiftSlots((prev) => [...prev, created]);
      return true;
    } catch (e) {
      showToast(`Không thể mở ca mới: ${errorMessage(e)}`);
      return false;
    }
  };

  const handleDeleteShiftSlot = async (id: string) => {
    try {
      await deleteShiftSlot(id);
      setShiftSlots((prev) => prev.filter((s) => s.id !== id));
      setShiftRegistrations((prev) => prev.filter((r) => r.slotId !== id));
    } catch (e) {
      showToast(`Không thể xoá ca: ${errorMessage(e)}`);
    }
  };

  // Kế Hoạch Tháng chốt xong (RPC lock_month_plan sinh shift_slots phía server) → nạp lại danh sách
  // ca để Đăng Ký & Chốt Lịch / lịch thấy ngay, không cần F5.
  const reloadShiftSlots = async () => {
    try {
      const [slots, planTargets, boostTargets] = await Promise.all([refreshShiftSlots(), fetchLockedPlanTargets(), fetchBoostTargets().catch(() => new Map<string, number>())]);
      setShiftSlots(slots);
      setPlanTargetsBySlotId(planTargets.bySlotId);
      setPlanMonthTotals(planTargets.monthTotals);
      setPlanSlotTargets(planTargets.slotTargets);
      setBoostTargetsBySlotId(boostTargets);
    } catch (e) {
      showToast(`Không nạp lại được danh sách ca: ${errorMessage(e)}`);
    }
  };

  const handleRegisterSlot = async (slotId: string, talentId: string): Promise<boolean> => {
    try {
      const created = await registerForSlot(slotId, talentId);
      setShiftRegistrations((prev) => [...prev, created]);
      return true;
    } catch (e) {
      showToast(`Không thể đăng ký ca: ${errorMessage(e)}`);
      return false;
    }
  };

  const handleUnregisterSlot = async (slotId: string, talentId: string): Promise<boolean> => {
    try {
      await unregisterFromSlot(slotId, talentId);
      setShiftRegistrations((prev) => prev.filter((r) => !(r.slotId === slotId && r.talentId === talentId)));
      return true;
    } catch (e) {
      showToast(`Không thể huỷ đăng ký: ${errorMessage(e)}`);
      return false;
    }
  };

  // Kênh (0149): tạo / sửa ở CRM. Trả lỗi về form (không toast) để hiện tại chỗ.
  const handleCreateChannel = async (brandId: string, platform: SchedulePlatform): Promise<BrandChannel> => {
    const created = await createBrandChannel(brandId, platform);
    setBrandChannels((prev) => [...(prev ?? []).filter((c) => !(c.brandId === brandId && c.platform === platform)), created]);
    void pushAuditLog({ action: "Thêm kênh", details: `${brands.find((b) => b.id === brandId)?.name ?? brandId} · ${platform}`, category: "Role Update" });
    return created;
  };
  const handleUpdateChannel = async (id: string, patch: Parameters<typeof updateBrandChannel>[1]): Promise<BrandChannel> => {
    const saved = await updateBrandChannel(id, patch);
    setBrandChannels((prev) => (prev ?? []).map((c) => (c.id === id ? saved : c)));
    return saved;
  };

  const handleSetBrandStudio = async (brandId: string, platform: SchedulePlatform, studioId: string): Promise<boolean> => {
    try {
      await setBrandStudio(brandId, platform, studioId);
      setBrandStudios((prev) => {
        const next = prev.filter((b) => !(b.brandId === brandId && b.platform === platform));
        return studioId ? [...next, { brandId, platform, studioId }] : next;
      });
      return true;
    } catch (e) {
      showToast(`Không lưu được phòng mặc định: ${errorMessage(e)}`);
      return false;
    }
  };

  const handleSaveBrandPlatformRate = async (
    brandId: string,
    platform: "TikTok" | "Shopee",
    ratePerHour: number
  ): Promise<boolean> => {
    try {
      const saved = await upsertBrandPlatformRate(brandId, platform, ratePerHour);
      setBrandPlatformRates((prev) => {
        const next = prev.filter((r) => !(r.brandId === brandId && r.platform === platform));
        return [...next, saved];
      });
      // Cùng lỗi đã sửa ở handleUpdateTalent (H2): đổi rate mở version mới trong
      // brand_platform_rate_history (trigger 0018-style), nhưng state history chỉ nạp 1 lần lúc
      // mở app. Không nạp lại thì pnl.ts:106 (findBrandRateAsOf) vẫn trả rate cũ cho session mới
      // tới khi F5 (audit H1).
      setBrandPlatformRateHistory(await fetchBrandPlatformRateHistory());
      return true;
    } catch (e) {
      showToast(`Không thể lưu rate: ${errorMessage(e)}`);
      return false;
    }
  };

  const handleSaveBrandPlatformReturnRate = async (
    brandId: string,
    platform: "TikTok" | "Shopee",
    returnRate: number
  ): Promise<boolean> => {
    try {
      const saved = await upsertBrandPlatformReturnRate(brandId, platform, returnRate);
      setBrandPlatformRates((prev) => {
        const next = prev.filter((r) => !(r.brandId === brandId && r.platform === platform));
        return [...next, saved];
      });
      // Cùng lý do với handleSaveBrandPlatformRate ở trên (audit H1).
      setBrandPlatformRateHistory(await fetchBrandPlatformRateHistory());
      return true;
    } catch (e) {
      showToast(`Không thể lưu tỷ lệ hoàn hủy: ${errorMessage(e)}`);
      return false;
    }
  };

  const handleSaveBrandPlatformCommissionRate = async (
    brandId: string,
    platform: "TikTok" | "Shopee",
    commissionRate: number
  ): Promise<boolean> => {
    try {
      const saved = await upsertBrandPlatformCommissionRate(brandId, platform, commissionRate);
      setBrandPlatformRates((prev) => [...prev.filter((r) => !(r.brandId === brandId && r.platform === platform)), saved]);
      setBrandPlatformRateHistory(await fetchBrandPlatformRateHistory());
      return true;
    } catch (e) {
      showToast(`Không thể lưu % hoa hồng: ${errorMessage(e)}`);
      return false;
    }
  };

  // Phạm vi dịch vụ (0190): không đụng giá ⇒ không đọc lại lịch sử giá.
  const handleSaveBrandServiceScope = async (brandId: string, platform: "TikTok" | "Shopee", patch: ServiceScopePatch): Promise<boolean> => {
    try {
      const saved = await upsertBrandServiceScope(brandId, platform, patch);
      setBrandPlatformRates((prev) => [...prev.filter((r) => !(r.brandId === brandId && r.platform === platform)), saved]);
      return true;
    } catch (e) {
      showToast(`Không thể lưu phạm vi dịch vụ: ${errorMessage(e)}`);
      return false;
    }
  };

  // Chốt lịch: RPC finalize_shift_slot (0133) tạo live_session + đánh dấu slot "finalized" trong một
  // transaction và từ chối nếu slot không còn mở (người khác vừa chốt/huỷ) — trước đó là 2 bước ghi từ
  // client kèm xoá bù khi bước 2 lỗi, và 2 người bấm cùng lúc sinh 2 ca. Target ghi 0: target đổ từ Kế
  // Hoạch Tháng đã chốt xuống từng ca lúc đọc (applyAllocatedTargets), không gán theo phong độ host.
  const handleFinalizeShiftSlot = async (slot: ShiftSlot, hostId: string, coHostId: string | null): Promise<LiveSession | null> => {
    try {
      const created = await finalizeShiftSlot(slot.id, hostId, coHostId);
      setSessions((prev) => [created, ...prev]);
      setShiftSlots((prev) => prev.map((s) => (s.id === slot.id ? { ...s, status: "finalized", sessionId: created.id } : s)));
      return created;
    } catch (e) {
      showToast(`Không thể chốt lịch: ${errorMessage(e)}`);
      // Thường do máy khác vừa chốt/huỷ ca này (RPC từ chối slot không còn mở) — nạp lại để màn khớp DB thay vì bảo người dùng tự tải lại trang.
      Promise.all([refreshShiftSlots(), fetchSessions()])
        .then(([sl, ss]) => { setShiftSlots(sl); setSessions(ss); })
        .catch(() => {});
      return null;
    }
  };

  const AGENCY_NAV_GROUPS = agencyNavGroups(currentRole);
  const BRAND_NAV_GROUPS = brandNavGroups(currentRole);

  // Sidebar KHÔNG đổi theo sàn. Brand workspace chỉ ẩn tab mà MỌI kênh của brand đều không có nguồn (hồ sơ sàn
  // `hiddenBrandTabs`: brand chỉ chạy Shopee thì không có Affiliate/SKU từ file TikTok Shop).
  const hiddenBrandTabs = new Set(
    effectiveWorkspace.type === "brand" ? profileOf(currentBrandPlatforms[0]).hiddenBrandTabs.filter((t) => currentBrandPlatforms.every((p) => profileOf(p).hiddenBrandTabs.includes(t))) : []
  );
  // Yêu cầu đổi/nhường ca đã được người kia đồng ý, chờ trainer/OPs duyệt (0212): số đỏ ở mục nơi duyệt — thấy từ mọi màn, bấm vào là tới thẻ duyệt.
  const swapWaiting = isOpsRole || currentRole === "trainer" ? swaps.items.filter((r) => r.status === "pending_ops").length : 0;
  // Workspace "<brand> Website" (sàn chỉ lịch, 20/11): chỉ có Lịch Vận Hành — không số liệu/report/hợp đồng.
  const WEBSITE_NAV_GROUPS = BRAND_NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.id === "brand_calendar") })).filter((g) => g.items.length > 0);
  const baseNavGroups =
    isWebsiteWs ? WEBSITE_NAV_GROUPS : effectiveWorkspace.type === "brand" ? BRAND_NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !hiddenBrandTabs.has(i.id)) })) : AGENCY_NAV_GROUPS;
  const navGroups = swapWaiting > 0 ? baseNavGroups.map((g) => ({ ...g, items: g.items.map((i) => (i.id === "roster" ? { ...i, count: swapWaiting } : i)) })) : baseNavGroups;
  // Brand có kênh trên một sàn — danh sách brand của màn số liệu agency theo sàn đó.
  const brandsOn = (p: ReportPlatform) => visibleBrands.filter((b) => (brandPlatformsMap[b.id] ?? []).includes(p));
  // Màn "mọi kênh" của agency khi đang "Tất cả": mỗi sàn một khối (đầu khối có nhãn sàn), số hiệu suất không cộng giữa hai sàn.
  // Bố cục 18/10: tiêu đề trang vẽ MỘT lần ở đây; trong từng khối, PageHeader của component thành đầu khối "Các kênh X" với
  // nút/bộ lọc của khối (PlatformBlockContext) — trước đó mỗi sàn lặp nguyên thẻ tiêu đề + mô tả + bộ chọn tháng. `lead` = khối
  // chung đứng giữa tiêu đề và các khối sàn (Dashboard: số toàn agency).
  const perPlatformBlocks = (render: (p: ReportPlatform) => React.ReactNode, lead?: React.ReactNode, opts?: { header?: boolean }) =>
    agencyScope === "all" ? (
      <>
        {currentTabNavItem && opts?.header !== false && (
          <PageHeader icon={currentTabNavItem.icon} title={currentTabNavItem.label} description="Mỗi sàn một khối — số hiệu suất của TikTok và Shopee không cộng với nhau." />
        )}
        {lead}
        <div className="space-y-12">
          {agencyPlatforms.map((p, i) => (
            <section key={p} className="space-y-4" aria-label={`Kênh ${p}`}>
              <PlatformBlockContext.Provider value={{ platform: p, first: i === 0 }}>{render(p)}</PlatformBlockContext.Provider>
            </section>
          ))}
        </div>
      </>
    ) : (
      <>
        {lead}
        {render(agencyPlatformState)}
      </>
    );
  const agencyBrands = brandsOn(agencyPlatformState);
  const navItems = navGroups.flatMap((g) => g.items);
  // Thanh tab dưới đáy của talent chỉ có 4 màn của talent (mục không gắn quyền). Talent được cấp thêm quyền riêng thì vẫn giữ nút ☰
  // để mở sidebar — không thì mục đó không có đường vào trên điện thoại.
  const talentTabItems = navItems.filter((i) => !i.perm);
  const talentTabsOnly = currentRole === "talent" && !navItems.some((i) => i.perm && checkPermission(i.perm));

  // Phần lớn thông báo là về MỘT CA của chính người nhận (xếp/rút/đổi giờ/huỷ/đối soát). Q4 (audit
  // 2026-09-21): talent → Ca Của Tôi, ops → Bảng Vận Hành, và mở luôn Cửa sổ Ca Live của ca đó
  // (notification.session_id). Talent luôn ở Agency Workspace, không cần đổi workspace.
  //
  // 0116/Đ9 thêm `shift_open` — thông báo DUY NHẤT không gắn với ca nào (ca chờ đăng ký chưa phải
  // live_session, và bản tổng cả tháng thì nói về 60 ca). Đích của nó là Đăng Ký Ca, không phải
  // Ca Của Tôi: gửi tới "Ca Của Tôi" thì talent mở ra thấy trống và không hiểu mình vừa bấm gì.
  const handleOpenNotification = (n: AppNotification) => {
    void notifications.markRead([n.id]);
    if (n.kind === "shift_open" || n.kind === "signup_open") setActiveTab("shift_scheduling");
    else if (currentRole === "talent") setActiveTab("my_shifts");
    // Duyệt đổi ca chỉ ở Điều Phối Lịch Live (Đợt 2 gom việc trên ca, 21/11).
    else if (currentRole === "trainer" || n.kind === "swap_pending_ops") setActiveTab("roster");
    else setActiveTab("calendar");
    if (n.sessionId) setNotifOpenSessionId(n.sessionId);
    setMobileMenuOpen(false);
  };

  // Màn này người dùng mở được không (agency theo quyền; màn của Brand Workspace thì ops luôn mở được).
  const myPermissionOverrides = activeUser?.customPermissionOverrides;
  const canOpenTab = React.useCallback(
    (tab: string) => {
      const groups = [...agencyNavGroups(currentRole), ...(isOpsRole ? brandNavGroups(currentRole) : [])];
      const item = groups.flatMap((g) => g.items).find((n) => n.id === tab);
      if (!item) return false;
      if (!item.perm) return true;
      const own = myPermissionOverrides?.[item.perm]; // cùng luật checkPermission
      return own !== undefined ? !!own : !!rolePermissions[currentRole]?.[item.perm];
    },
    [currentRole, isOpsRole, rolePermissions, myPermissionOverrides]
  );

  // Mở một màn từ nút "việc cần làm" của màn khác: brandId có ⇒ vào Brand Workspace của brand đó.
  // `platform` = sàn của khối đã bấm (màn "Tất cả kênh" xếp khối TikTok | Shopee) — mở đúng sàn đó ở màn đích.
  const navigateTo = (tab: string, brandId?: string, platform?: ReportPlatform) => {
    if (platform && !brandId && TAB_CHANNEL_SCOPE[tab]) pickAgencyScope(platform);
    if (brandId && platform) pickBrandScope(brandId, platform);
    // Từ màn agency đang lọc một sàn sang Brand workspace: giữ đúng sàn đó.
    else if (brandId && effectiveWorkspace.type === "agency" && agencyScope !== "all" && tabScope) pickBrandScope(brandId, agencyScope);
    setWorkspace(brandId ? { type: "brand", brandId } : { type: "agency" });
    setActiveTab(tab);
    setBrandLinkIssue(null);
    setMobileMenuOpen(false);
  };

  const openRosterAt = (date?: string, slotId?: string) => {
    if (date) setRosterFocus({ date, slotId, n: Date.now() });
    navigateTo("roster");
  };
  const rosterDoor = checkPermission("manage_roster") ? openRosterAt : undefined;

  // Mở Kế Hoạch Tháng của đúng một kênh (brand × sàn) từ bất kỳ màn nào.
  const openMonthPlanFor = (brandId: string, platform: ReportPlatform) => {
    rememberBrandId(brandId);
    pickAgencyScope(platform);
    setWorkspace({ type: "agency" });
    setActiveTab("month_plan");
    setMobileMenuOpen(false);
  };

  const handleWorkspaceChange = (next: WorkspaceContext) => {
    setWorkspace(next);
    const nextGroups = next.type === "brand" ? BRAND_NAV_GROUPS : AGENCY_NAV_GROUPS;
    const firstTab = next.type === "brand" && next.channel === "Website" ? "brand_calendar" : nextGroups.flatMap((g) => g.items)[0]?.id;
    if (firstTab) setActiveTab(firstTab);
  };

  // Helper to determine if current tab is allowed.
  //
  // Trước đây là `!currentTabNavItem?.perm || checkPermission(...)` — tab KHÔNG có trong navItems
  // sẽ cho `currentTabNavItem === undefined`, `!undefined` là true, nên MỌI tab lạ đều được coi
  // là hợp lệ. Ba nav item được tạo có điều kiện theo role (my_talent_profile / finance /
  // ai_training) nên với role không đủ quyền chúng biến mất khỏi navItems, rơi đúng vào lỗ này.
  // Chỉ `finance` là còn render thật (2 tab kia có guard `&& currentRole === ...` riêng), và
  // activeTab thì được lưu localStorage KHÔNG tách theo user — nên máy dùng chung: ceo mở tab
  // Finance rồi đăng xuất, người sau đăng nhập là vào thẳng Finance & P&L.
  //
  // Nay đảo lại mặc định: không tìm thấy nav item = không được phép. Cách này bảo vệ luôn mọi
  // nav item tạo-có-điều-kiện thêm về sau, không phải nhớ thêm guard ở chỗ render.
  const currentTabNavItem = navItems.find((n) => n.id === activeTab);
  // Tên trang để NÓI với người dùng. Tab bị chặn không nằm trong menu của vai trò đang đăng nhập nên `navItems`
  // không có nhãn — màn chặn và màn lỗi tab in thẳng id kỹ thuật ("brand_dashboard", "my_shifts"; kiểm 14/11).
  // Tra thêm trong menu của các vai trò khác; hết cách mới in id. Không useMemo: nhánh tra chỉ chạy khi tab
  // KHÔNG có trong menu của vai trò này — tức đúng lúc màn chặn đang hiện, màn tĩnh, không có gì để tiết kiệm.
  const tabLabel =
    currentTabNavItem?.label ??
    (["admin", "operations", "trainer", "brand", "talent"] as UserRole[])
      .flatMap((r) => [...agencyNavGroups(r), ...brandNavGroups(r)])
      .flatMap((g) => g.items)
      .find((n) => n.id === activeTab)?.label ??
    activeTab;
  const isTabAllowed =
    TABS_WITHOUT_NAV_ITEM.has(activeTab) ||
    (!!currentTabNavItem && (!currentTabNavItem.perm || checkPermission(currentTabNavItem.perm)));

  // Tab hợp lệ ĐẦU TIÊN của role hiện tại — lưới an toàn cho getDefaultTabForRole().
  //
  // Audit 2026-09-22: getDefaultTabForRole() trả tab CỐ ĐỊNH theo role, nhưng tab đó lại gate bằng
  // PermissionKey đọc từ `role_permissions` — một bảng CEO sửa được ở Ma Trận Phân Quyền. Hai nguồn
  // sự thật này lệch nhau là người dùng vừa đăng nhập đã đập vào màn "Quyền Truy Cập Bị Hạn Chế",
  // không có lối ra nào ngoài bấm nút "về trang mặc định" — vốn trỏ đúng về cái tab đang bị cấm.
  // Đã xảy ra 2 lần: role talent (sửa 2026-09-18 bằng cách đổi hằng số) và role moderator (mặc định
  // rơi vào "calendar" gate `manage_calendar` = false, tức moderator CHƯA BAO GIỜ đăng nhập được).
  // Sửa hằng số chỉ vá được đúng role vừa phát hiện; CEO tắt `manage_calendar` của operations ở Ma
  // Trận là lỗi quay lại ngay. Nên vá bằng lưới an toàn tính từ chính navItems.
  // "Nhân sự ca" (agency) đã bỏ 08/10 — chỉ còn "Đăng Ký Ca" của talent dùng id này. Link /nhan-su-ca và activeTab đã lưu của
  // ops/ceo/admin chuyển về Bảng Vận Hành (nơi chốt người), không rơi vào màn "Quyền Truy Cập Bị Hạn Chế".
  useEffect(() => {
    if (!profile || currentRole === "talent") return;
    if (activeTab === "shift_scheduling") {
      setActiveTab("calendar");
      return;
    }
    // "Đã Đăng Ký" là màn của talent. Mở bằng LINK (/da-dang-ky) thì nói thẳng là không mở được, như
    // /ca-cua-toi và /ho-so — kiểm 14/11: riêng link này im lặng nhảy sang Bảng Vận Hành, người nhận link
    // không hiểu vì sao ra màn khác. Còn nếu chỉ là tab cũ còn lưu trong máy thì vẫn đưa về Bảng Vận Hành.
    if (activeTab === "shift_registered" && initialRoute?.tab !== "shift_registered") setActiveTab("calendar");
  }, [profile, currentRole, activeTab, initialRoute]);

  const firstAllowedTab = navItems.find((n) => !n.perm || checkPermission(n.perm))?.id;

  // Màn đầu đã hiện ⇒ lúc trình duyệt rảnh tải sẵn chunk của các tab được phép, để bấm menu không phải đợi
  // tải chunk và không đi qua Suspense (fallback bị React giữ tối thiểu 300 ms — xem lib/lazyNamed.ts).
  // Mỗi chunk chỉ tải một lần (import() trả cùng promise); file có hash + cache immutable nên lần sau lấy từ đĩa.
  // Ops chuyển qua lại Agency ↔ Brand bằng switcher, nên tải sẵn cả màn của hai workspace.
  const preloadNavItems = isOpsRole ? [...AGENCY_NAV_GROUPS, ...BRAND_NAV_GROUPS].flatMap((g) => g.items) : navItems;
  const allowedTabsKey = phase6Loading ? "" : preloadNavItems.filter((n) => !n.perm || checkPermission(n.perm)).map((n) => n.id).join(",");
  useEffect(() => {
    if (!coreDataReady || !allowedTabsKey) return;
    const run = () =>
      allowedTabsKey.split(",").forEach((id) => {
        TAB_CHUNKS[id]?.forEach((c) => c.preload());
      });
    // Safari chưa có requestIdleCallback.
    if (typeof window.requestIdleCallback === "function") {
      const h = window.requestIdleCallback(run, { timeout: 5000 });
      return () => window.cancelIdleCallback(h);
    }
    const t = setTimeout(run, 2000);
    return () => clearTimeout(t);
  }, [coreDataReady, allowedTabsKey]);

  // Chỉ tự chuyển khi người dùng CHƯA tự chọn tab nào — tức activeTab vẫn đúng bằng mặc định theo
  // role. Người dùng tự bấm vào một tab bị cấm (qua localStorage cũ, hoặc link) thì vẫn phải thấy
  // màn Access Restricted, không im lặng đẩy đi chỗ khác.
  useEffect(() => {
    if (phase6Loading) return; // chưa nạp xong Ma Trận thì checkPermission() nào cũng false
    if (isTabAllowed) return;
    if (activeTab !== getDefaultTabForRole(currentRole)) return;
    if (!firstAllowedTab) return;
    setActiveTab(firstAllowedTab);
  }, [phase6Loading, isTabAllowed, activeTab, currentRole, firstAllowedTab]);

  // Đếm lượt mở tab (0123) — chỉ khi tab thật sự hiện nội dung (có quyền, brand đã đối chiếu xong), mỗi lần
  // đổi tab/brand ghi 1 dòng. Bỏ lượt trùng liền kề (StrictMode chạy effect 2 lần ở dev, nạp lại quyền).
  const lastTabViewRef = useRef("");
  useEffect(() => {
    if (!session || !profile || profile.must_change_password || pendingBrandSlug || !isTabAllowed) return;
    const brandId = effectiveWorkspace.type === "brand" ? effectiveWorkspace.brandId : null;
    const key = `${session.user.id}|${effectiveWorkspace.type}|${brandId ?? ""}|${activeTab}`;
    if (key === lastTabViewRef.current) return;
    lastTabViewRef.current = key;
    logTabView(effectiveWorkspace.type, activeTab, brandId);
  }, [session, profile, pendingBrandSlug, isTabAllowed, effectiveWorkspace, activeTab]);

  if (authLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[var(--surface-base)] text-[var(--text-muted)] text-sm">
        Đang tải phiên đăng nhập...
      </div>
    );
  }

  if (passwordRecovery) {
    return <ResetPasswordScreen />;
  }

  if (!session) {
    return <Login />;
  }

  if (!profile) {
    // FIX M8 (audit 2026-08-21): trước đây màn này không có nhánh lỗi — session hợp lệ nhưng
    // fetch profiles lỗi mạng/RLS thì kẹt mãi ở đây, không lối thoát. profileError (useAuth.tsx)
    // phân biệt "đang tải" (chưa có lỗi) với "đã thử và lỗi" — có lỗi thì cho thử lại hoặc đăng
    // xuất thay vì màn hình chết.
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-[var(--surface-base)] text-[var(--text-muted)] text-sm px-6 text-center">
        {profileError ? (
          <>
            <div className="text-[var(--text)] font-semibold">Không tải được hồ sơ người dùng</div>
            <div className="max-w-md text-xs text-[var(--text-muted)]">{profileError}</div>
            <div className="flex gap-3">
              <button
                onClick={() => refreshProfile()}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white font-bold text-xs"
              >
                Thử lại
              </button>
              <button
                onClick={() => signOut()}
                className="px-4 py-2 rounded-lg border border-[var(--border)] text-[var(--text)] font-bold text-xs"
              >
                Đăng xuất
              </button>
            </div>
          </>
        ) : (
          "Đang tải hồ sơ người dùng..."
        )}
      </div>
    );
  }

  // Talent tạo mới từ Talent Pool nhận mật khẩu ngẫu nhiên do server sinh (audit 2026-09-24, thay
  // "000000" hardcode) — bắt đổi mật khẩu ngay lần đăng nhập đầu trước khi cho vào app.
  if (profile.must_change_password) {
    return <ResetPasswordScreen forceChange />;
  }

  return (
    <SessionActionsContext.Provider value={{ setStaffSegments: handleSetStaffSegments, reschedule: handleRescheduleSession, isMonthClosed: (s) => isSessionMonthClosed(monthlyReports, s), swap: swapActions }}>
    <div className="flex h-screen w-full bg-[var(--surface-base)] text-[var(--text)] overflow-hidden font-sans antialiased selection:bg-[var(--accent)] selection:text-white">
      {/* Left Sidebar Navigation */}
      <AppSidebar
        navGroups={navGroups}
        activeTab={activeTab}
        onSelectTab={(tabId) => {
          setActiveTab(tabId);
          setBrandLinkIssue(null);
          setMobileMenuOpen(false);
        }}
        checkPermission={checkPermission}
        permissionsLoading={phase6Loading}
        sidebarCollapsed={sidebarCollapsed}
        mobileMenuOpen={mobileMenuOpen}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        activeUser={activeUser}
        currentRole={currentRole}
      />

      {/* Main Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 overflow-hidden transition-all duration-300 ${
          sidebarCollapsed ? "md:ml-16" : "md:ml-64"
        }`}
      >
        {/* Top Header Bar */}
        <div className="flex items-center border-b border-[var(--border)] bg-[var(--surface)]/30 pr-4">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Mở menu"
            className={`p-4 md:hidden text-[var(--text-muted)] hover:text-[var(--text)] ${talentTabsOnly ? "hidden" : ""}`}
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            onClick={toggleSidebar}
            className="hidden md:flex p-2 ml-3 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-all"
            title={
              sidebarCollapsed
                ? autoCollapse
                  ? "Mở rộng menu (Ctrl/Cmd + B) — menu tự thu gọn khi cửa sổ hẹp hơn 1440px"
                  : "Mở rộng menu (Ctrl/Cmd + B)"
                : "Thu gọn menu cho rộng chỗ nội dung (Ctrl/Cmd + B)"
            }
            aria-label={sidebarCollapsed ? "Mở rộng menu" : "Thu gọn menu"}
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
          <div className="flex-1">
            {helpOpen && (
              <React.Suspense fallback={null}>
                <GlossaryDialog currentRole={currentRole} onClose={() => setHelpOpen(false)} />
              </React.Suspense>
            )}
            <Header
              onOpenHelp={() => setHelpOpen(true)}
              onSignOut={signOut}
              scopeControl={channelBar(false)}
              // Switcher chỉ hiện cho role được phép nhìn xuyên brand — role "brand" đã bị ép
              // cứng vào effectiveWorkspace của họ (không truyền props này xuống thì Header
              // tự ẩn switcher, xem Header.tsx).
              // Bước 3 đa sàn (07/10): Agency + một mục mỗi brand — sàn chọn ở thanh đầu nội dung, không phải workspace.
              workspace={isOpsRole ? effectiveWorkspace : undefined}
              onWorkspaceChange={isOpsRole ? handleWorkspaceChange : undefined}
              brandPlatforms={brandPlatformsMap}
              websiteBrandIds={websiteBrandIds}
              brands={visibleBrands}
              notifications={{
                items: notifications.items,
                unreadCount: notifications.unreadCount,
                onMarkRead: notifications.markRead,
                onOpen: handleOpenNotification
              }}
            />
          </div>
        </div>

        {/* Data Load Error Banner — surfaces fetch failures that used to be captured in state
            and never shown anywhere, leaving affected tabs silently empty with no explanation. */}
        {showDataLoadErrorBanner && (
          <div className="bg-red-950/80 border-b border-red-500/30 px-6 py-2.5 text-xs text-red-200 flex flex-wrap items-start justify-between gap-3 shadow-md backdrop-blur-md">
            <div className="flex items-start gap-2">
              <span className="p-1 bg-red-500/20 rounded-lg text-red-400 mt-0.5">
                <ShieldAlert className="w-4 h-4" />
              </span>
              <div>
                <strong className="text-red-300 font-extrabold block mb-1">
                  Lỗi Tải Dữ Liệu Từ Supabase:
                </strong>
                <ul className="list-disc list-inside space-y-0.5">
                  {dataLoadErrors.map((e) => (
                    <li key={e.key}>{e.message}</li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              onClick={() => setDismissedDataErrorSignature(dataLoadErrorSignature)}
              className="px-3 py-1 bg-red-900/80 hover:bg-red-800 text-red-200 border border-red-500/40 font-bold rounded-lg text-2xs transition-all shrink-0"
            >
              Đóng
            </button>
          </div>
        )}

        {/* Dynamic View Content */}
        <main
          className={`flex-1 overflow-y-auto p-3 sm:p-6 scrollbar-thin ${currentRole === "talent" ? "pb-24 md:pb-6" : ""}`}
        >
          <div className={`mx-auto space-y-6 ${isCalendarModule ? "max-w-none" : "max-w-7xl"}`}>
            {brandLinkIssue ? (
              /* Link brand hỏng — KHÔNG phải chuyện quyền, nên đứng trước mọi nhánh phân quyền bên dưới. */
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center max-w-2xl mx-auto my-12 space-y-5 text-[var(--text)] shadow-2xl">
                <div className="w-16 h-16 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-2xl flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-black text-[var(--text)]">
                    {brandLinkIssue.name ? `${brandLinkIssue.name} đã kết thúc hợp tác` : "Không tìm thấy brand trong đường link"}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    {brandLinkIssue.name ? (
                      <>
                        Hợp đồng của brand này ở CRM đang là <strong className="text-[var(--text)]">Đã xong</strong>, nên workspace
                        của brand không còn mở. Số liệu cũ vẫn xem được ở Sổ Ca, Hiệu Suất Host và Finance. Muốn mở lại thì đổi
                        trạng thái hợp đồng ở CRM. Đây không phải chuyện quyền truy cập.
                      </>
                    ) : (
                      <>
                        Đường link trỏ tới brand <strong className="text-[var(--text)]">&quot;{brandLinkIssue.slug}&quot;</strong>,
                        nhưng danh sách brand không có brand nào như vậy — có thể brand đã đổi tên. Đây không phải chuyện quyền
                        truy cập.
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    onClick={() => {
                      setBrandLinkIssue(null);
                      setActiveTab(firstAllowedTab ?? getDefaultTabForRole(currentRole));
                    }}
                    className="px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-xl text-xs font-black shadow-lg shadow-[var(--accent)]/30 transition-all"
                  >
                    Về trang chính
                  </button>
                </div>
              </div>
            ) : !isTabAllowed && (phase6Loading || pendingBrandSlug) ? (
              /* Mở bằng link /brand/<slug>/… mà brand chưa nạp: tab là của Brand Workspace nhưng workspace
                 chưa đổi — cũng là "chưa biết", chờ như dưới.
                 Ma Trận Phân Quyền CHƯA về — `rolePermissions` còn là {} nên checkPermission()
                 nào cũng false và isTabAllowed false theo. Trước bản vá này người dùng đập thẳng
                 vào màn "Access Restricted ... Status: DENIED" mỗi lần tải trang, kéo dài đúng
                 bằng RTT tới Supabase (đo được ~580ms trên localhost, tệ hơn nhiều trên 4G của
                 host ngoài studio). Đó là một lời nói dối về phân quyền, không phải chậm vô hại.
                 Chưa biết thì im lặng chờ, đừng kết tội. */
              <div className="max-w-2xl mx-auto my-12 space-y-4">
                <div className="h-8 w-1/3 rounded-xl bg-[var(--surface-elevated)]/60 animate-pulse" />
                <div className="h-40 rounded-2xl bg-[var(--surface-elevated)]/60 animate-pulse" />
                <p className="text-xs text-[var(--text-faint)] text-center">Đang kiểm tra quyền truy cập...</p>
              </div>
            ) : !isTabAllowed && phase6Error ? (
              /* Nạp Ma Trận HỎNG THẬT (mất mạng, token hết hạn, RLS đổi). Cũng ra isTabAllowed =
                 false, nhưng nguyên nhân khác hẳn "role bạn không được cấp quyền" — nói đúng
                 nguyên nhân, và cho đường thử lại tại chỗ. Nút "Về Trang Mặc Định" của màn cấm
                 bên dưới vô dụng ở đây: firstAllowedTab cũng tính từ rolePermissions rỗng. */
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center max-w-2xl mx-auto my-12 space-y-5 text-[var(--text)] shadow-2xl">
                <div className="w-16 h-16 bg-red-500/20 text-red-400 border border-red-500/30 rounded-2xl flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-black text-[var(--text)]">Không tải được Ma Trận Phân Quyền</h2>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    Đây KHÔNG phải là bạn bị thu quyền — app chưa đọc được bảng phân quyền nên chưa
                    biết bạn mở được tab nào. Thử lại, hoặc đăng nhập lại nếu phiên đã hết hạn.
                  </p>
                </div>
                <div className="p-4 bg-[var(--surface-base)] border border-[var(--border)] rounded-xl text-left text-xs font-mono text-[var(--text-muted)] break-words">
                  {phase6Error}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    onClick={reloadRolePermissions}
                    className="px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-xl text-xs font-black shadow-lg shadow-[var(--accent)]/30 transition-all"
                  >
                    Thử lại
                  </button>
                  <button
                    onClick={() => void signOut()}
                    className="px-4 py-2 bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] rounded-xl text-xs font-bold transition-all"
                  >
                    Đăng xuất
                  </button>
                </div>
              </div>
            ) : !isTabAllowed ? (
              /* Access Guard Fallback — tới đây thì Ma Trận ĐÃ nạp xong và đúng là role này
                 không được cấp quyền. Chỉ lúc này mới được nói là không mở được. */
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center max-w-2xl mx-auto my-12 space-y-5 text-[var(--text)] shadow-2xl">
                <div className="w-16 h-16 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-2xl flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8" />
                </div>

                {/* Audit 14/11: màn này in "Access Restricted … Permission Required … Status: DENIED" cho người
                    vận hành đọc — chữ Anh kỹ thuật, trái §5.2(7). Nói bằng tiếng Việt: trang nào, vai trò nào, và
                    ai mở được. Tab không có trong menu của vai trò này thì không có tên quyền để nêu — khi đó nói
                    do vai trò, thay vì in "undefined". */}
                <div className="space-y-2">
                  <h2 className="text-xl font-black text-[var(--text)]">Tài khoản của bạn không mở được trang này</h2>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    Trang <strong className="text-[var(--text)]">&quot;{tabLabel}&quot;</strong> không
                    nằm trong phần việc của vai trò <strong className="text-[var(--text)]">{roleLabel(currentRole)}</strong>.
                    {currentTabNavItem?.perm ? " Người quản trị mở quyền này ở Phân Quyền & Role." : " Trang này dành cho vai trò khác."}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    onClick={() => setActiveTab(firstAllowedTab ?? getDefaultTabForRole(currentRole))}
                    className="px-4 py-2 bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] rounded-xl text-xs font-bold transition-all"
                  >
                    Về trang chính
                  </button>

                  {currentRole === "ceo" || currentRole === "admin" ? (
                    <button
                      onClick={() => {
                        setActiveTab("user_settings");
                      }}
                      className="px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-xl text-xs font-black shadow-lg shadow-[var(--accent)]/30 transition-all flex items-center gap-2"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Mở Phân Quyền &amp; Role</span>
                    </button>
                  ) : (
                    <div className="px-4 py-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl text-2xs font-semibold flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Tài khoản hiện tại không thể tự cấp quyền. Vui lòng liên hệ Ban Giám Đốc (CEO).</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              // ErrorBoundary riêng cho khu vực nội dung tab (trước đây chỉ có 1 ErrorBoundary ở
              // gốc, main.tsx — lỗi render ở BẤT KỲ tab nào làm trắng cả app, mất luôn sidebar/
              // header). `key={activeTab}` mount lại ErrorBoundary từ đầu mỗi khi đổi tab, nên
              // chuyển sang tab khác luôn thoát khỏi trạng thái lỗi mà không cần logic reset riêng.
              <ErrorBoundary
                key={activeTab}
                fallback={({ resetError }) => (
                  <TabErrorFallback
                    tabLabel={tabLabel}
                    onRetry={resetError}
                    onGoHome={() => setActiveTab(firstAllowedTab ?? getDefaultTabForRole(currentRole))}
                  />
                )}
              >
              <Suspense fallback={<TabLoading />}>
                {!tabDataReady && !TABS_WITHOUT_CORE_DATA.has(activeTab) ? (
                  <TabLoading />
                ) : (
                <>
                {/* Thanh chọn sàn ở màn hẹp — từ lg nó nằm trên thanh đầu cạnh bộ chọn workspace (Header `scopeControl`). */}
                {channelBar(true) && <div className="lg:hidden">{channelBar(true)}</div>}
                {activeTab === "sessions" && (
                  <SessionLedger
                    variant="agency"
                    platformScope={agencyScope}
                    sessions={activeSessions}
                    shiftSlots={shiftSlots}
                    excludedSessions={excludedSessions}
                    brands={brands}
                    currentRole={currentRole}
                    myTalentId={activeUser.assignedTalentId}
                    studios={activeStudios}
                    talents={activeTalents}
                    onSessionsUpdated={handleSessionsUpdated}
                    onUpdateSession={handleUpdateSession}
                    onDeleteSession={handleDeleteSession}
                    onCancelSession={handleCancelSession}
                    onSetSessionExcluded={handleSetSessionExcluded}
                    onRequestDropout={handleRequestDropout}
                    onLogAudit={pushAuditLog}
                  />
                )}

                {activeTab === "roster" && (
                  <RosterBoard
                    termPeriods={termsPeriods}
                    brandPlatformRates={brandPlatformRates}
                    sessions={visibleRawSessions}
                    shiftSlots={shiftSlots}
                    shiftRegistrations={shiftRegistrations}
                    talents={talents}
                    talentRateHistory={talentRateHistory}
                    talentRules={talentRules}
                    talentBrandRoles={talentBrandRoles}
                    brandChannels={channels}
                    brandStudios={brandStudios}
                    studios={studios}
                    brands={visibleBrands}
                    currentRole={currentRole}
                    currentUserId={activeUser.id}
                    onCreateSlot={handleCreateShiftSlot}
                    onDeleteSlot={handleDeleteShiftSlot}
                    planSlotIds={planTargetsBySlotId}
                    onFinalizeSlot={handleFinalizeShiftSlot}
                    focus={rosterFocus}
                    onCancelSession={handleCancelSession}
                    onScheduleChanged={async () => {
                      const [s, sl, regs] = await Promise.all([fetchSessions(), refreshShiftSlots(), refreshShiftRegistrations()]);
                      setSessions(s);
                      setShiftSlots(sl);
                      setShiftRegistrations(regs);
                    }}
                    onSessionUpdated={(saved) => setSessions((prev) => prev.map((x) => (x.id === saved.id ? saved : x)))}
                    onSlotUpdated={(saved) => setShiftSlots((prev) => prev.map((x) => (x.id === saved.id ? saved : x)))}
                    engineParams={engineParams}
                    onOpenMonthPlan={(brandId, platform) => { if (platform !== "Website") openMonthPlanFor(brandId, platform); }}
                    onOpenCrm={checkPermission("manage_crm_projects") ? (brandId, platform) => { requestCrmFocus(brandId, platform); navigateTo("crm"); } : undefined}
                    canOpenMonthPlan={checkPermission("manage_month_plan")}
                  />
                )}

                {activeTab === "open_vacancies" && (
                  <OpenVacanciesBoard
                    sessions={visibleRawSessions}
                    shiftSlots={shiftSlots}
                    shiftRegistrations={shiftRegistrations}
                    brands={visibleBrands}
                    onOpenRoster={rosterDoor}
                  />
                )}

                {activeTab === "calendar" && (
                  <div className="space-y-4">
                    {/* Việc cần làm — tự sinh từ dữ liệu, mỗi việc một nút tới đúng màn (audit người mới 2026-10-04). Từ 10/10 là cột
                        phải của Bảng Vận Hành: trước đó đứng TRÊN tiêu đề trang, đẩy danh sách ca hôm nay xuống dưới màn đầu. */}
                    <OpsBoard
                      aside={isOpsRole ? (
                        <TodoPanel
                        brands={visibleBrands}
                        channels={channels}
                        sessions={visibleSessions}
                        shiftSlots={shiftSlots}
                        rates={brandPlatformRates}
                        termPeriods={termsPeriods}
                        monthlyReports={monthlyReports}
                        talents={activeTalents}
                        canSeeMoney={currentRole === "ceo" || currentRole === "admin"}
                        canOpenTab={canOpenTab}
                        onOpen={(t) => {
                          if (t.view) {
                            setOpsView("day");
                            setOpsRangeRequest(t.view);
                          }
                          if (t.rememberBrandId) { if (t.tab === "crm") requestCrmFocus(t.rememberBrandId, t.rememberPlatform); else rememberBrandId(t.rememberBrandId); }
                          // Việc của một kênh (vd "Kế hoạch VERA Shopee còn nháp") mở màn đích ĐÚNG sàn đó.
                          if (t.rememberPlatform && TAB_CHANNEL_SCOPE[t.tab]) {
                            if (t.brandId) pickBrandScope(t.brandId, t.rememberPlatform);
                            else pickAgencyScope(t.rememberPlatform);
                          }
                          navigateTo(t.tab, t.brandId);
                        }}
                      />
                      ) : undefined}
                      termPeriods={termsPeriods}
                      brandPlatformRates={brandPlatformRates}
                      sessions={visibleSessions}
                      shiftSlots={shiftSlots}
                      shiftRegistrations={shiftRegistrations}
                      brands={visibleBrands}
                      studios={activeStudios}
                      talents={activeTalents}
                      currentRole={currentRole}
                      myTalentId={activeUser.assignedTalentId}
                      onSessionsUpdated={handleSessionsUpdated}
                      onUpdateSession={handleUpdateSession}
                      onDeleteSession={handleDeleteSession}
                  onCancelSession={handleCancelSession}
                  onSetSessionExcluded={handleSetSessionExcluded}
                  onRequestDropout={handleRequestDropout}
                  onLogAudit={pushAuditLog}
                      onOpenRoster={rosterDoor}
                      requestOpenSessionId={notifOpenSessionId}
                      onOpenRequestHandled={() => setNotifOpenSessionId(null)}
                      view={isOpsRole ? opsView : "day"}
                      onViewChange={setOpsView}
                      monthView={isOpsRole ? (
                        <>
                        {/* Chốt tháng (06/12, từ Toàn Cảnh Brand đã gỡ): mỗi sàn một bảng, mỗi kênh một dòng, ô Report mở trang Report Tháng
                            (Phát hành / Thu hồi ở đó). Tới ngày 10 là chốt tháng trước ⇒ đứng đầu; sau đó là chuẩn bị tháng này ⇒ xuống cuối. */}
                        {Number(todayVn().slice(8, 10)) <= 10 && agencyPlatforms.map((p) => (
                          <MonthClosePanel
                            key={p}
                            platform={p}
                            today={todayVn()}
                            brands={brandsOn(p)}
                            brandChannels={channels}
                            sessions={visibleSessions}
                            monthlyReports={monthlyReports}
                            brandPlatformRates={brandPlatformRates}
                            termPeriods={termsPeriods}
                            onNavigate={navigateTo}
                          />
                        ))}
                        {/* Khối lập kế hoạch + cam kết giờ là việc THÁNG — 25/10 chuyển từ "Hôm nay & tuần" sang đây (audit 24/10, user chốt). */}
                        <OpsPlanningTodo
                          brands={visibleBrands}
                          channels={channels}
                          sessions={visibleSessions}
                          shiftSlots={shiftSlots}
                          shiftRegistrations={shiftRegistrations}
                          onOpenRoster={rosterDoor}
                          onOpenMonthPlan={(brandId, platform) => openMonthPlanFor(brandId, platform)}
                        />
                        <OpsMonthView
                          sessions={visibleSessions}
                          brands={visibleBrands}
                          brandChannels={channels}
                          shiftSlots={shiftSlots}
                          brandStudios={brandStudios}
                          planSlotTargets={planSlotTargets}
                          planMonthTotals={planMonthTotals}
                          engineParams={engineParams}
                          onOpenRoster={rosterDoor}
                        />
                        {Number(todayVn().slice(8, 10)) > 10 && agencyPlatforms.map((p) => (
                          <MonthClosePanel
                            key={p}
                            platform={p}
                            today={todayVn()}
                            brands={brandsOn(p)}
                            brandChannels={channels}
                            sessions={visibleSessions}
                            monthlyReports={monthlyReports}
                            brandPlatformRates={brandPlatformRates}
                            termPeriods={termsPeriods}
                            onNavigate={navigateTo}
                          />
                        ))}
                        </>
                      ) : undefined}
                      requestRange={opsRangeRequest}
                      onRangeRequestHandled={() => setOpsRangeRequest(null)}
                      expectedOf={isOpsRole ? (id) => (shiftExpect.byId ? shiftExpect.byId.get(id) : null) : undefined}
                      renderExpectDetail={isOpsRole ? (win) => (
                        <OpsSupport
                          win={win}
                          expected={shiftExpect.byId ? shiftExpect.byId.get(win.id) : null}
                          sessions={visibleSessions}
                          promoSchemes={promoSchemes}
                          engineParams={engineParams}
                          camp={shiftExpect.campOf(win.brandId, win.platform)}
                        />
                      ) : undefined}
                    />
                  </div>
                )}

                {activeTab === "studio_calendar" && (
                  <LiveCalendar
                    sessions={visibleScheduleSessions}
                    shiftSlots={shiftSlots}
                    shiftRegistrations={shiftRegistrations}
                    studios={activeStudios}
                    talents={activeTalents}
                    brands={visibleBrands}
                    brandStudios={brandStudios}
                    onUpdateSession={handleUpdateSession}
                    onSwitchSessionPlatform={handleSwitchSessionPlatform}
                    onOpenRoster={rosterDoor}
                    onDeleteSlot={handleDeleteShiftSlot}
                    onRegisterSlot={handleRegisterSlot}
                    onUnregisterSlot={handleUnregisterSlot}
                    myTalentId={activeUser.assignedTalentId}
                    currentRole={currentRole}
                    schemes={promoSchemes}
                    onSessionsUpdated={handleSessionsUpdated}
                    onDeleteSession={handleDeleteSession}
                    onCancelSession={handleCancelSession}
                    onSetSessionExcluded={handleSetSessionExcluded}
                    onRequestDropout={handleRequestDropout}
                    onLogAudit={pushAuditLog}
                  />
                )}

                {activeTab === "my_shifts" && currentRole === "talent" && (
                  <TalentToday
                    sessions={visibleScheduleSessions}
                    shiftSlots={shiftSlots}
                    brands={visibleBrands}
                    talents={activeTalents}
                    currentRole={currentRole}
                    myTalentId={activeUser.assignedTalentId}
                    currentUserId={activeUser.id}
                    onSessionsUpdated={handleSessionsUpdated}
                    onRequestDropout={handleRequestDropout}
                    onOpenTab={setActiveTab}
                    requestOpenSessionId={notifOpenSessionId}
                    onOpenRequestHandled={() => setNotifOpenSessionId(null)}
                    acks={talentAcks}
                    onAck={handleAckShifts}
                    calendar={
                      <LiveCalendar
                        title="Lịch ca"
                        sessions={visibleScheduleSessions}
                        shiftSlots={shiftSlots}
                        shiftRegistrations={shiftRegistrations}
                        studios={activeStudios}
                        talents={activeTalents}
                        brands={visibleBrands}
                        brandStudios={brandStudios}
                        myTalentId={activeUser.assignedTalentId}
                        currentRole={currentRole}
                        schemes={promoSchemes}
                        onSessionsUpdated={handleSessionsUpdated}
                        onRequestDropout={handleRequestDropout}
                      />
                    }
                  />
                )}

                {(activeTab === "shift_scheduling" || activeTab === "shift_registered") && currentRole === "talent" && (
                  <TalentShiftSignup
                    mode={activeTab === "shift_registered" ? "registered" : "open"}
                    onOpenTab={setActiveTab}
                    brands={visibleBrands}
                    shiftSlots={shiftSlots}
                    shiftRegistrations={shiftRegistrations}
                    myTalentId={activeUser.assignedTalentId}
                    myShifts={talentMyShifts}
                    onRegister={handleRegisterSlot}
                    onUnregister={handleUnregisterSlot}
                  />
                )}

                {activeTab === "month_plan" && (
                  <MonthPlan
                    platform={agencyPlatformState}
                    brands={agencyBrands}
                    channels={channels}
                    studios={activeStudios}
                    sessions={visibleSessions}
                    shiftSlots={shiftSlots}
                    promoSchemes={promoSchemes}
                    onPlanLocked={reloadShiftSlots}
                    onUpdateSession={handleUpdateSession}
                    engineParams={engineParams}
                    brandStudios={brandStudios}
                    onOpenCrm={(brandId, platform) => { requestCrmFocus(brandId, platform); navigateTo("crm"); }}
                    talents={talents}
                    onOpenRoster={checkPermission("manage_roster") ? () => navigateTo("roster") : undefined}
                    role={currentRole}
                  />
                )}

                {activeTab === "agency_overview" && (
                  <AgencyDashboard
                    platform={agencyPlatformState}
                    platforms={agencyPlatforms}
                    allBrands={visibleBrands.filter((b) => agencyPlatforms.some((p) => brandsOn(p).includes(b)))}
                    onPickPlatform={pickAgencyScope}
                    today={todayVn()}
                    brands={agencyBrands}
                    brandChannels={channels}
                    sessions={visibleSessions}
                    shiftSlots={shiftSlots}
                    engineParams={engineParams}
                    currentRole={currentRole}
                    onNavigate={setActiveTab}
                    onOpenMonthPlan={(brandId, platform) => openMonthPlanFor(brandId, platform)}
                    talents={talents}
                    financeRecords={financeRecords}
                    brandPlatformRates={brandPlatformRates}
                    brandPlatformRateHistory={brandPlatformRateHistory}
                    termPeriods={termsPeriods}
                    talentRateHistory={talentRateHistory}
                  />
                )}

                {activeTab === "host_performance" && (
                  perPlatformBlocks((p) => <HostPerformance key={p} platform={p} sessions={activeSessions} brands={brandsOn(p)} />)
                )}

                {activeTab === "weekly_report" && (
                  perPlatformBlocks((p) => (
                    <WeeklyReport key={p} platform={p} today={todayVn()} brands={brandsOn(p)} brandChannels={channels} sessions={visibleSessions} shiftSlots={shiftSlots} engineParams={engineParams} currentRole={currentRole} />
                  ))
                )}

                {activeTab === "leaderboard" && <Leaderboard sessions={visibleSessions} />}

                {/* Brand Workspace (Giai đoạn A) — mọi tab dưới đây chỉ render khi effectiveWorkspace
                    đang scope theo đúng 1 brand; component con nhận thẳng brandId + data đã lọc sẵn
                    (giữ nguyên pattern fetch-1-lần-ở-App/filter-bằng-useMemo hiện có). */}

                {activeTab === "brand_dashboard" && effectiveWorkspace.type === "brand" && (
                  <BrandDashboard
                    brand={brands.find((b) => b.id === currentBrandId) ?? ({ id: currentBrandId!, name: currentBrandName, logo: "" } as Brand)}
                    platform={platformScope}
                    platforms={currentBrandPlatforms}
                    sessions={platformSessions}
                    shiftSlots={platformSlots}
                    engineParams={engineParams}
                    currentRole={currentRole}
                    brandChannels={channels}
                    talents={talents}
                    financeRecords={financeRecords}
                    brandPlatformRates={brandPlatformRates}
                    brandPlatformRateHistory={brandPlatformRateHistory}
                    talentRateHistory={talentRateHistory}
                    onOpenMonthPlan={(brandId, platform) => openMonthPlanFor(brandId, platform)}
                    onNavigate={(tab) => { setWorkspace({ type: "agency" }); setActiveTab(tab); }}
                    onOpenReport={() => setActiveTab("brand_monthly_report")}
                  />
                )}

                {activeTab === "brand_calendar" && effectiveWorkspace.type === "brand" && (
                  <BrandCalendar
                    channels={channels}
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    sessions={platformSessions}
                    platformScope={isWebsiteWs ? "Website" : brandScope}
                    shiftSlots={platformSlots}
                    shiftRegistrations={shiftRegistrations}
                    studios={activeStudios}
                    talents={activeTalents}
                    schemes={promoSchemes}
                    onAddScheme={handleAddPromoScheme}
                    onUpdateScheme={handleUpdatePromoScheme}
                    onDeleteScheme={handleDeletePromoScheme}
                    myTalentId={activeUser.assignedTalentId}
                    // P1 (0088): chỉ ops tạo/sửa ca — brand xem lịch, không có nút tạo (RLS 0035 đã gỡ).
                    canEdit={currentRole === "ceo" || currentRole === "operations" || currentRole === "admin"}
                    currentRole={currentRole}
                    onSessionsUpdated={handleSessionsUpdated}
                    onDeleteSession={handleDeleteSession}
                    onCancelSession={handleCancelSession}
                    onSetSessionExcluded={handleSetSessionExcluded}
                    onLogAudit={pushAuditLog}
                    onUpdateSession={handleUpdateSession}
                    onOpenRoster={rosterDoor}
                    onDeleteSlot={handleDeleteShiftSlot}
                    onRegisterSlot={handleRegisterSlot}
                    onUnregisterSlot={handleUnregisterSlot}
                  />
                )}

                {activeTab === "brand_sessions" && effectiveWorkspace.type === "brand" && (
                  <SessionLedger
                    variant="brand"
                    brandId={currentBrandId!}
                    sessions={platformSessions}
                    platformScope={brandScope}
                    shiftSlots={platformSlots}
                    brands={brands}
                    currentRole={currentRole}
                    onSessionsUpdated={handleSessionsUpdated}
                  />
                )}

                {activeTab === "brand_skus" && effectiveWorkspace.type === "brand" && (
                  <BrandSkuShowcase
                    brandId={currentBrandId!}
                    currentRole={currentRole}
                    brandSkus={brandSkus}
                    platformScope={brandScope === "all" ? null : brandScope}
                    onAddSku={handleAddBrandSku}
                    onImportSkus={handleImportBrandSkus}
                    onUpdateSku={handleUpdateBrandSku}
                    onDeleteSku={handleDeleteBrandSku}
                  />
                )}

                {activeTab === "brand_live_basket" && effectiveWorkspace.type === "brand" && (
                  <BrandLiveBasket
                    brandId={currentBrandId!}
                    currentRole={currentRole}
                    brandSkus={brandSkus}
                    platformScope={brandScope === "all" ? null : brandScope}
                    onUpdateSku={handleUpdateBrandSku}
                  />
                )}

                {activeTab === "brand_monthly_report" && effectiveWorkspace.type === "brand" && (
                  <BrandMonthlyReport
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    platform={singlePlatform}
                    sessions={platformSessions}
                    currentRole={currentRole}
                    brandPlatformRates={brandPlatformRates}
                    termPeriods={termsPeriods}
                    shiftSlots={platformSlots}
                    engineParams={engineParams}
                    planMonthTotals={planMonthTotals}
                    onOpenAdsReport={() => setActiveTab("brand_ads_report")}
                  />
                )}

                {activeTab === "brand_commitment_view" && effectiveWorkspace.type === "brand" && (
                  <BrandCommitmentView
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    platform={singlePlatform}
                    multiPlatform={multiPlatform}
                    sessions={platformSessions}
                    currentRole={currentRole}
                    brand={brands.find((b) => b.id === currentBrandId) ?? { id: currentBrandId!, billingModel: "gmv_commission" }}
                    rates={brandPlatformRates}
                    rateHistory={brandPlatformRateHistory}
                  />
                )}

                {activeTab === "brand_next_month_plan" && effectiveWorkspace.type === "brand" && (
                  <BrandNextMonthPlan
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    platform={singlePlatform}
                    multiPlatform={multiPlatform}
                    currentRole={currentRole}
                  />
                )}

                {activeTab === "brand_affiliate" && effectiveWorkspace.type === "brand" && (
                  <BrandAffiliateTable
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    sessions={platformSessions}
                    currentRole={currentRole}
                    onOpenDataRaw={() => setActiveTab("brand_dataraw")}
                  />
                )}

                {activeTab === "brand_ads_report" && effectiveWorkspace.type === "brand" && currentRole !== "brand" && (
                  <BrandAdsReport
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    platform={singlePlatform}
                    multiPlatform={multiPlatform}
                    sessions={platformSessions}
                    currentRole={currentRole}
                  />
                )}

                {activeTab === "brand_dataraw" && effectiveWorkspace.type === "brand" && (
                  <BrandDataRaw
                    key={platformScope}
                    platform={platformScope}
                    brandId={currentBrandId!}
                    brandName={currentBrandName}
                    currentRole={currentRole}
                    sessions={platformSessions}
                    talents={activeTalents}
                    coreReady={coreDataReady}
                    onSessionsChanged={handleReconciliationApplied}
                  />
                )}

                {activeTab === "talents" && (
                  <TalentMatcher
                    currentRole={currentRole}
                    talents={activeTalents}
                    brands={brands}
                    sessions={activeSessions}
                    talentBrandRoles={talentBrandRoles}
                    onTalentBrandRolesChanged={setTalentBrandRoles}
                    onCreateTalentAccount={handleCreateTalentAccount}
                    onUpdateTalent={handleUpdateTalent}
                    onDeleteTalent={handleDeleteTalent}
                  />
                )}

                {activeTab === "my_talent_profile" && currentRole === "talent" && (
                  <MyTalentProfile
                    activeUser={activeUser}
                    talents={talents}
                    sessions={activeSessions}
                    /* Thu nhập tháng: CÙNG mảng với Finance & P&L (`sessions`, gồm ca đã loại khỏi báo cáo — vẫn
                       tính công, pnl.ts bỏ phần theo GMV) để hai màn không bao giờ ra hai số. Phần GMV/số ca lũy
                       kế của hồ sơ vẫn đọc activeSessions. */
                    payrollSessions={sessions}
                    financeRecords={financeRecords}
                    talentRateHistory={talentRateHistory}
                    onOpenAccount={() => setActiveTab("account_settings")}
                  />
                )}


                {activeTab === "studios" && (
                  <StudioEquipment
                    studios={activeStudios}
                    equipments={equipments}
                    sessions={activeSessions}
                    onAddStudio={handleAddStudio}
                    onUpdateStudio={handleUpdateStudio}
                    onDeleteStudio={handleDeleteStudio}
                    onAddEquipment={handleAddEquipment}
                    onUpdateEquipment={handleUpdateEquipment}
                    onDeleteEquipment={handleDeleteEquipment}
                  />
                )}

                {activeTab === "crm" && (
                  <CrmProjects
                    brands={brands}
                    channels={channels}
                    channelsEditable={brandChannels !== null}
                    onCreateChannel={handleCreateChannel}
                    onUpdateChannel={handleUpdateChannel}
                    users={users}
                    onAddBrand={handleAddBrand}
                    onUpdateBrand={handleUpdateBrand}
                    onDeleteBrand={handleDeleteBrand}
                    currentRole={currentRole}
                    brandPlatformRates={brandPlatformRates}
                    onSaveRate={handleSaveBrandPlatformRate}
                    onSaveReturnRate={handleSaveBrandPlatformReturnRate}
                    onSaveCommissionRate={handleSaveBrandPlatformCommissionRate}
                    onSaveServiceScope={handleSaveBrandServiceScope}
                    studios={activeStudios}
                    brandStudios={brandStudios}
                    onSetBrandStudio={handleSetBrandStudio}
                    termPeriods={termsPeriods}
                    termsAvailable={termsAvailable}
                    onTermsChanged={setTermsPeriods}
                  />
                )}

                {activeTab === "tiktok_api" && (
                  <TikTokApiAutomation
                    currentRole={currentRole}
                    tiktokStatus={tiktokStatus}
                    tiktokStatusLoading={tiktokStatusLoading}
                    tiktokStatusError={tiktokStatusError}
                    webhookEvents={tiktokWebhookEvents}
                    onRefreshTikTokStatus={refreshTikTokStatus}
                  />
                )}

                {/* Guard trùng với điều kiện tạo nav item ở nhóm "Tài Chính" — cố ý lặp lại
                    thay vì chỉ dựa vào isTabAllowed, cùng khuôn với ai_training bên dưới. */}
                {activeTab === "finance" && (currentRole === "ceo" || currentRole === "admin" || currentRole === "trainer") && (
                  <FinanceHr
                    // Audit workflow 2026-10-04 #6: ca "loại khỏi báo cáo" vẫn là ca đã làm — vào lương (pnl.ts tự
                    // bỏ phần theo GMV của nó). Mọi màn phân tích/brand vẫn đọc activeSessions như cũ.
                    sessions={sessions}
                    talents={talents}
                    financeRecords={financeRecords}
                    users={users}
                    brands={brands}
                    brandPlatformRates={brandPlatformRates}
                    talentRateHistory={talentRateHistory}
                    brandPlatformRateHistory={brandPlatformRateHistory}
                    termPeriods={termsPeriods}
                    onUpdateFinance={handleUpdateSessionFinance}
                    onSetFinanceApproval={handleSetSessionFinanceApproval}
                    readOnly={currentRole === "trainer"}
                  />
                )}


                {activeTab === "pnl" && (currentRole === "ceo" || currentRole === "admin") && (
                  <PnlDashboard
                    sessions={sessions}
                    talents={talents}
                    financeRecords={financeRecords}
                    brands={brands}
                    brandPlatformRates={brandPlatformRates}
                    talentRateHistory={talentRateHistory}
                    brandPlatformRateHistory={brandPlatformRateHistory}
                    termPeriods={termsPeriods}
                  />
                )}

                {activeTab === "accounting" && (currentRole === "ceo" || currentRole === "admin") && (
                  <Accounting
                    // Website (sàn chỉ lịch) không có doanh thu/phí brand nên không vào kế toán brand; tiền công của nó nằm ở Finance & P&L.
                    sessions={sessions.filter((s) => !isScheduleOnly(s))}
                    talents={talents}
                    brands={brands}
                    financeRecords={financeRecords}
                    brandPlatformRates={brandPlatformRates}
                    talentRateHistory={talentRateHistory}
                    brandPlatformRateHistory={brandPlatformRateHistory}
                    termPeriods={termsPeriods}
                    monthFeeInputs={monthFeeInputs}
                    // 05/12: ô số tháng (ghi đè chi tiêu Ads, số creator, GMV affiliate) chỉ còn ở đây — tab “Tính phí tháng” của CRM đã bỏ.
                    onMonthFeeInputSaved={(row) => setMonthFeeInputs((prev) => [...prev.filter((x) => x.id !== row.id), row])}
                    canEditFees
                  />
                )}

                {activeTab === "ai_training" && currentRole === "admin" && (
                  <AiTrainingHub
                    agentCount={aiAgentPrompts.length}
                    panels={{
                      prompts: (
                        <AiTrainingCenter
                          prompts={aiAgentPrompts}
                          loading={aiAgentPromptsLoading}
                          error={aiAgentPromptsError}
                          onUpdate={handleUpdateAiAgentPrompt}
                        />
                      ),
                      logic: <LogicRegistryCard params={engineParams} />,
                      check: (
                        <>
                          <RuleComplianceCard sessions={visibleSessions} talents={talents} history={talentRateHistory} brands={visibleBrands} params={engineParams} />
                          <LaneMixCard sessions={visibleSessions} talents={talents} history={talentRateHistory} brands={visibleBrands} params={engineParams} />
                        </>
                      ),
                      engine: (
                        <EngineTrainingPanel
                          brands={visibleBrands}
                          sessions={visibleSessions}
                          shiftSlots={shiftSlots}
                          promoSchemes={promoSchemes}
                          params={engineParams}
                          updatedAt={engineParamsUpdatedAt}
                          loading={engineParamsLoading}
                          error={engineParamsError}
                          onSave={async (p) => {
                            const r = await saveEngineParams(p, activeUser.id);
                            setEngineParams(r.params);
                            setEngineParamsUpdatedAt(r.updatedAt);
                          }}
                        />
                      ),
                    }}
                  />
                )}

                {activeTab === "user_settings" && (
                  <UserRoleSettings
                    currentRole={currentRole}
                    currentUserId={activeUser.id}
                    rolePermissions={rolePermissions}
                    onUpdateRolePermissions={handleUpdateRolePermissions}
                    users={users}
                    onAddUser={handleAddUser}
                    onUpdateUser={handleUpdateUser}
                    onDeleteUser={handleDeleteUser}
                    auditLogs={auditLogs}
                    brands={brands}
                    talents={activeTalents}
                    sessions={sessions}
                    onGrantTalentAccounts={handleGrantTalentAccounts}
                    onSetUserEmail={handleSetUserEmail}
                    onResetUserPassword={handleResetUserPassword}
                    onOpenTalentPool={checkPermission("manage_talents") ? () => navigateTo("talents") : undefined}
                  />
                )}

                {activeTab === "account_settings" && (
                  <AccountSettings
                    activeUser={activeUser}
                    onUpdateUser={handleUpdateUser}
                    myTalent={currentRole === "talent" ? talents.find((t) => t.id === activeUser.assignedTalentId) : undefined}
                    onSaveMyProfile={currentRole === "talent" ? handleSaveMyTalentProfile : undefined}
                  />
                )}
                </>
                )}
              </Suspense>
              </ErrorBoundary>
            )}
          </div>
        </main>
        {currentRole === "talent" && (
          <TalentTabBar
            items={talentTabItems}
            activeTab={activeTab}
            onSelect={(tab) => {
              setActiveTab(tab);
              setMobileMenuOpen(false);
            }}
            badges={{ my_shifts: myBadgeCount(talentAckCount, talentClashCount), shift_scheduling: talentOpenCount }}
          />
        )}
      </div>
    </div>
    </SessionActionsContext.Provider>
  );
}


// Khung chờ trong lúc tải chunk của tab (lần đầu mở tab; lần sau trình duyệt đã có sẵn).
function TabLoading() {
  return (
    <div className="max-w-5xl mx-auto my-6 space-y-4" aria-busy="true">
      <div className="h-8 w-1/3 rounded-xl bg-[var(--surface-elevated)]/60 animate-pulse" />
      <div className="h-64 rounded-2xl bg-[var(--surface-elevated)]/60 animate-pulse" />
    </div>
  );
}
