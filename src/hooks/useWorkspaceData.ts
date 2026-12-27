import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  AiAgentPrompt,
  AuditLogEntry,
  Brand,
  BrandMonthlyReport as BrandMonthlyReportRow,
  BrandPlatformRate,
  BrandPlatformRateHistoryEntry,
  BrandSku,
  BrandStudio,
  BrandChannel,
  Equipment,
  LiveSession,
  PromoScheme,
  RolePermissionsMap,
  SessionFinance,
  ShiftRegistration,
  ShiftSlot,
  Studio,
  SystemUser,
  Talent,
  TalentRateHistoryEntry,
  TikTokConnectionStatus,
  TikTokWebhookEvent,
  UserRole
} from "../types";
import { fetchTalents } from "../lib/db/talents";
import { fetchStudios } from "../lib/db/studios";
import { fetchEquipments } from "../lib/db/equipments";
import { completePastSessions, fetchBrandMonthSessions, markSessionsUnapplied, openSessions, refreshSessions, setSessionScope, setSessionViewer, talentSessionWindowStart, __resetSessionStore } from "../lib/db/sessions";
import { fetchBrands } from "../lib/db/brands";
import { fetchUsers } from "../lib/db/users";
import { fetchAuditLogs } from "../lib/db/auditLogs";
import { fetchRolePermissions } from "../lib/db/rolePermissions";
import { fetchSessionFinances } from "../lib/db/finance";
import { fetchTikTokStatus, fetchTikTokWebhookEvents } from "../lib/db/tiktokIntegration";
import { fetchAiAgentPrompts } from "../lib/db/aiAgentPrompts";
import { fetchBrandPlatformRates } from "../lib/db/brandPlatformRates";
import { fetchBrandStudios } from "../lib/db/brandStudios";
import { fetchBrandChannels } from "../lib/db/brandChannels";
import { fetchTalentBrandRoles } from "../lib/db/talentBrandRoles";
import type { TalentBrandRole } from "../lib/roster/talentBrandRoles";
import { fetchMonthFeeInputs, fetchTalentRules, fetchTermsPeriods } from "../lib/db/brandTerms";
import type { BrandTalentRule, MonthFeeInputs, TermsPeriod } from "../lib/commercial/terms";
import { fetchShiftSlots, fetchTalentShiftSlots, fetchTalentSlotSessionLinks, __resetShiftSlotStore } from "../lib/db/shiftSlots";
import { getTodayDate } from "../lib/dateUtils";
import { fetchShiftRegistrations, registrationWindowStart, __resetShiftRegistrationStore } from "../lib/db/shiftRegistrations";
import { fetchTalentRateHistory } from "../lib/db/talentRateHistory";
import { fetchBrandPlatformRateHistory } from "../lib/db/brandPlatformRateHistory";
import { fetchBrandSkus } from "../lib/db/brandSkus";
import { fetchPromoSchemes } from "../lib/db/promoSchemes";
import { fetchAllMonthlyReports } from "../lib/db/monthlyReports";
import { fetchBoostTargets, fetchLockedPlanTargets, fetchTalentShiftTargets } from "../lib/db/monthPlans";
import { fetchEngineParams } from "../lib/db/engineParams";
import { DEFAULT_ENGINE_PARAMS, EngineParams } from "../lib/scheduling/engineParams";
import { applyAllocatedTargets } from "../lib/performance/targetAllocation";
import { withEffectiveStatus } from "../lib/sessionStatus";
import { errorMessage } from "../lib/errorMessage";

// Toàn bộ dữ liệu nghiệp vụ của workspace: state, các đợt nạp, và hai giá trị dẫn xuất bám sát chúng
// (`sessions` đã áp trạng thái theo giờ + target, `planTargetsBySessionId`). Tách khỏi App.tsx
// 2026-10-01 — App.tsx khi đó 2.646 dòng và hơn 500 dòng đầu chỉ là khai state + useEffect nạp dữ
// liệu, khiến phần thật sự của màn hình (handler + JSX) bị đẩy xuống quá tầm đọc.
//
// KHÔNG đổi hành vi khi tách: thứ tự khai báo, dep của từng effect, và cờ `*LoadedFor`/`*LoadedRef`
// giữ nguyên từng dòng. Vì sao từng dep lại như vậy thì đọc chú thích ngay tại chỗ — nhất là luật
// "khoá theo `authUserId` chứ không theo object `session`" và nhóm `TABS_NEED_*`.

// Dữ liệu chỉ vài màn đọc tới thì nạp khi MỞ màn đó, không nạp lúc đăng nhập. Đo 2026-10-01 trên bản
// build thật (role admin): đăng nhập bắn 44 request, trong đó 5 request dưới đây phục vụ đúng 3 tab mà
// phần lớn phiên làm việc không mở tới. Nạp MỘT LẦN cho mỗi người dùng — mở lại tab không gọi lại; các
// handler sửa dữ liệu vẫn tự gọi `fetchUsers()` lại như cũ nên danh sách không bị cũ.
const TABS_NEED_USERS = new Set(["user_settings", "crm"]);
const TABS_NEED_AUDIT_LOGS = new Set(["user_settings"]);
const TABS_NEED_TIKTOK = new Set(["tiktok_api"]);
const TABS_NEED_AI_PROMPTS = new Set(["ai_training"]);
// Danh mục SKU (egress 22/11): 1.747 dòng = 0,8 MB, trước đây mọi role (talent cũng vậy) tải lúc mở app mà chỉ 2 tab brand đọc.
export const TABS_NEED_BRAND_SKUS = new Set(["brand_skus", "brand_live_basket"]);

// Màn có thể sửa report tháng / kế hoạch tháng. Rời một trong các màn này mới cần nạp lại
// `brand_monthly_reports`; trước đây nạp lại ở MỌI lần đổi tab (18 tab agency + 10 tab brand).
const TABS_MAY_CHANGE_REPORTS = new Set([
  "brand_monthly_report",
  "brand_next_month_plan",
  "month_plan"
]);

