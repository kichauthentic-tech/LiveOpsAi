import type { SchedulePlatform } from "./lib/reportPlatform";
// Role 'moderator' đã bị gỡ khỏi app 2026-09-22 (audit role × workspace). Lý do: (1) nó chưa bao
// giờ đăng nhập được — mặc định rơi vào tab "calendar" gate `manage_calendar` = false; (2) cột liên
// kết của nó (`live_sessions.assistant_id`) không có luồng ghi nào nên luôn null; (3) "trợ live"
// thật trong app là một `talent` có `talents.role = 'Assistant'` gắn vào `co_host_id` (212/218 ca
// thật đang dùng đường này). Giá trị 'moderator' vẫn còn trong enum `user_role` của Postgres —
// Postgres không xoá được value khỏi enum một cách an toàn — nhưng không role nào dùng nó và
// migration 0103 đã chặn không cho gán lại.
// "trainer" (0175, 13/10): người quản lý nhân sự live — xếp lịch tuần, chọn người cho ca, công bố lịch; thấy rate + Finance.
export type UserRole = "ceo" | "operations" | "brand" | "talent" | "admin" | "trainer";

// BẤT BIẾN (chốt 2026-09-22, audit role × workspace): mỗi PermissionKey phải gate ĐÚNG MỘT nav
// item trong AGENCY_NAV_GROUPS. Thêm key mà không gắn vào nav item nào là tạo một công tắc giả
// trong Ma Trận Phân Quyền — CEO tắt nó và tin là đã tắt, trong khi màn hình vẫn mở.
//
// 5 key đã gỡ ở đợt này vì đúng lý do đó (migration 0104 dọn nốt dưới DB):
//   view_financials / manage_finance_hr — Finance & P&L khoá cứng ceo|admin ở App.tsx, CỐ Ý không
//     đi qua Ma Trận (CEO bật nhầm cho operations là lộ lương toàn bộ). Hai key này đã bị lọc khỏi
//     lưới Ma Trận từ trước nhưng vẫn nằm trong tổng số đếm — lưới hiện 10 ô mà nhãn ghi "12".
//   manage_ai_agents — "Hội Đồng AI" ẩn khỏi nav từ 2026-09-18 tới khi có bản thật.
//   export_reports — chưa từng có chức năng xuất file nào trong app.
//   view_rate_card — Rate Card nằm trong CRM, thực tế gate bằng manage_crm_projects.
// Khi module tương ứng quay lại thì thêm key MỚI cùng lúc với nav item của nó, không khôi phục
// key trước rồi chờ màn hình sau.
export type PermissionKey =
  | "manage_sessions"
  | "manage_calendar"
  | "manage_talents"
  | "manage_studios_gear"
  | "manage_crm_projects"
  | "manage_tiktok_api"
  | "manage_users_permissions"
  // Điều Phối Lịch Live (0176): xếp nháp người cho ca, hạn đăng ký, công bố tuần.
  | "manage_roster"
  // Kế Hoạch Tháng (0180, 24/10): tách khỏi manage_sessions để role trainer lập + chốt kế hoạch mà không mở Dashboard/Sổ Ca.
  | "manage_month_plan";

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  category: "Vận hành" | "Nhân sự" | "Kinh doanh" | "Hệ thống";
  description: string;
}

export type RolePermissionsMap = Record<UserRole, Record<PermissionKey, boolean>>;

export interface SystemUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  customRoleTitle: string;
  avatar: string;
  status: "Active" | "Inactive";
  assignedBrandId?: string;
  assignedTalentId?: string;
  customPermissionOverrides?: Partial<Record<PermissionKey, boolean>>;
  isCustom?: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  performedBy: string;
  action: string;
  details: string;
  category: "Permission Change" | "Role Update" | "User Status" | "Security Alert";
  isCustom?: boolean;
}

export interface Brand {
  id: string;
  name: string;
  logo: string;
  industry: string;
  contactName: string;
  phone: string;
  email: string;
  totalGmv: number;
  contractStatus: "Active" | "Pending" | "Completed";
  owner: string;
  ownerUserId?: string;
  // "gmv_commission" = doanh thu agency tính theo %GMV (session_finance.agencyCommissionRate,
  // mặc định trước Giai đoạn 15). "hourly" = tính theo giờ live thật × BrandPlatformRate.ratePerHour.
  billingModel: "gmv_commission" | "hourly";
  isCustom?: boolean;
}