export interface WorkspaceDataInput {
  session: Session | null;
  currentRole: UserRole;
  isOpsRole: boolean;
  activeTab: string;
  /** Phạm vi đăng ký ca cần tải — xem effect đăng ký ca. */
  registrationScope: string | null;
}

export function useWorkspaceData({ session, currentRole, isOpsRole, activeTab, registrationScope }: WorkspaceDataInput) {
  // Role Permissions Matrix — real data from Supabase `role_permissions` (Phase 6), no mock/localStorage fallback
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsMap>({} as RolePermissionsMap);
  const [phase6Loading, setPhase6Loading] = useState(true);
  const [phase6Error, setPhase6Error] = useState<string | null>(null);

  // Session Finance (P&L per completed session) — real data from Supabase `session_finance` (Phase 7), no mock fallback
  const [financeRecords, setFinanceRecords] = useState<SessionFinance[]>([]);
  const [phase7Error, setPhase7Error] = useState<string | null>(null);

  // TikTok Shop Partner API connection status + webhook log (Phase 9), no mock fallback
  const [tiktokStatus, setTiktokStatus] = useState<TikTokConnectionStatus | null>(null);
  const [tiktokStatusLoading, setTiktokStatusLoading] = useState(true);
  const [tiktokStatusError, setTiktokStatusError] = useState<string | null>(null);
  const [tiktokWebhookEvents, setTiktokWebhookEvents] = useState<TikTokWebhookEvent[]>([]);

  // AI Training Center prompts — real data from Supabase `ai_agent_prompts` (Giai đoạn 13),
  // admin-only (RLS blocks read/write for every other role, incl. ceo). Only fetched for
  // an admin session so non-admin users never see a 403 flash for a tab they can't reach.
  const [aiAgentPrompts, setAiAgentPrompts] = useState<AiAgentPrompt[]>([]);
  const [aiAgentPromptsLoading, setAiAgentPromptsLoading] = useState(true);
  const [aiAgentPromptsError, setAiAgentPromptsError] = useState<string | null>(null);

  // Audit Logs — real data from Supabase (Phase 5), no mock fallback
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [phase5Error, setPhase5Error] = useState<string | null>(null);

  // System Users — real data from Supabase `profiles` (Phase 4), no mock fallback
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [phase4Error, setPhase4Error] = useState<string | null>(null);

  // Talents / Studios / Equipments — real data from Supabase (Phase 1), no mock fallback
  const [talents, setTalents] = useState<Talent[]>([]);
  const [studios, setStudios] = useState<Studio[]>([]);
  const [equipments, setEquipments] = useState<Equipment[]>([]);
  const [phase1Error, setPhase1Error] = useState<string | null>(null);

  // Live Sessions — real data from Supabase (Phase 2), no mock fallback
  const [rawSessions, setSessionsRaw] = useState<LiveSession[]>([]);
  // Mọi lần ghi ca từ màn (lưu, huỷ, giao ca…) đi qua đây để lượt nạp lại nền biết có bản mới hơn nó (xem effect nạp lại).
  const lastLocalSessionWrite = useRef(0);
  // App talent: nạp lại cặp slot → ca + target ca (gắn ở effect nạp slot bên dưới; null = không phải talent). Xem `load` của danh sách ca.
  const talentTargetRefresh = useRef<(() => void) | null>(null);
  const setSessions = useCallback<React.Dispatch<React.SetStateAction<LiveSession[]>>>((v) => {
    lastLocalSessionWrite.current = Date.now();
    setSessionsRaw(v);
  }, []);
  // Target GMV từng ca phân bổ TỪ TRÊN XUỐNG theo kế hoạch tháng của brand (user chốt 2026-09-18,
  // xem lib/performance/targetAllocation.ts) — ghi đè `targetGmv` lưu trong DB (vốn là GMV trung
  // bình của host, sai bản chất) ở đúng MỘT chỗ này, mọi màn hình bên dưới nhận `sessions` đã
  // đúng. Tháng/brand chưa có kế hoạch thì giữ số DB.
  const [monthlyReports, setMonthlyReports] = useState<Map<string, BrandMonthlyReportRow>>(new Map());
  // Target/ca từ Kế Hoạch Tháng đã chốt (0090): khoá shift_slot id → nối qua shift_slots.session_id
  // thành khoá session id cho applyAllocatedTargets. Nạp cùng lúc với shift_slots, nạp lại sau mỗi chốt.
  // (khai báo sớm hơn nhóm state Giai đoạn 14 vì useMemo ngay dưới đọc nó)
  const [shiftSlots, setShiftSlots] = useState<ShiftSlot[]>([]);
  const [planTargetsBySlotId, setPlanTargetsBySlotId] = useState<Map<string, number>>(new Map());
  // "brandId|YYYY-MM" → tổng target đã chốt của tháng (Đ5). Nguồn sự thật cho câu hỏi "tháng này
  // cam kết bao nhiêu", KHÔNG cộng ngược từ targetGmv của các ca đang tồn tại — ca kế hoạch chưa
  // chốt người thì chưa có live_session, cộng ngược sẽ ra thiếu.
  const [planMonthTotals, setPlanMonthTotals] = useState<Map<string, number>>(new Map());
  const [planSlotTargets, setPlanSlotTargets] = useState<Map<string, { date: string; target: number }[]>>(new Map());
  // shift_slot id → target đề xuất của ca tăng cường (0165/0186). Đổ xuống ca để hiện, KHÔNG cộng vào target tháng (planTargetOf).
  const [boostTargetsBySlotId, setBoostTargetsBySlotId] = useState<Map<string, number>>(new Map());
  // Tham số engine Kế Hoạch Tháng (0095) — nạp cùng Phase 14; lỗi thì dùng mặc định, không chặn app.
  const [engineParams, setEngineParams] = useState<EngineParams>(DEFAULT_ENGINE_PARAMS);
  const [engineParamsUpdatedAt, setEngineParamsUpdatedAt] = useState<string | null>(null);
  const [engineParamsError, setEngineParamsError] = useState<string | null>(null);
  const [engineParamsLoading, setEngineParamsLoading] = useState(false);
  // Slot → ca thật (để gắn target kế hoạch / tăng cường). Role đủ dữ liệu: suy từ danh sách slot. Talent (egress 22/11) chỉ có ca
  // mở trong `shiftSlots` nên nạp riêng bảng cặp này (fetchTalentShiftSlots).
  const [talentSessionBySlot, setTalentSessionBySlot] = useState<Map<string, string> | null>(null);
  const sessionBySlot = useMemo(() => {
    if (talentSessionBySlot) return talentSessionBySlot;
    const out = new Map<string, string>();
    for (const sl of shiftSlots) if (sl.sessionId) out.set(sl.id, sl.sessionId);
    return out;
  }, [talentSessionBySlot, shiftSlots]);
  // Target ca của app talent (0240, RPC talent_shift_targets): RLS chặn talent đọc hai bảng target ⇒ hai fetch chung trả rỗng.
  // Giữ state RIÊNG để fetch rỗng đó (về sau hoặc trước) không ghi đè. null = không phải talent / DB chưa chạy 0240.
  const [talentTargets, setTalentTargets] = useState<{ plan: Map<string, number>; boost: Map<string, number> } | null>(null);
  const planTargetSource = talentTargets?.plan ?? planTargetsBySlotId;
  const planTargetsBySessionId = useMemo(() => {
    const out = new Map<string, number>();
    if (planTargetSource.size === 0) return out;
    for (const [slotId, sessionId] of sessionBySlot) {
      if (planTargetSource.has(slotId)) out.set(sessionId, planTargetSource.get(slotId)!);
    }
    return out;
  }, [planTargetSource, sessionBySlot]);
  // Ca tăng cường sinh ở DB (trigger 0165, target tạm 0186) mỗi khi có ca mới / dời giờ — đường tạo ca thì nhiều (Lịch & Studio,
  // Điều Phối, Bảng Vận Hành, RPC mở khung) nên nạp lại theo chữ ký danh sách ca thay vì vá từng chỗ. Bảng nhỏ (vài dòng/tháng).
  const boostSlotSig = useMemo(() => shiftSlots.map((sl) => `${sl.id}${sl.date}${sl.startTime}${sl.endTime}${sl.status}`).join("|"), [shiftSlots]);
  const boostTargetSource = talentTargets?.boost ?? boostTargetsBySlotId;
  const boostTargetsBySessionId = useMemo(() => {
    const out = new Map<string, number>();
    if (boostTargetSource.size === 0) return out;
    for (const [slotId, sessionId] of sessionBySlot) {
      if (boostTargetSource.has(slotId)) out.set(sessionId, boostTargetSource.get(slotId)!);
    }
    return out;
  }, [boostTargetSource, sessionBySlot]);
  // Trạng thái hiển thị theo giờ thật (0096): tick mỗi phút để "Đang live"/"Đã xong" tự đổi khi mở lâu.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const sessions = useMemo(
    () => applyAllocatedTargets(withEffectiveStatus(rawSessions, nowMs), planTargetsBySessionId, planMonthTotals, boostTargetsBySessionId),
    [rawSessions, nowMs, planTargetsBySessionId, planMonthTotals, boostTargetsBySessionId]
  );
  // Kế hoạch tháng được sửa ở Report Tháng (Tab 05) mà App không nhận callback — nạp lại mỗi khi
  // đổi tab là đủ, bảng nhỏ và target chỉ cần đúng khi người dùng nhìn sang màn khác.
  const prevTabRef = useRef<string | null>(null);
  useEffect(() => {
    const leaving = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (!session) return;
    // Chỉ nạp lại khi vừa RỜI một màn có thể đã sửa report/kế hoạch. Trước đây mọi lần đổi tab đều
    // gọi lại `brand_monthly_reports` — 28 tab, phần lớn không đụng gì tới report.
    if (leaving === null || !TABS_MAY_CHANGE_REPORTS.has(leaving)) return;
    fetchAllMonthlyReports().then(setMonthlyReports).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const [sessionsError, setSessionsError] = useState<string | null>(null);

  // Brands — real data from Supabase (Phase 3), no mock fallback
  const [brands, setBrands] = useState<Brand[]>([]);
  // Brand nạp ở effect riêng, không cùng đợt talent/studio/thiết bị — hai đợt về lệch nhau, đừng lấy đợt kia làm cờ.
  const [brandsLoaded, setBrandsLoaded] = useState(false);
  const [phase3Error, setPhase3Error] = useState<string | null>(null);

  // Đăng ký & Chốt Lịch Host — real data from Supabase `brand_platform_rates`/`shift_slots`/
  // `session_availability` (Giai đoạn 14a), no mock fallback.
  const [brandPlatformRates, setBrandPlatformRates] = useState<BrandPlatformRate[]>([]);
  // Phòng live mặc định brand × nền tảng (0098) — chốt kế hoạch ghi vào ca, form mở ca chọn sẵn.
  const [brandStudios, setBrandStudios] = useState<BrandStudio[]>([]);
  // Kênh brand × sàn (0149). null = DB chưa có bảng (0149 chưa chạy) ⇒ App tự suy kênh như cũ.
  const [brandChannels, setBrandChannels] = useState<BrandChannel[] | null>(null);
  // Điều khoản hợp tác (0191). termsAvailable=false ⇒ DB chưa có bảng, mọi nơi tính tiền quay về billingModel + đơn giá cũ.
  const [termsPeriods, setTermsPeriods] = useState<TermsPeriod[]>([]);
  const [termsAvailable, setTermsAvailable] = useState(true);
  const [monthFeeInputs, setMonthFeeInputs] = useState<MonthFeeInputs[]>([]);
  const [talentRules, setTalentRules] = useState<BrandTalentRule[]>([]);
  const [talentBrandRoles, setTalentBrandRoles] = useState<TalentBrandRole[]>([]);
  const [shiftRegistrations, setShiftRegistrations] = useState<ShiftRegistration[]>([]);
  const [phase14Error, setPhase14Error] = useState<string | null>(null);


  // Rate Card Versioning (Giai đoạn 19) — lịch sử rate theo thời gian, ghi tự động bởi DB
  // trigger (migration 0018). Chỉ đọc, dùng để tra rate đúng tại ngày của session cũ ở
  // P&L / Kế Toán thay vì đọc giá trị hiện tại của talents/brandPlatformRates.
  const [talentRateHistory, setTalentRateHistory] = useState<TalentRateHistoryEntry[]>([]);
  const [brandPlatformRateHistory, setBrandPlatformRateHistory] = useState<BrandPlatformRateHistoryEntry[]>([]);
  const [phase19Error, setPhase19Error] = useState<string | null>(null);

  // Giai đoạn B1 — SKU Showcase & Hero Product Catalog (Brand Workspace, xem
  // docs/WORKSPACE_HISTORY.md). Fetch 1 lần ở agency-level, mỗi Brand Workspace
  // tự filter theo brandId.
  const [brandSkus, setBrandSkus] = useState<BrandSku[]>([]);
  // Đã nạp danh mục SKU cho user nào — App giữ 2 tab SKU ở khung chờ tới khi về (không chớp "Chưa có sản phẩm").
  const [brandSkusLoadedFor, setBrandSkusLoadedFor] = useState<string | null>(null);
  const [phaseB1Error, setPhaseB1Error] = useState<string | null>(null);
  // Giai đoạn C3 — Chương trình khuyến mãi tích hợp Calendar. Áp dụng theo khoảng ngày, agency-wide.
  const [promoSchemes, setPromoSchemes] = useState<PromoScheme[]>([]);
  const [phaseC3Error, setPhaseC3Error] = useState<string | null>(null);

  // Giai đoạn C4 — Price List Import (SKU pricing theo platform, Brand Workspace).


  // 2026-09-24 (#5 ESLint): mọi effect nạp dữ liệu dưới đây khoá theo ID người đăng nhập, KHÔNG theo
  // object `session`. Supabase làm mới access token mỗi ~1h và trả về một object session MỚI với cùng
  // user id — dep theo cả object là bật lại đúng vòng refetch toàn bộ ~13 cụm dữ liệu mỗi giờ mà đợt
  // audit Phần 1 vừa dập. Trước đây thân effect guard bằng `if (!session)` nên `exhaustive-deps` đòi
  // thêm `session` vào dep (12 lỗi); guard bằng chính `authUserId` thì rule hết đòi mà hành vi y nguyên
  // — `authUserId` truthy đúng khi và chỉ khi có session kèm user.
  const authUserId = session?.user?.id;
  // App talent: ca cũ của brand đang lọc (ngoài cửa sổ 7 ngày của setSessionScope), tải theo brand × tháng khi lịch cần. Để RIÊNG khỏi
  // `sessions`: các màn khác của talent (thu nhập, ca của tôi) không dùng ca cũ của người khác.
  const [talentPastRaw, setTalentPastRaw] = useState<ReadonlyMap<string, LiveSession[]>>(new Map());
  const talentPastAsked = useRef(new Map<string, Promise<void>>());
  const loadTalentPast = useCallback(
    (brandId: string, month: string): Promise<void> => {
      const windowStart = talentSessionWindowStart(getTodayDate());
      if (currentRole !== "talent" || `${month}-01` >= windowStart) return Promise.resolve();
      const key = `${authUserId}|${brandId}|${month}`;
      const asked = talentPastAsked.current.get(key);
      if (asked) return asked;
      const p = fetchBrandMonthSessions(brandId, month, windowStart).then(
        (list) => setTalentPastRaw((cur) => new Map(cur).set(key, list)),
        (err) => {
          talentPastAsked.current.delete(key); // lỗi mạng ⇒ lần sau được thử lại
          throw err;
        }
      );
      talentPastAsked.current.set(key, p);
      return p;
    },
    [authUserId, currentRole]
  );
  const talentPastSessions = useMemo(
    () => applyAllocatedTargets([...talentPastRaw].filter(([k]) => k.startsWith(`${authUserId}|`)).flatMap(([, l]) => l), planTargetsBySessionId, planMonthTotals, boostTargetsBySessionId),
    [talentPastRaw, authUserId, planTargetsBySessionId, planMonthTotals, boostTargetsBySessionId]
  );
  // Nạp target ca tăng cường theo `boostSlotSig` (khai báo ở trên, cạnh `boostTargetsBySessionId`).
  useEffect(() => {
    if (!authUserId || !boostSlotSig) return;
    let cancelled = false;
    fetchBoostTargets()
      .then((m) => { if (!cancelled) setBoostTargetsBySlotId(m); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authUserId, boostSlotSig]);

  // Đã nạp xong lần đầu cho user nào (audit UX 2026-09-29, Đợt 0 #1). Trước đây state bắt đầu bằng
  // [] / Map rỗng mà không có cờ ⇒ 1–3 s đầu mọi màn hiện "0 ca", "Chưa có ca nào có số" (Talent Pool
  // 2,9 s), "Chưa có dòng" (Điều Phối Phát Hành 1,8 s) như thể mất dữ liệu. Lưu theo user id thay vì
  // boolean để đăng nhập tài khoản khác tự về "chưa nạp" mà không cần setState trong effect.
  const [talentsLoadedFor, setTalentsLoadedFor] = useState<string | null>(null);
  const [sessionsLoadedFor, setSessionsLoadedFor] = useState<string | null>(null);
  const [reportsLoadedFor, setReportsLoadedFor] = useState<string | null>(null);
  // Kênh brand × sàn nạp RIÊNG (bảng nhỏ), không nằm chung đợt đăng ký ca/kế hoạch tháng vốn chậm nhất — màn chỉ cần
  // biết "brand chạy sàn nào" (Dữ Liệu Gốc, Nhập Ads) không phải chờ cả đợt đó.
  const [channelsLoadedFor, setChannelsLoadedFor] = useState<string | null>(null);
  // Đủ để vẽ màn KHÔNG đọc ca/talent/report (lib/appNav.ts TABS_NEEDING_SHELL_ONLY): đã biết brand và kênh để chọn sàn.
  const shellDataReady = !!authUserId && brandsLoaded && channelsLoadedFor === authUserId;
  const coreDataReady =
    !!authUserId &&
    talentsLoadedFor === authUserId &&
    sessionsLoadedFor === authUserId &&
    reportsLoadedFor === authUserId;

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    Promise.all([fetchTalents(), fetchStudios(), fetchEquipments()])
      .then(([t, s, e]) => {
        if (cancelled) return;
        setTalents(t);
        setStudios(s);
        setEquipments(e);
        setPhase1Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase1Error(err.message ?? "Không tải được dữ liệu talent/phòng live/thiết bị — thử tải lại trang.");
      })
      .finally(() => {
        if (!cancelled) setTalentsLoadedFor(authUserId);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  // Phạm vi danh sách ca (egress 22/11): chờ hồ sơ — talent = mọi ca từ hôm nay − 7 ngày + mọi ca của mình (sessions.ts
  // setSessionScope); role khác = mọi ca. Khoá theo chuỗi để effect chỉ chạy lại khi phạm vi thật sự đổi.
  // `currentRole` là "talent" tạm khi chưa có hồ sơ ⇒ chỉ lấy khi đã có, để effect dưới không chạy hai lần lúc mở app.
  const viewerRole = registrationScope === null ? null : currentRole;
  const sessionScopeKey = registrationScope === null ? null : registrationScope === "all" ? "all" : `talent:${registrationScope}`;
  useEffect(() => {
    if (!authUserId || sessionScopeKey === null || viewerRole === null) return;
    let cancelled = false;
    fetchAllMonthlyReports()
      .then((m) => { if (!cancelled) setMonthlyReports(m); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setReportsLoadedFor(authUserId); });
    // Nạp ca NGAY, song song với RPC đóng ca đã qua giờ (0096) — trước đây chờ RPC xong mới nạp, cộng
    // dồn hai lượt mạng vào thời gian màn trống. Hiển thị không phụ thuộc RPC: withEffectiveStatus đã
    // suy "Đã xong" theo giờ. RPC có đóng ca nào (n > 0) thì nạp lại để khớp DB. `seq` chặn lượt nạp
    // cũ về sau ghi đè lượt mới.
    let latestApplied = 0;
    // `full` = mở app (bản trên máy + phần đã đổi, không có thì tải trọn — openSessions); còn lại = làm mới theo phần đã đổi (0214, xem refreshSessions) — null là không gì đổi.
    __resetSessionStore(); // người dùng khác đăng nhập ⇒ kho thô của người trước không dùng lại
    setSessionScope(sessionScopeKey === "all" ? null : { talentId: sessionScopeKey.slice("talent:".length), from: talentSessionWindowStart(getTodayDate()) });
    setSessionViewer({ userId: authUserId, role: viewerRole });
    const load = (seq: number, full = false) => {
      const startedAt = Date.now();
      return (full ? openSessions() : refreshSessions()).then((s) => {
        if (s === null) return;
        if (cancelled || seq < latestApplied) return;
        // Một màn vừa ghi ca SAU lúc lượt nạp này bắt đầu ⇒ bản trong tay mới hơn, bỏ lượt này (lượt sau sẽ khớp).
        if (seq > 2 && lastLocalSessionWrite.current > startedAt) {
          markSessionsUnapplied();
          return;
        }
        latestApplied = seq;
        setSessionsRaw(s);
        setSessionsError(null);
        // App talent: cặp slot → ca và target nạp MỘT lần lúc mở app, còn danh sách ca nạp lại nền ⇒ ca vừa được công bố / chốt thêm
        // hiện ra mà thiếu target tới khi tải lại trang (user 15/12). Danh sách ca đổi thật (s !== null) ⇒ nạp lại hai thứ nhỏ này.
        if (seq > 1 && talentTargetRefresh.current) talentTargetRefresh.current();
      });
    };
    load(1, true)
      .catch((err) => {
        if (cancelled) return;
        setSessionsError(err.message ?? "Không tải được dữ liệu ca live — thử tải lại trang.");
      })
      .finally(() => { if (!cancelled) setSessionsLoadedFor(authUserId); });
    completePastSessions()
      .then((n) => (n > 0 && !cancelled ? load(2) : undefined))
      .catch(() => {});
    // Nạp lại nền (audit 15/10 B4): trước đây danh sách ca chỉ nạp lúc đăng nhập ⇒ máy để mở cả ngày không thấy ca/người máy
    // khác vừa đổi, ca đã qua giờ không tự "Đã xong". Nạp lại khi quay lại tab (cách lần trước ≥ 2 phút) và mỗi 5 phút khi
    // tab đang mở; tab ẩn thì không nạp.
    let seq = 2;
    let lastRefresh = Date.now();
    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible" || Date.now() - lastRefresh < 2 * 60_000) return;
      lastRefresh = Date.now();
      const mySeq = ++seq;
      completePastSessions()
        .catch(() => 0)
        .then(() => load(mySeq))
        .catch(() => {});
    };
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [authUserId, sessionScopeKey, viewerRole]);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    fetchBrands()
      .then((b) => {
        if (cancelled) return;
        setBrands(b);
        setPhase3Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase3Error(err.message ?? "Không tải được dữ liệu Brand — thử tải lại trang.");
      })
      .finally(() => {
        if (!cancelled) setBrandsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  // Chỉ 2 màn đọc danh sách này — Phân Quyền & Role, CRM — cả hai đều gate ở ops (Finance gỡ 07/12).
  const usersLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUserId || !isOpsRole) return;
    if (!TABS_NEED_USERS.has(activeTab)) return;
    if (usersLoadedRef.current === authUserId) return;
    usersLoadedRef.current = authUserId;
    let cancelled = false;
    fetchUsers()
      .then((u) => {
        if (cancelled) return;
        setUsers(u);
        setPhase4Error(null);
      })
      .catch((err) => {
        usersLoadedRef.current = null; // hỏng thì mở khoá để lần mở tab sau thử lại
        if (cancelled) return;
        setPhase4Error(err.message ?? "Không tải được danh sách tài khoản người dùng — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, isOpsRole, activeTab]);

  // `audit_logs` khoá ở ceo/operations/admin (0105) — chỉ nạp khi mở Phân Quyền & Role.
  const auditLogsLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUserId || !isOpsRole) return;
    if (!TABS_NEED_AUDIT_LOGS.has(activeTab)) return;
    if (auditLogsLoadedRef.current === authUserId) return;
    auditLogsLoadedRef.current = authUserId;
    let cancelled = false;
    fetchAuditLogs()
      .then((a) => {
        if (cancelled) return;
        setAuditLogs(a);
        setPhase5Error(null);
      })
      .catch((err) => {
        auditLogsLoadedRef.current = null;
        if (cancelled) return;
        setPhase5Error(err.message ?? "Không tải được nhật ký — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, isOpsRole, activeTab]);

  // Ma Trận Phân Quyền là thứ DUY NHẤT quyết định tab nào mở được, nên fetch hỏng ở đây không
  // được để người dùng kẹt: `permissionsNonce` cho nút "Thử lại" chạy lại đúng effect này mà
  // không phải F5 (F5 sẽ kéo lại cả đợt nạp của lần tải trang — đo 2026-10-02 trên bản build:
  // 24–32 request tuỳ màn; con số "54" ghi ở đây trước kia đã cũ).
  const [permissionsNonce, setPermissionsNonce] = useState(0);
  const reloadRolePermissions = React.useCallback(() => setPermissionsNonce((n) => n + 1), []);
  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    setPhase6Loading(true);
    fetchRolePermissions()
      .then((map) => {
        if (cancelled) return;
        setRolePermissions(map);
        setPhase6Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase6Error(errorMessage(err, "Không tải được quyền theo vai trò — thử tải lại trang."));
      })
      .finally(() => {
        if (!cancelled) setPhase6Loading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, permissionsNonce]);

  // Kênh brand × sàn (0149): bảng nhỏ, nạp riêng để `shellDataReady` không phải chờ đợt đăng ký ca bên dưới. Lỗi thì vẫn
  // đánh dấu đã xong (kênh rơi về suy từ dữ liệu như trước 0149) và báo cùng chỗ với đợt đó — không để màn treo ở khung chờ.
  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    fetchBrandChannels()
      .then((channels) => { if (!cancelled) setBrandChannels(channels); })
      .catch((err) => { if (!cancelled) setPhase14Error(err.message ?? "Không tải được dữ liệu kênh brand — thử tải lại trang."); })
      .finally(() => { if (!cancelled) setChannelsLoadedFor(authUserId); });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    Promise.all([fetchBrandPlatformRates(), fetchLockedPlanTargets().catch(() => ({ bySlotId: new Map<string, number>(), monthTotals: new Map<string, number>(), slotTargets: new Map<string, { date: string; target: number }[]>() })), fetchBrandStudios().catch(() => [] as BrandStudio[])])
      .then(([rates, planTargets, bStudios]) => {
        if (cancelled) return;
        setBrandPlatformRates(rates);
        setBrandStudios(bStudios);
        setPlanTargetsBySlotId(planTargets.bySlotId);
        setPlanMonthTotals(planTargets.monthTotals);
        setPlanSlotTargets(planTargets.slotTargets);
        setPhase14Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase14Error(err.message ?? "Không tải được dữ liệu đăng ký ca — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
    // KHÔNG thêm `isOpsRole` vào dep: 6 fetch trên không phụ thuộc role, mà `isOpsRole` lật false→true
    // khi hồ sơ về (`currentRole` mặc định "talent" trước đó) ⇒ cả cụm chạy LẠI lần hai. Đo 2026-10-01:
    // brand_platform_rates/shift_slots/session_availability/recurring_shift_templates/
    // brand_month_plan_slots/brand_studios đều được gọi 2 lần, cách nhau ~156 ms. Tham số engine (chỉ
    // ops dùng) đã tách xuống effect riêng bên dưới đúng vì lý do đó.
  }, [authUserId]);

  // Slot ca (egress 22/11): tải SAU khi biết hồ sơ (cùng `registrationScope`). Talent: chỉ ca mở từ hôm nay + cặp slot → ca
  // (fetchTalentShiftSlots, ~250 KB thay vì ~690 KB); role khác: trọn danh sách (Điều Phối, Kế Hoạch Tháng, lịch… cần đủ).
  const slotMode = registrationScope === null ? null : registrationScope === "all" ? "all" : "talent";
  useEffect(() => {
    if (!authUserId || slotMode === null) return;
    let cancelled = false;
    __resetShiftSlotStore(); // người khác đăng nhập ⇒ kho thô của người trước không dùng lại; nạp trọn đặt lại kho
    const load =
      slotMode === "all"
        ? fetchShiftSlots().then((slots) => ({ slots, sessionBySlot: null }))
        : fetchTalentShiftSlots(getTodayDate(), registrationScope || undefined);
    load
      .then(({ slots, sessionBySlot: links }) => {
        if (cancelled) return;
        setShiftSlots(slots);
        setTalentSessionBySlot(links);
      })
      .catch((err) => { if (!cancelled) setPhase14Error(err.message ?? "Không tải được danh sách ca chờ đăng ký — thử tải lại trang."); });
    // Talent: target ca qua RPC 0240 (cùng cửa sổ cặp slot → ca). Lỗi ⇒ thẻ không có target như trước, không chặn màn.
    if (slotMode === "talent") {
      const loadTargets = () =>
        fetchTalentShiftTargets(registrationWindowStart(getTodayDate()))
          .then((t) => { if (!cancelled) setTalentTargets(t); })
          .catch(() => {});
      loadTargets();
      // Danh sách ca đổi giữa chừng (làm mới nền 5 phút / quay lại tab): nạp lại cặp slot → ca + target, ~25 KB + ~60 KB, chỉ khi ca đổi thật.
      talentTargetRefresh.current = () => {
        fetchTalentSlotSessionLinks(getTodayDate())
          .then((links) => { if (!cancelled) setTalentSessionBySlot(links); })
          .catch(() => {});
        loadTargets();
      };
    } else talentTargetRefresh.current = null;
    return () => {
      cancelled = true;
      talentTargetRefresh.current = null;
    };
  }, [authUserId, slotMode, registrationScope]);

  // Đăng ký ca (egress 22/11): tải SAU khi biết hồ sơ — talent chỉ tải đăng ký của chính mình (app talent không dùng đăng ký người
  // khác; danh sách người đăng ký chỉ ops xem), các role khác tải đủ. `registrationScope`: null = chưa có hồ sơ (chờ), "" = talent
  // chưa gắn hồ sơ talent (không cần dòng nào), "all" = mọi đăng ký, còn lại = id talent. App chỉ vẽ màn sau khi hồ sơ về nên chờ
  // ở đây không làm chậm màn.
  useEffect(() => {
    if (!authUserId || registrationScope === null) return;
    let cancelled = false;
    __resetShiftRegistrationStore(); // người khác đăng nhập / đổi phạm vi ⇒ kho cũ không dùng lại
    (registrationScope === "" ? Promise.resolve([] as ShiftRegistration[]) : fetchShiftRegistrations(registrationScope === "all" ? undefined : registrationScope))
      .then((regs) => { if (!cancelled) setShiftRegistrations(regs); })
      .catch((err) => { if (!cancelled) setPhase14Error(err.message ?? "Không tải được dữ liệu đăng ký ca — thử tải lại trang."); });
    return () => {
      cancelled = true;
    };
  }, [authUserId, registrationScope]);

  // Tham số engine gợi ý lịch — màn Kế Hoạch Tháng / Hỗ Trợ Vận Hành / Điều Phối Lịch Live dùng. Đọc được: ceo/operations/admin
  // (0105) + trainer (0176); role khác gọi cũng chỉ nhận về rỗng.
  useEffect(() => {
    if (!authUserId || !(isOpsRole || currentRole === "trainer")) return;
    let cancelled = false;
    setEngineParamsLoading(true);
    fetchEngineParams()
      .then((r) => { if (cancelled) return; setEngineParams(r.params); setEngineParamsUpdatedAt(r.updatedAt); setEngineParamsError(null); })
      .catch((e) => { if (!cancelled) setEngineParamsError(`Không tải được tham số engine (dùng mặc định): ${errorMessage(e)}`); })
      .finally(() => { if (!cancelled) setEngineParamsLoading(false); });
    return () => {
      cancelled = true;
    };
  }, [authUserId, isOpsRole, currentRole]);

  // Điều khoản hợp tác (0191) — role agency và brand (đọc điều khoản của chính mình). Số nhập tháng + luật về người chỉ nhân viên agency.
  useEffect(() => {
    if (!authUserId || !(isOpsRole || currentRole === "trainer" || currentRole === "brand")) return;
    let cancelled = false;
    const staff = isOpsRole || currentRole === "trainer";
    Promise.all([fetchTermsPeriods(), staff ? fetchMonthFeeInputs() : Promise.resolve([]), staff ? fetchTalentRules() : Promise.resolve([]), staff ? fetchTalentBrandRoles() : Promise.resolve([])])
      .then(([periods, inputs, rules, brandRoles]) => {
        if (cancelled) return;
        setTermsAvailable(periods !== null);
        setTermsPeriods(periods ?? []);
        setMonthFeeInputs(inputs ?? []);
        setTalentRules(rules ?? []);
        setTalentBrandRoles(brandRoles ?? []);
      })
      .catch((err) => {
        if (!cancelled) setPhase19Error(`Không tải được điều khoản hợp tác (tính tiền theo cấu hình cũ): ${errorMessage(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, isOpsRole, currentRole]);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    Promise.all([fetchTalentRateHistory(), fetchBrandPlatformRateHistory()])
      .then(([talentHistory, brandHistory]) => {
        if (cancelled) return;
        setTalentRateHistory(talentHistory);
        setBrandPlatformRateHistory(brandHistory);
        setPhase19Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase19Error(err.message ?? "Không tải được Lịch Sử Rate Card — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    fetchSessionFinances()
      .then((f) => {
        if (cancelled) return;
        setFinanceRecords(f);
        setPhase7Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase7Error(err.message ?? "Không tải được dữ liệu tiền theo ca — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  // Nạp khi MỞ tab SKU/Giỏ live, một lần mỗi user (khuôn TABS_NEED_*). Handler thêm/sửa/xoá SKU tự cập nhật state như cũ.
  const brandSkusRequestedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUserId || !TABS_NEED_BRAND_SKUS.has(activeTab)) return;
    if (brandSkusRequestedRef.current === authUserId) return;
    brandSkusRequestedRef.current = authUserId;
    let cancelled = false;
    let settled = false;
    fetchBrandSkus()
      .then((skus) => {
        if (cancelled) return;
        setBrandSkus(skus);
        setPhaseB1Error(null);
      })
      .catch((err) => {
        brandSkusRequestedRef.current = null; // hỏng thì lần mở tab sau thử lại
        if (cancelled) return;
        setPhaseB1Error(err.message ?? "Không tải được danh sách sản phẩm lên live.");
      })
      .finally(() => {
        settled = true;
        if (!cancelled) setBrandSkusLoadedFor(authUserId);
      });
    return () => {
      cancelled = true;
      // Rời tab khi lượt nạp CÒN bay (kết quả sẽ bị bỏ) ⇒ mở khoá để lần mở sau nạp lại, không kẹt ở khung chờ.
      if (!settled && brandSkusRequestedRef.current === authUserId) brandSkusRequestedRef.current = null;
    };
  }, [authUserId, activeTab]);

  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    fetchPromoSchemes()
      .then((schemes) => {
        if (cancelled) return;
        setPromoSchemes(schemes);
        setPhaseC3Error(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPhaseC3Error(err.message ?? "Không tải được Chương trình khuyến mãi — thử tải lại trang.");
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  // Đi qua `/api/admin/ai-agent-prompts` của server.ts — request CHẬM NHẤT cả đợt đăng nhập
  // (đo 2026-10-01: 1.345 ms, trong khi 3 cụm dữ liệu lõi xong ở 346 ms) mà chỉ màn AI Training đọc.
  const aiPromptsLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUserId || currentRole !== "admin" || !TABS_NEED_AI_PROMPTS.has(activeTab)) {
      setAiAgentPromptsLoading(false);
      return;
    }
    if (aiPromptsLoadedRef.current === authUserId) return;
    aiPromptsLoadedRef.current = authUserId;
    let cancelled = false;
    setAiAgentPromptsLoading(true);
    fetchAiAgentPrompts()
      .then((p) => {
        if (cancelled) return;
        setAiAgentPrompts(p);
        setAiAgentPromptsError(null);
      })
      .catch((err) => {
        aiPromptsLoadedRef.current = null;
        if (cancelled) return;
        setAiAgentPromptsError(err.message ?? "Không tải được AI Training Center — thử tải lại trang.");
      })
      .finally(() => {
        if (!cancelled) setAiAgentPromptsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, currentRole, activeTab]);

  const refreshTikTokStatus = () => {
    if (!authUserId) return;
    setTiktokStatusLoading(true);
    Promise.all([fetchTikTokStatus(), fetchTikTokWebhookEvents()])
      .then(([status, events]) => {
        setTiktokStatus(status);
        setTiktokWebhookEvents(events);
        setTiktokStatusError(null);
      })
      .catch((err) => {
        setTiktokStatusError(err.message ?? "Không tải được trạng thái kết nối TikTok.");
      })
      .finally(() => setTiktokStatusLoading(false));
  };

  // `fetchTikTokStatus` đi qua `/api/tiktok/status` của server.ts và server GỌI TIẾP sang TikTok — nạp
  // lúc đăng nhập là bắt mọi role trả một lượt gọi API bên thứ ba cho màn mà chỉ ops mở tới.
  const tiktokLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUserId) return;
    if (!TABS_NEED_TIKTOK.has(activeTab)) return;
    if (tiktokLoadedRef.current === authUserId) return;
    tiktokLoadedRef.current = authUserId;
    refreshTikTokStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUserId, activeTab]);

  return {
    talentPastSessions,
    loadTalentPast,
    rolePermissions,
    setRolePermissions,
    phase6Loading,
    setPhase6Loading,
    phase6Error,
    setPhase6Error,
    financeRecords,
    phase7Error,
    setPhase7Error,
    tiktokStatus,
    setTiktokStatus,
    tiktokStatusLoading,
    setTiktokStatusLoading,
    tiktokStatusError,
    setTiktokStatusError,
    tiktokWebhookEvents,
    setTiktokWebhookEvents,
    aiAgentPrompts,
    setAiAgentPrompts,
    aiAgentPromptsLoading,
    setAiAgentPromptsLoading,
    aiAgentPromptsError,
    setAiAgentPromptsError,
    auditLogs,
    setAuditLogs,
    phase5Error,
    setPhase5Error,
    users,
    setUsers,
    phase4Error,
    setPhase4Error,
    talents,
    setTalents,
    studios,
    setStudios,
    equipments,
    setEquipments,
    phase1Error,
    setPhase1Error,
    rawSessions,
    setSessions,
    monthlyReports,
    setMonthlyReports,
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
    setEngineParamsError,
    engineParamsLoading,
    setEngineParamsLoading,
    nowMs,
    setNowMs,
    sessionsError,
    setSessionsError,
    brands,
    setBrands,
    brandsLoaded,
    setBrandsLoaded,
    phase3Error,
    setPhase3Error,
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
    setTalentRules,
    talentBrandRoles,
    setTalentBrandRoles,
    shiftRegistrations,
    setShiftRegistrations,
    phase14Error,
    setPhase14Error,
    talentRateHistory,
    setTalentRateHistory,
    brandPlatformRateHistory,
    setBrandPlatformRateHistory,
    phase19Error,
    setPhase19Error,
    brandSkus,
    setBrandSkus,
    brandSkusReady: !!authUserId && brandSkusLoadedFor === authUserId,
    phaseB1Error,
    setPhaseB1Error,
    promoSchemes,
    setPromoSchemes,
    phaseC3Error,
    setPhaseC3Error,
    talentsLoadedFor,
    setTalentsLoadedFor,
    sessionsLoadedFor,
    setSessionsLoadedFor,
    reportsLoadedFor,
    setReportsLoadedFor,
    permissionsNonce,
    setPermissionsNonce,
    authUserId,
    sessions,
    planTargetsBySessionId,
    coreDataReady,
    shellDataReady,
    reloadRolePermissions,
    refreshTikTokStatus
  };
}