export interface Talent {
  id: string;
  name: string;
  // Tên ngắn ops đặt để hiện ở ô lịch/lưới (0087) — agency có nhiều người trùng 2 từ cuối họ tên
  // ("Kim Vân" ×3). Rỗng thì UI tự cắt 2 từ cuối như trước. Xem lib/talentName.ts.
  nickname?: string;
  avatar: string;
  // Chỉ là nhãn phân loại hồ sơ, KHÔNG chặn gì: ai cũng chọn được vào ô host lẫn ô trợ live của
  // từng ca. KOC/KOL/MC là nhãn demo cũ, giữ trong union để không vỡ dòng cũ, UI không đưa ra nữa.
  role: "Host" | "Assistant" | "KOC" | "KOL" | "MC";
  gender: string;
  niches: string[];
  avgGmvPerSession: number;
  totalGmv: number; // GMV tích lũy toàn thời gian
  ctrAvg: number; // e.g. 8.5%
  cvrAvg: number; // e.g. 4.2%
  ratePerSession: number;
  // Rate theo GIỜ (Giai đoạn 3, migration 0055) — song song với ratePerSession (tiền/phiên cố
  // định, data cũ giữ nguyên). > 0 = talent này tính lương theo giờ; 0 = giữ công thức flat cũ.
  ratePerHour: number;
  // Rate theo giờ khi làm TRỢ LIVE (co_host) — migration 0089. > 0 = trợ live tính theo rate này;
  // 0 = giữ công thức cũ (rate_per_hour host rồi rate_per_session), P&L ca cũ không đổi.
  assistantRatePerHour: number;
  commissionRate: number; // e.g. 3%
  overallScore: number; // 0-100
  availabilityStatus: "Available" | "Busy" | "On Live";
  brandsWorkedWith: string[];
  phone: string;
  dateOfBirth?: string; // "YYYY-MM-DD"
  profileId?: string; // liên kết tới profiles.id (tài khoản đăng nhập của chính talent này)
  leftOn?: string | null; // "YYYY-MM-DD" ngày nghỉ (0263); trống = đang làm. Xem lib/talentStatus.ts
  // true = view `talents_secure` đã MASK các cột lương với người đang đăng nhập (không phải
  // ceo/admin, cũng không phải chính talent này). Cần cờ riêng vì cả 4 cột lương đều rơi về 0 sau
  // khi map null → 0, nên màn hình không phân biệt được "chưa đặt rate" với "không được xem"
  // (audit 2026-09-21: talent thật nhìn thấy "0 đ/live" tưởng lương mình bằng 0).
  rateHidden?: boolean;
  isCustom?: boolean;
}

export interface Studio {
  id: string;
  name: string;
  roomNumber: string;
  capacity: number;
  theme: string;
  status: "Live Now" | "Booked" | "Available" | "Maintenance";
  currentSessionId?: string;
  equipmentCount: number;
  isCustom?: boolean;
  dailyAvailableHours: number;
}

export interface Equipment {
  id: string;
  qrCode: string;
  name: string;
  category: "Camera" | "Lighting" | "Audio" | "PC/Switcher" | "Teleprompter";
  model: string;
  assignedStudioId?: string;
  assignedStudioName?: string;
  status: "In Use" | "In Stock" | "Maintenance" | "Damaged";
  lastCheckDate: string;
  isCustom?: boolean;
}

/** Một đoạn giờ của một người trong ca (migration 0138) — host/trợ đổi giữa ca. fromMin/toMin = phút kể từ giờ bắt
 *  đầu ca (ca qua đêm không phải xử lý riêng). Logic dùng chung ở lib/staffSegments.ts. */
export interface StaffSegment {
  talentId: string;
  talentName: string;
  role: "host" | "co_host";
  fromMin: number;
  toMin: number;
}

/** Số TỔNG trên dashboard lúc một host xuống giữa ca (migration 0147) — để chia GMV/view/đơn đúng cho từng host.
 *  atMin = phút kể từ giờ bắt đầu ca (= toMin của đoạn host trước). base* = số tổng của ca nối trước cùng phòng. */
export interface StaffCheckpoint {
  atMin: number;
  /** 'file' = up từ file số liệu của sàn (TikTok Creator-Live-Performance 0148, Shopee Live List 0154); 'link' = số gõ từ dashboard (0147, bản cũ — không ghi mới nữa);
   *  'typed' = trợ/OPS gõ GMV đúng khi file tải trễ (0215) — là GMV của riêng ca này, không phải số cộng dồn của room. */
  source: "link" | "file" | "typed";
  fileName?: string;
  link?: string;
  liveRef?: string;
  cumGmv: number;
  cumViews?: number;
  cumOrders?: number;
  cumAtc?: number;
  baseGmv: number;
  baseViews: number;
  baseOrders: number;
  baseAtc: number;
  reportedAt: string;
}

export interface LiveSession {
  id: string;
  title: string;
  brandId: string;
  brandName: string;
  shopTikTokHandle: string;
  studioId: string;
  studioName: string;
  hostId: string;
  hostName: string;
  assistantId?: string;
  assistantName: string;
  coHostId?: string;
  coHostName: string;
  /** Đoạn giờ từng người khi đổi người giữa ca. Vắng/rỗng = host/trợ làm cả ca (cách tính cũ). */
  staffSegments?: StaffSegment[];
  /** Số lúc đổi host giữa ca (0147). Vắng = chưa ai up ⇒ chia theo giờ. */
  staffCheckpoints?: StaffCheckpoint[];
  platform: SchedulePlatform;
  date: string;
  startTime: string;
  endTime: string;
  status: "Live Now" | "Upcoming" | "Completed" | "Cancelled";
  targetGmv: number;
  /** true = `targetGmv` là target ĐỀ XUẤT của ca tăng cường (0165/0186), KHÔNG thuộc target tháng — mọi phép cộng target
   *  (ngày, kỳ, tháng, run-rate) đọc `planTargetOf(s)` (lib/performance/targetAllocation.ts), không đọc thẳng `targetGmv`. */
  boostTarget?: boolean;
  /** Tháng của ca này đã phát hành Report Tháng cho brand chưa (migration 0107).
   *  Với ceo/admin/operations/talent luôn là true — cờ chỉ có ý nghĩa với role brand.
   *  UI hiện số cho brand PHẢI xét cờ này trước: các cột số bị che về 0, hiện thẳng sẽ đọc
   *  thành "bán được 0 đồng" thay vì "chưa phát hành". */
  monthPublished: boolean;
  /** Ca có bằng chứng đã diễn ra (0178, view `live_sessions_secure`): có số / report / giờ live / nạp bù. Chỉ cần cho role brand
   *  ở tháng chưa phát hành (số bị che nên client không tự suy được); vắng = DB chưa chạy 0178 hoặc row thô từ RPC. */
  liveEvidence?: boolean;
  actualGmv: number;
  totalOrders: number;
  avgWatchTimeSeconds: number;
  peakViewers: number;
  totalViews: number;
  ctrAvg: number;
  cvrAvg: number;
  // Đối soát TikTok (migration 0050) — "manual" = talent tự nhập, chưa chính xác vì TikTok
  // chưa chốt hoàn/hủy; "live_snapshot" = số thật đọc từ file trợ live up lúc giao ca, nhưng
  // TikTok còn cập nhật trễ (migration 0078); "tiktok_reconciled" = đã đối soát chốt.
  // 0150: "handover_typed" = số dashboard gõ lúc giao ca (Shopee), cùng bậc "số lúc giao ca" với live_snapshot — đọc bậc qua
  // lib/dataSource.ts (`dataSourceTier`), không so chuỗi.
  dataSource?: "manual" | "handover_typed" | "live_snapshot" | "tiktok_reconciled";
  reconciledAt?: string;
  cancelReason?: string; // 0097 — lý do huỷ ca (ops)
  cancelledAt?: string;
  /** 0114 — ops đã tách ca này khỏi MỌI tổng hợp (ca nhập nhầm brand, ca test, ca trùng room).
   *  Dòng + số giữ nguyên làm lịch sử. KHÁC `status === "Cancelled"`: ca huỷ là ca KHÔNG diễn ra,
   *  ca bị loại VẪN đã diễn ra thật — chỉ là không được tính vào con số nào.
   *  App.tsx lọc cờ này ở `activeSessions` một lần cho toàn app; đừng tự lọc lại ở từng màn, và
   *  cũng đừng đọc `sessions` thô ở màn có cộng số. */
  excludedFromReports?: boolean;
  excludedReason?: string;
  excludedAt?: string;
  tiktokRoomId?: string;
  // Số liệu đọc từ snapshot theo ca (migration 0078). Giờ live THỰC TẾ tách hẳn khỏi
  // startTime/endTime (giờ kế hoạch) — không bao giờ ghi đè lẫn nhau.
  actualStartAt?: string;
  actualEndAt?: string;
  liveDurationMinutes?: number;
  // Optional vì chỉ có sau khi ca được nạp snapshot — ca chưa live xong hoặc chưa up file thì
  // không có số nào trong nhóm này, khác với actualGmv/totalOrders vốn còn đường nhập tay.
  attributedItemsSold?: number;
  attributedSkuOrders?: number;
  impressions?: number;
  productImpressions?: number;
  productClicks?: number;
  newFollowers?: number;
  commentsCount?: number;
  sharesCount?: number;
  likesCount?: number;
  liveRoomIds?: string[];
  // Ca sinh từ file Creator-Live-Performance để nạp bù tháng cũ (migration 0086). Số liệu là số
  // TikTok thật nhưng KHÔNG vào Finance & P&L (rate card tháng đó không chuẩn) — Finance lọc cờ này.
  isBackfill?: boolean;
  aiAnalysis?: {
    overallRating: string;
    gmvSummary: string;
    keyHighlights: string[];
    topMistakes: string[];
    hostCoaching: {
      closingSkillScore: number;
      energyScore: number;
      productKnowledgeScore: number;
      speechRateScore: number;
      feedback: string;
    };
    actionableRecommendations: string[];
  };
  isCustom?: boolean;
  report?: LiveSessionReport;
}

// Report số liệu vận hành theo ca — đối chiếu file Excel thật (YFB Working File 2026), sidecar
// 1-1 với LiveSession (migration 0046). Field chung mọi platform luôn có; field theo platform
// (tiktok*/shopee*) chỉ điền đúng platform tương ứng của session, còn lại để trống.
/** Lý do off sớm (0180, CHECK ở live_session_reports.early_leave_reason). Nhãn ở lib/handover.ts `EARLY_REASON_LABEL`. */
export type EarlyLeaveReason = "low_sales" | "technical" | "staff" | "brand" | "other";

export interface LiveSessionReport {
  sessionId: string;
  restartCount: number;
  crossLive: boolean;
  hostLate: boolean;
  // OT / off sớm host tự khai (Giai đoạn 3, migration 0055) — cộng/trừ vào giờ tính lương.
  // Chỉ lấy từ khai báo + ops duyệt, KHÔNG suy ra từ số liệu đối soát TikTok (Giai đoạn 2 chỉ
  // cảnh báo lệch giờ, không ghi đè).
  otMinutes: number;
  earlyLeaveMinutes: number;
  /** Trễ mà KHÔNG live bù (phút, 0213) — trừ vào giờ ca + giờ tính lương như kết thúc sớm. Trễ đã live bù đủ giờ thì 0. */
  lateMinutes: number;
  /** Lý do off sớm khai lúc giao ca (0180) — chỉ có khi earlyLeaveMinutes > 0. */
  earlyLeaveReason?: EarlyLeaveReason;
  statusNote: string;
  gmvTotal?: number; // cột "GMV" riêng trong Excel, khác actualGmv ("GMV Live")
  dashboardLink1?: string;
  dashboardLink2?: string;
  // TikTok
  impressionCount?: number;
  adsCost?: number;
  enterRoomRate?: number; // ERR (%)
  ctor?: number; // CTOR (%)
  avgOrderValue?: number; // AOV = GMV ÷ Orders (form cũ ghi nhầm "AVG.price")
  // Shopee
  atcCount?: number;
  gpm?: number;
  checkoutCount?: number; // "CO"
  coinSpent?: number; // Xu đã tung
  // Giao ca (0144): link dashboard (dashboardLink1) ⇒ mã phòng TikTok / mã phiên Shopee; số CỘNG DỒN đang thấy trên dashboard
  // lúc hết ca. Số của ca (đã trừ ca trước cùng phòng) nằm ở actualGmv/totalViews/totalOrders của ca, ATC Shopee ở atcCount.
  liveRef?: string;
  cumGmv?: number;
  cumOrders?: number;
  cumViews?: number;
  cumAtc?: number;
  handoverAt?: string;
  handoverPrevSessionId?: string;
  submittedByTalentId?: string;
  submittedByRole?: UserRole;
  submittedAt?: string;
}

// Các type của module đối soát cũ (TikTokLiveImport/TikTokLiveImportRow/LiveSessionReconciliation,
// migration 0050/0053) đã xoá 2026-09-18 cùng lib/db/tiktokReconciliation.ts; bảng trong DB drop
// ở migration 0085. Đối soát hiện tại: LiveReconciliation* (0080).

// Report tháng Brand Workspace (migration 0051) — phần số liệu vận hành (GMV/Host/SKU) luôn
// tính live từ LiveSession[], object này chỉ giữ phần nhập tay bắt buộc + trạng thái phát hành.
export interface BrandMonthlyReport {
  id: string;
  brandId: string;
  periodMonth: string; // "YYYY-MM-01"
  /** Sàn của report (0139) — mỗi brand mỗi tháng có thể có một report TikTok và một report Shopee. */
  platform: "TikTok" | "Shopee";
  status: "draft" | "published";
  // Các cột nhập tay cũ (ads_spend, roas, 3 ô ghi chú, plan_*, camp_*) vẫn còn trong bảng nhưng client không đọc/ghi
  // nữa: Ads lấy từ file (05/10), target + khung camp chỉ ở Kế Hoạch Tháng (04/10 + gộp cấu hình 06/10).
  // Văn xuôi phần 1 "Tóm tắt" + phần 8 "Tháng sau" (0120) — undefined = chưa sửa, hiện bản tự sinh
  // từ bản chụp số liệu. Mỗi dòng là 1 gạch đầu dòng.
  summaryText?: string;
  nextStepsText?: string;
  summarySavedAt?: string;
  /** Insight từng phần ops đã sửa (0121): khoá = shop | why | people | products | context. */
  sectionNotes?: Record<string, { text: string; savedAt: string }>;
  /** Action plan tháng sau (0182) — report tháng sau tự chấm. */
  actionPlan?: import("./lib/report/actionPlan").ActionPlan | null;
  publishedAt?: string;
  publishedBy?: string;
  createdAt: string;
  updatedAt: string;
}

// Affiliate THỰC TẾ tháng đang xem (migration 0067, Tab 04 Report Tháng) — nhập tay hoàn toàn từ
// khi đổi nguồn Livestream sang creator_live_performance (không còn cột tên host để ghép tự động
// với Dataraw như trước). Đây là số ĐÃ XẢY RA, không phải
// kế hoạch — periodMonth trùng đúng tháng report đang xem, không lệch 1 tháng.
export interface AffiliateActualEntry {
  id?: string;
  brandId: string;
  periodMonth: string; // "YYYY-MM-01" — trùng tháng report đang xem
  creatorName: string;
  liveDateLabel?: string;
  targetGmv?: number;
  directGmv?: number;
  durationHours?: number;
  adsCost?: number;
  itemsSold?: number;
  avgPrice?: number;
  viewer?: number;
  ctr?: number;
  ctor?: number;
  // 4 trường bổ sung cho trang Affiliate riêng (migration 0102). campaignType/adsCost/targetGmv là
  // 3 thứ KHÔNG file TikTok nào có — luôn nhập tay. durationHours nạp gợi ý từ file nhưng vẫn cho
  // sửa: TikTok gộp phiên nhiều ngày thành một (vd 06→09/08 ra "74h 48min") nên số của file không
  // dùng thẳng để tính GMV/giờ được.
  campaignType?: string;
  timelineLabel?: string;
  liveImpressions?: number;
  orders?: number;
  sortOrder?: number;
  // KẾ HOẠCH TRƯỚC, SỐ SAU (migration 0155): cùng một dòng đi từ lúc lập kế hoạch tới lúc có số. targetGmv là target kế
  // hoạch; các trường dưới là phần kế hoạch của giờ/ads (giờ thực = durationHours/timelineLabel, ads thực = adsCost).
  /** Thiếu = 'done' (dòng có từ trước 0155 đều là phiên đã live). */
  status?: AffiliateEntryStatus;
  /** D-Day / Mid-Month / Pay Day / Daily — khác campaignType (Big/Medium = quy mô). */
  campName?: string;
  planTimelineLabel?: string;
  planDurationHours?: number;
  planBudgetAds?: number;
  note?: string;
}

export type AffiliateEntryStatus = "planned" | "done" | "cancelled";

/** Trạng thái kế hoạch Affiliate của một (brand, tháng) — migration 0155. */
export interface AffiliatePlanMonth {
  brandId: string;
  periodMonth: string; // "YYYY-MM-01"
  /** Tỷ giá cho cột "Đơn vị $" (mặc định 26.300). */
  fxRate: number;
  /** Có giá trị = ops đã "Chốt, gửi brand" — brand chỉ thấy tháng đã chốt. Sau chốt ops vẫn sửa được. */
  publishedAt?: string;
}

// Module Dataraw Brand Workspace (migration 0052) — kho lưu nguyên trạng 4 report Excel tải tay
// từ TikTok Shop mỗi tuần/tháng, làm cơ sở dựng report + đối soát + tra cứu sau này. Không map
// cứng cột vào schema (product_list có tới 176 cột) — "columns" giữ thứ tự+tên cột gốc, mỗi dòng
// "raw" lưu đúng theo key đó.
export type DataRawReportType =
  | "shop_promotion"
  | "product_list"
  | "live_analysis"
  | "shop_analytics"
  | "live_performance_core_stats"
  // migration 0066 (2026-08-22) — thay thế live_analysis làm nguồn duy nhất cho Report Tháng
  // Tab 02/04 (quyết định của user, chấp nhận đánh đổi: mất tên host tự động, GMV đổi ~15% so với
  // live_analysis vì khác hệ thống TikTok xuất — xem docs/WORKSPACE_HISTORY.md). live_analysis vẫn giữ
  // trong union vì dữ liệu cũ các brand đã upload trước đó không xoá, chỉ không dùng cho batch mới.
  | "creator_live_performance"
  // migration 0137 (2026-10-05) — "Campaign overview data" của TikTok Ads (GMV Max, theo ngày, toàn cửa hàng).
  // Nguồn duy nhất của Ads trong Nhập Ads + Report Tháng phần 6 (lib/dataraw/adsCampaignOverview.ts).
  | "ads_campaign_overview"
  // migration 0139 (2026-10-06) — 4 file Shopee Seller Centre (Shopee Live), nguồn của Report Tháng SHOPEE (lib/dataraw/shopeeFiles.ts).
  | "shopee_live_list"
  | "shopee_product_list"
  | "shopee_daily"
  | "shopee_overview"
  // migration 0142 (2026-10-06) — "Shopee Live Ads Report" (1 dòng / chiến dịch cho cả tháng), chi phí Ads của Report Shopee
  // (lib/dataraw/shopeeAds.ts). Tải ở Nhập Ads khi chọn sàn Shopee.
  | "shopee_ads"
  // migration 0192 (2026-10-31) — Shop+ Ads (tìm kiếm) và Product Ads (CPC/GMV Max) của Shopee, cùng khuôn với shopee_ads (lib/dataraw/shopeeAds.ts).
  | "shopee_shop_ads"
  | "shopee_product_ads"
  // migration 0193 (2026-10-31) — 5 file cả shop của Shopee cho brand dùng dịch vụ whole shop (lib/dataraw/shopeeShop.ts): Shop Stats (theo ngày,
  // theo kênh), Voucher, Discount, Sales Composition, Sản phẩm cả shop. Dòng lưu dạng phẳng, cột `t` là loại dòng.
  | "shopee_shop_stats"
  | "shopee_voucher"
  | "shopee_discount"
  | "shopee_composition"
  | "shopee_shop_products"
  // migration 0263/0264 — Flash Sale của shop theo ngày (lib/dataraw/shopeeFlash.ts), cho màn Analytics.
  | "shopee_flash_sale"
  // migration 0183 (2026-10-27) — "Live Analysis" xuất ở view creator AFFILIATE (cùng 28 cột với live_analysis, nhưng toàn
  // dòng phiên của creator affiliate). Nguồn của trang Affiliate; live_analysis chỉ còn dòng shop cho Report Tuần.
  | "affiliate_live_analysis"
  // migration 0264 (2026-12-26) — lịch sử tồn kho theo SKU × ngày, ghi ra từ Seller Center bởi skill cap-nhat-so-lieu-thang
  // (lib/dataraw/stockHistory.ts). Nguồn dòng "Hàng" của Analytics.
  | "tiktok_stock_history"
  // migration 0265 (2026-12-26) — đơn hàng của hai sàn và phí quyết toán TikTok, đã đếm gọn, không thông tin khách (lib/orders/orderFile.ts).
  | "tiktok_orders"
  | "tiktok_settlement"
  | "shopee_orders"
  // migration 0266 (2026-12-27) — nguồn của màn Affiliate: đơn affiliate TikTok, đã gộp, không mã đơn (lib/dataraw/affiliateOrders.ts);
  // file KOL Shopee, tổng tháng theo KOL (lib/dataraw/shopeeKol.ts, loại đã mở từ 0263).
  | "tiktok_affiliate_orders"
  // migration 0266, có bộ đọc từ 27/12/2026 — đơn affiliate Shopee, cùng khuôn dòng (lib/dataraw/shopeeAffiliateOrders.ts).
  | "shopee_affiliate_orders"
  // migration 0074, dùng lại từ 27/12/2026 — mỗi creator affiliate một dòng, tổng cả tháng (lib/dataraw/creatorList.ts): lượt xem, lượt nhấp của màn Affiliate.
  | "transaction_analysis_creator_list"
  // migration 0268 (2026-12-27) — từng video, từng buổi live của creator affiliate (lib/dataraw/affiliateContent.ts), cho tab Video và live.
  | "tiktok_affiliate_videos"
  | "tiktok_affiliate_lives"
  | "shopee_kol"
  // migration 0267 (2026-12-27) — campaign shop đăng ký với sàn, đơn của voucher sàn, khung Flash Sale (lib/dataraw/platformCampaigns.ts).
  | "tiktok_campaigns"
  | "shopee_campaigns"
  // migration 0064, gỡ 22/09 rồi dùng lại 2026-12-27 với file khác: nguồn khách của Thẻ sản phẩm TikTok, mỗi nguồn một dòng cho cả tháng
  // (lib/traffic/trafficBook.ts). Nguồn tab Nguồn khách của Analytics.
  | "product_card_traffic_stats"
  // migration 0269 (2026-12-27) — khách mới, khách quen và thứ kéo họ vào, đọc từ trang Phân tích khách hàng TikTok, không có thông tin
  // từng người (lib/customers/customerBook.ts). Nguồn tab Khách hàng của Analytics.
  | "tiktok_customers"
  // migration 0273 (2026-12-28) — đơn từng ngày của mỗi khuyến mãi và của Flash Sale TikTok (lib/dataraw/promoDays.ts). Nguồn nút
  // "Đơn từng ngày" của Analytics.
  | "tiktok_promo_days"
  // migration 0274 (2026-12-28) — cùng khuôn, của Shopee: từng mã voucher, giảm giá, combo, quà mua kèm.
  | "shopee_promo_days";
// Đã gỡ 2026-09-22 (quyết định của user):
//   - "transaction_analysis_creator_list" (migration 0074): gỡ vì hồi đó chỉ theo dõi creator có live. ĐƯA LẠI 27/12/2026 cho màn Affiliate.

export interface DataRawColumn {
  key: string;
  label: string;
}

export interface BrandDataRawImport {
  id: string;
  brandId: string;
  reportType: DataRawReportType;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  fileName?: string;
  columns: DataRawColumn[];
  summary?: Record<string, unknown>;
  rowCount: number;
  importedAt: string;
}

export interface BrandDataRawRow {
  id: string;
  importId: string;
  rowIndex: number;
  raw: Record<string, unknown>;
}

export interface SessionFinance {
  sessionId: string;
  agencyCommissionRate: number; // % GMV
  studioCost: number;
  adsCost: number;
  hostFixRateOverride?: number;
  hostCommissionRateOverride?: number; // % GMV
  approvalStatus: "pending" | "approved" | "rejected";
  approvedByUserId?: string;
  approvedAt?: string;
  notes: string;
}

export interface BrandPlatformRate {
  id: string;
  brandId: string;
  platform: SchedulePlatform;
  ratePerHour: number;
  // Tỷ lệ hoàn hủy (0-100), dùng để ước tính NMV = GMV × (1 - returnRate/100) cho brand
  // charge theo NMV thay vì GMV thô. Riêng theo platform (TikTok/Shopee có policy đổi trả khác nhau).
  returnRate: number;
  // % hoa hồng agency trên NMV (0118). undefined = chưa đặt — khác 0% ("không thu hoa hồng").
  commissionRate?: number;
  // Phạm vi dịch vụ (0190): YFB làm Ads toàn shop / creator affiliate cho brand × sàn này; brand có tự live cùng
  // tài khoản. Report Tháng chọn trang theo đây (lib/report/reportScope.ts). Vắng (DB chưa chạy 0190) = hành vi cũ.
  scopeAds?: boolean;
  scopeAffiliate?: boolean;
  hasInhouseLive?: boolean;
}

// KÊNH = một gian hàng của brand trên một sàn (0149, audit đa sàn 07/10). Nguồn DUY NHẤT trả lời "brand chạy sàn nào" —
// trước đó app đoán từ việc đã có ca/phòng (7 chỗ, 5 kiểu). Dòng ở 12 bảng có cột sàn phải thuộc một kênh đã tạo (trigger
// DB). Không xoá được, chỉ tạm dừng.
export interface BrandChannel {
  id: string;
  brandId: string;
  platform: SchedulePlatform;
  /** Tên gian hàng trên sàn (vd "VERA Official"). */
  shopName: string;
  /** Mã shop / handle trên sàn — để đối chiếu file (Shop ID của Shopee, @handle TikTok). */
  shopRef: string;
  status: "active" | "paused";
  startedOn?: string;
  note: string;
}

// Phòng live mặc định theo brand × nền tảng (0098): chốt Kế Hoạch Tháng ghi phòng này vào ca sinh ra;
// form mở ca chọn sẵn. VERA có 2 phòng (TTS/SPE) vì live 2 nền tảng — nên không gắn thẳng lên Brand.
export interface BrandStudio {
  brandId: string;
  platform: SchedulePlatform;
  studioId: string;
}

// Lớp cam kết hợp đồng (migration 0081) — điều khoản trên GIẤY. Khác BrandPlatformRate: rate là
// ĐƠN GIÁ mỗi giờ, còn đây là KHỐI LƯỢNG brand cam kết mỗi tháng. Hai thứ nhân với nhau mới ra
// doanh thu cam kết, nên không gộp chung một bảng.
export interface BrandContract {
  id: string;
  brandId: string;
  contractCode?: string;
  startMonth: string; // "YYYY-MM-01"
  endMonth?: string; // undefined = chưa chốt ngày kết thúc / tự gia hạn
  monthlyHours: number; // giờ cam kết mặc định, chỉ là giá trị khởi tạo khi sinh dòng tháng
  monthlyGmv?: number; // undefined = hợp đồng không cam kết GMV
  /** Sàn của hợp đồng (0141) — user chốt 06/10: hợp đồng riêng từng sàn. Thiếu = TikTok. */
  platform?: "TikTok" | "Shopee";
  status: "draft" | "active" | "ended";
  note?: string;
}

// Con số CHỐT của từng tháng — đây mới là mẫu số mọi màn hình run-rate đọc, không phải
// BrandContract.monthlyHours. Unique (brandId, periodMonth, platform) ở DB (0141): 1 brand × sàn × tháng đúng 1 con số.
export interface BrandMonthlyCommitment {
  id: string;
  brandId: string;
  contractId?: string; // undefined = hợp đồng gốc đã bị xoá, dòng vẫn giữ lại làm lịch sử
  periodMonth: string; // "YYYY-MM-01"
  /** Sàn (0141). Thiếu = TikTok. */
  platform?: "TikTok" | "Shopee";
  committedHours: number;
  committedGmv?: number;
  // true = ops sửa tay tháng này; sinh lại từ hợp đồng sẽ không ghi đè.
  isOverride: boolean;
  note?: string;
}

export interface GenerateCommitmentsResult {
  inserted: number;
  updated: number;
  skippedOverride: number;
  skippedOtherContract: number;
  // 0133: tháng sinh từ chính hợp đồng này mà nay nằm ngoài khung (dời tháng bắt đầu / rút tháng kết thúc), chưa sửa tay ⇒ đã xoá.
  removed: number;
}

// Giai đoạn 19 — lịch sử rate theo thời gian, tự động ghi bởi DB trigger mỗi khi
// talents.rate_per_session/commission_rate đổi. Dùng để tra đúng rate tại ngày của 1 session
// cũ thay vì đọc giá trị hiện tại của Talent (xem finance.ts findTalentRateAsOf).
export interface TalentRateHistoryEntry {
  id: string;
  talentId: string;
  ratePerSession: number;
  ratePerHour: number;
  assistantRatePerHour: number;
  commissionRate: number;
  effectiveFrom: string; // "YYYY-MM-DD"
  effectiveTo?: string; // "YYYY-MM-DD", undefined = đang áp dụng
}

// Tương tự TalentRateHistoryEntry nhưng cho brand_platform_rates (khoá theo brand+platform).
export interface BrandPlatformRateHistoryEntry {
  id: string;
  brandId: string;
  platform: SchedulePlatform;
  ratePerHour: number;
  returnRate: number;
  commissionRate?: number;
  effectiveFrom: string;
  effectiveTo?: string;
}

// Giai đoạn B1 — SKU Showcase & Hero Product Catalog (Brand Workspace, xem
// docs/WORKSPACE_HISTORY.md). Danh sách SKU lên sóng của 1 brand, không dùng chung với module nào
// khác.
export interface BrandSku {
  id: string;
  brandId: string;
  /** Sàn của sản phẩm (0196) — hiệu suất mỗi sàn tính riêng, không cộng chung. */
  platform: "TikTok" | "Shopee";
  name: string;
  skuCode: string;
  flashPrice: number;
  originalPrice: number;
  isHero: boolean;
  pinOrder: number;
  clearanceRate: number; // % xả kho, 0-100
  status: "active" | "inactive";
  notes: string;
  createdBy?: string;
}

export interface ShiftSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  brandId?: string;
  brandName: string;
  platform: SchedulePlatform;
  studioId?: string;
  studioName: string;
  notes: string;
  status: "open" | "finalized" | "cancelled";
  sessionId?: string;
  createdBy?: string;
  templateId?: string;
  /**
   * Kế hoạch tháng đã sinh ra ca này (`shift_slots.plan_id`, có từ migration 0091 —
   * `lock_month_plan` ghi cho mọi ca nó tạo). Client bỏ quên cột này nên Nhân sự ca chỉ phân biệt
   * được `templateId` và gắn nhãn "Phát sinh" cho ca sinh từ Kế Hoạch Tháng — tức gọi thứ được lập
   * kế hoạch kỹ nhất là ca chữa cháy (lỗi E2E 28/09 #5).
   */
  planId?: string;
  /** Hạn đăng ký riêng của ca (0200 — ca bổ sung mở sau khi tháng đã đóng đăng ký). Có thì thay hạn tháng/tuần. */
  signupDeadline?: string;
  /**
   * 0207 — thẻ "No Asst": ca chủ ý không có trợ live (OPS giao ca). Công bố chép từ nháp sang ca; ca đã công bố đọc từ đây
   * (live_sessions_secure là view, không thêm cột). Chưa chạy 0207 ⇒ luôn undefined.
   */
  noAssistant?: boolean;
  /**
   * 0207 — ca MỞ đã có người nháp nhưng còn thiếu đúng vai này. Talent không đọc được bảng nháp nên cột này lộ riêng vai thiếu
   * (không lộ tên người) để hiện thẻ "Cần host / Cần trợ live". Trống = không có vai nào thiếu rõ ràng.
   */
  openNeed?: "host" | "co_host";
}

export interface ShiftRegistration {
  id: string;
  slotId: string;
  talentId: string;
  registeredAt: string;
}

export interface TikTokConnectionStatus {
  configured: boolean;
  connected: boolean;
  shopId?: string | null;
  shopName?: string | null;
  scope?: string | null;
  accessTokenExpiresAt?: string | null;
  updatedAt?: string | null;
}

export interface TikTokWebhookEvent {
  id: string;
  eventType: string;
  shopId: string;
  payload: Record<string, unknown>;
  sessionId?: string | null;
  receivedAt: string;
}

export interface AiAgentPrompt {
  agentKey: string;
  name: string;
  description: string;
  category: string;
  systemPrompt: string;
  defaultPrompt: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

// Giai đoạn C3 — Scheme (khuyến mãi/khung giờ vàng) tích hợp vào Lịch Vận Hành. Áp dụng
// theo khoảng ngày — hiển thị badge trên ô ngày Calendar. `brandId` = null/undefined: scheme
// áp dụng toàn agency (dùng ở LiveCalendar); có giá trị: scheme riêng của 1 brand, quản lý
// trực tiếp trong Brand Workspace Calendar (bảng scheme theo hạng mục × ngày trong tuần).
// `category` tự do (vd "Voucher scheme", "Combo Deal", "Free Gift") — không enum vì hạng mục
// vận hành thay đổi liên tục, không cố định theo code.
export interface PromoScheme {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  brandId?: string | null;
  category: string;
  createdAt?: string;
}

// Thông báo trong app (migration 0083). Sinh bằng trigger trên live_sessions, người nhận chỉ
// đọc + đánh dấu đã đọc. Đặt tên AppNotification để không đụng `Notification` của DOM.
export type AppNotificationKind =
  | "shift_assigned"
  | "shift_unassigned"
  | "shift_time_changed"
  | "shift_cancelled"
  | "report_reconciled"
  | "shift_open"              // 0116/Đ9 — có ca đang mở chờ đăng ký (ca phát sinh, hoặc tổng cả tháng)
  | "shift_dropout_request"   // 0116/Đ7 — talent báo không đi được ca đã chốt; gửi cho OPS
  | "handover_due"            // 0144 — hết ca 15 phút chưa giao ca (gửi trợ live, ca không trợ thì OPS)
  | "roster_published"        // 0176 — trainer công bố lịch tuần: một tin tóm tắt ca của người nhận
  | "signup_open"             // 0176 — trainer mở đăng ký tuần, kèm hạn chót
  | "swap_request"            // 0212 — có talent muốn nhường/đổi ca với bạn (chờ bạn đồng ý)
  | "swap_peer_answer"        // 0212 — người kia đã đồng ý / không nhận yêu cầu của bạn
  | "swap_pending_ops"        // 0212 — hai bên đã đồng ý, chờ trainer/OPs duyệt
  | "swap_decided";           // 0212 — trainer/OPs đã duyệt hoặc từ chối

export interface AppNotification {
  id: string;
  kind: AppNotificationKind;
  title: string;
  body: string;
  sessionId?: string;
  brandId?: string;
  readAt?: string;
  createdAt: string;
}

// Kế Hoạch Tháng (migration 0090) — lưới ngày × ca của brand cho 1 tháng, lập trước khi mở đăng ký.
// Chốt (lock_month_plan) sinh shift_slots và ghi slotId ngược lại. Target/ca ở đây là nguồn target
// cho ca khi kế hoạch đã chốt (giai đoạn B).
export interface BrandMonthPlan {
  id: string;
  brandId: string;
  month: string; // "YYYY-MM"
  /** Sàn của kế hoạch (0140) — mỗi brand × tháng × sàn một kế hoạch, target riêng. */
  platform: SchedulePlatform;
  status: "draft" | "locked";
  defaultSlotHours: number;
  liveWindowStart: string; // "HH:MM"
  liveWindowEnd: string;
  maxSlotsPerDay: number;
  notes: string;
  blackoutDates: string[]; // ngày brand cấm live (0091)
  targetGmv: number; // target GMV tháng của kế hoạch (0094) — riêng, không đọc Report Tháng
  campRanges: PlanCampRanges; // khoảng ngày Campaign riêng (0094); thiếu khoá = lịch Campaign cố định
  /** Target chốt trước theo nhóm ngày (0161) — chỉ là nháp lập kế hoạch; thiếu khoá = nhóm đó tự chia phần còn lại. */
  groupTargets: PlanGroupTargets;
  /** KPI GMV CẢ SHOP brand giao (0122) — mọi kênh, khác targetGmv (phần live); 0 = chưa giao. Không dùng để xếp ca. */
  shopTargetGmv: number;
  /** Ngân sách Ads của tháng (0146); 0 = chưa đặt. Report Tháng tính % đã dùng. */
  adsBudget: number;
  /** Ca dự phòng (0194) — nhóm ca "sẵn sàng" ngoài lưới chính, mở dần ở các mốc kiểm nếu dự báo hụt target. Không cộng vào target tháng. */
  reserveSlots?: ReserveSlot[];
  lockedAt?: string;
  /** Brand đã bấm "xác nhận đã xem lịch" (migration 0110). Tự rớt về undefined nếu ops sửa tham số
   *  kế hoạch hoặc ca kế hoạch SAU khi brand đã xác nhận — xem trigger ở migration, đừng set tay. */
  brandConfirmedAt?: string;
}

/** Một ca dự phòng của Kế Hoạch Tháng (0194). `expectedGmv` = dự báo engine lúc lập, chỉ để xếp ưu tiên khi chọn ca mở. */
export interface ReserveSlot {
  date: string;
  startTime: string;
  endTime: string;
  expectedGmv: number;
}

export type PlanGroupTargets = Partial<Record<"dday" | "midmonth" | "payday" | "daily", number>>;

export type PlanCampRanges = Partial<Record<"dday" | "midmonth" | "payday", { start: string; end: string }>>;

// Lịch sự kiện dùng chung (0091): ngày lễ VN, mega sale nền tảng, sự kiện — engine gợi ý học hệ số.
export interface CalendarEventRow {
  id: string;
  date: string;
  kind: "holiday" | "mega_sale" | "event";
  label: string;
}

// Ca tăng cường (0165): ca OP mở thêm sau khi kế hoạch đã chốt. Target đề xuất từ engine, KHÔNG cộng vào target tháng / run-rate.
export interface BoostSlot {
  id: string;
  planId: string;
  shiftSlotId?: string;
  date: string;
  startTime: string;
  endTime: string;
  targetGmv: number;
  expectedGmv: number;
  /** true = chưa có target đề xuất, chờ client điền. */
  targetPending: boolean;
}

export interface BrandMonthPlanSlot {
  id: string;
  planId: string;
  date: string;
  startTime: string;
  endTime: string;
  targetGmv: number;
  expectedGmv: number; // dự báo engine lúc lưu (0092); 0 = không qua engine
  slotId?: string;
  note: string;
}
