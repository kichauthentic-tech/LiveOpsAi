import React, { useState, useEffect, useMemo, useContext, useCallback, useRef } from "react";
import { addDays, visibleDayCount, windowDays } from "../lib/calendarFit";
import SearchSelect from "./ui/SearchSelect";
import { LiveSession, ShiftSlot, ShiftRegistration, Studio, Talent, Brand, PromoScheme, UserRole, BrandStudio, AuditLogEntry } from "../types";
import { planTargetOf } from "../lib/performance/targetAllocation";
import { schemesForDate } from "../lib/schemeUtils";

import { clashDescriptions, clashedSessionIds, findPersonClashes, personClash, studioClash, studioClashLabel } from "../lib/scheduling/conflicts";
import { hasSessionData } from "../lib/sessionStatus";
import { CAMPAIGN_DAY_STYLES, getCampaignDayInfo } from "../lib/campaignDays";
import { BrandLogo } from "./ui/BrandLogo";
import { getBrandTheme } from "../lib/brandTheme";

import { CampaignDayRibbon, CampaignDayBanner } from "./ui/CampaignDayRibbon";
import { isMine, myStatus } from "../lib/talent/myShifts";
import {
  SessionEventCard,
  SESSION_TONE,
  buildSessionMeta,
  buildDurationBadge,
  buildLateBadge,
  buildPctBadge,
  buildResultGmv,
  buildSlotMeta
} from "./ui/SessionEventCard";
import { PlatformLogo } from "./ui/PlatformLogo";
import { SlotDetailModal } from "./scheduling/SlotDetailModal";
import { TalentLoadTimeline } from "./scheduling/TalentLoadTimeline";
import { SessionWindow } from "./SessionWindow";
import { Calendar as CalendarIcon, Building2, User, Plus, AlertTriangle, CheckCircle2, Search, X, ChevronLeft, ChevronRight, Tag, GripVertical, SlidersHorizontal } from "lucide-react";

import { fmtDateVn, fmtVndShort } from "../lib/format";
import { PageHeader } from "./common/PageHeader";
import { useConfirm, usePrompt } from "../hooks/useConfirm";
import { useLateStarts } from "../hooks/useLateStarts";
import { SessionActionsContext } from "../lib/sessionActionsContext";
import { planScheduledChange } from "../lib/scheduling/scheduledChange";
import { talentRoleLabel } from "../lib/talentName";
import { platformsWithValue, sumByPlatform } from "../lib/platforms/perf";
import { changeReasonChoices } from "../lib/scheduling/changeReasons";
import { CalendarFeedCard } from "./talent/CalendarFeedCard";
interface LiveCalendarProps {
  sessions: LiveSession[];
  /** App talent: ca cũ của brand đang lọc, ngoài cửa sổ tải sẵn — chỉ ghép vào lịch khi đang lọc brand. */
  pastSessions?: LiveSession[];
  /** Xin tải ca cũ của brand trong tháng YYYY-MM (đã có thì trả ngay). */
  onNeedPast?: (brandId: string, month: string) => Promise<void>;
  shiftSlots?: ShiftSlot[];
  shiftRegistrations?: ShiftRegistration[];
  studios: Studio[];
  talents: Talent[];
  brands: Brand[];
  brandStudios?: BrandStudio[]; // phòng mặc định brand × nền tảng (0098) — thả ca vào phòng của sàn kia thì đổi sàn (0199)
  onUpdateSession?: (updatedSession: LiveSession) => Promise<boolean>;
  /** 0199 — thả ca vào phòng của brand ở sàn kia ⇒ đổi sàn của ca (DB tách/gắn kế hoạch tháng theo sàn). */
  onSwitchSessionPlatform?: (session: LiveSession, platform: LiveSession["platform"], studioId: string) => Promise<boolean>;
  /** Xếp người / mở ca chỉ ở Điều Phối Lịch Live (gom việc trên ca, 21/11): mở Điều Phối, có ngày + ca thì mở đúng tuần và chọn sẵn ca. */
  onOpenRoster?: (date?: string, slotId?: string) => void;
  onDeleteSlot?: (id: string) => Promise<void>;
  onRegisterSlot?: (slotId: string, talentId: string) => Promise<boolean>;
  onUnregisterSlot?: (slotId: string, talentId: string) => Promise<boolean>;
  myTalentId?: string;
  currentRole?: UserRole;
  schemes?: PromoScheme[];
  // Cửa sổ Ca Live (2026-09-21): click ca → cùng một cửa sổ với Sổ Ca / Đăng Ký & Chốt Lịch.
  onSessionsUpdated?: (sessions: LiveSession[]) => void;
  onDeleteSession?: (id: string) => Promise<void>;
  onCancelSession?: (id: string, reason: string, reopenSlot: boolean) => Promise<boolean>;
  onSetSessionExcluded?: (id: string, excluded: boolean, reason: string) => Promise<boolean>;
  onRequestDropout?: (sessionId: string, reason: string) => Promise<boolean>; // Đ7 (0116) — talent báo bận, chỉ gửi thông báo cho ops
  onLogAudit?: (entry: { action: string; details: string; category: AuditLogEntry["category"] }) => Promise<void>;
  /** Tiêu đề trang — app talent nhúng cùng lịch này vào tab "Ca của tôi" (08/11) nên đặt tên khác "Lịch & Studio". */
  title?: string;
  /** Ca mới / đổi giờ chưa bấm "Đã xem" của talent — viền vàng để dễ nhận diện trên lịch. */
  pendingAckIds?: ReadonlySet<string>;
  /** Ở chế độ talent: mặc định chỉ hiện ca của mình hay mở sẵn Toàn agency. */
  defaultOnlyMine?: boolean;
}

// Lịch Ngày (trục phòng): tối thiểu 64px mỗi giờ, mỗi làn cao LANE_H — đủ cho thẻ "gọn" 3 dòng (Host + Trợ live
// xuống dòng thì vẫn vừa); ca chồng giờ cùng phòng xếp làn riêng. Mọi thẻ cao ĐÚNG LANE_H (prop `fill`) — chỉ
// chiều rộng đổi theo thời lượng, nên ca cùng giờ luôn cùng hình dạng.
// Lịch chung mọi brand × sàn: dải Campaign theo lịch TikTok (sàn chính). Shopee chỉ khác ở Q1/2027.
const CALENDAR_PLATFORM = "TikTok" as const;
const HOUR_PX = 64;
const LANE_H = 124;
const LANE_GAP = 6;
const LANE_PAD = 8;
const EMPTY_ROW_H = 56;

// Ngày hôm nay theo giờ local, format YYYY-MM-DD
const getTodayDateString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const LiveCalendar: React.FC<LiveCalendarProps> = ({
  sessions: propSessions,
  pastSessions,
  onNeedPast,
  shiftSlots = [],
  shiftRegistrations = [],
  studios,
  talents,
  brands,
  brandStudios = [],
  onUpdateSession,
  onSwitchSessionPlatform,
  onOpenRoster,
  onDeleteSlot,
  onRegisterSlot,
  onUnregisterSlot,
  myTalentId,
  currentRole,
  schemes = [],
  onSessionsUpdated,
  onDeleteSession,
  onCancelSession,
  onSetSessionExcluded,
  onRequestDropout,
  onLogAudit,
  title = "Lịch & Studio",
  pendingAckIds,
  defaultOnlyMine = true
}) => {
  // Sync sessions with propSessions so clean test mode is respected
  const [sessions, setSessions] = useState<LiveSession[]>(propSessions);

  useEffect(() => {
    setSessions(propSessions);
  }, [propSessions]);
  // Huy hiệu "Trễ" trên thẻ ca (01/12): phút room bật trễ của ca đầu chuỗi.
  const lateStarts = useLateStarts(true, propSessions);

  // View Mode: Month, Week, Day Matrix, Talent Workload, List
  // App talent (T1, 11/10): cùng lịch, cùng thẻ ca, chỉ đọc — không kéo-thả, không mở ca, không Tải Lịch Host; mở sẵn Lịch Tuần
  // và "Của tôi" (công tắc sang Toàn agency). Talent thấy số như ops (user chốt 11/10, phương án A).
  const talentView = currentRole === "talent";
  const [viewMode, setViewMode] = useState<"month" | "week" | "day" | "talent_workload">(talentView ? "week" : "day");
  const [onlyMine, setOnlyMine] = useState(defaultOnlyMine);
  const mineBeforeBrand = useRef(true);
  // Lịch ngày theo phòng cho talent (user 02/12, đảo quyết định 08/11 "talent không cần Phòng theo giờ"): luôn hiện CẢ agency trong
  // ngày — xem phòng nào đang live ai, target bao nhiêu — ca của mình có chip "Bạn"; mở ca người khác chỉ xem kết quả (SessionWindow).
  const mineOnly = talentView && onlyMine && viewMode !== "day";
  // Lịch vừa màn (26/11, lib/calendarFit.ts): đo bề rộng thật của lưới thay vì ép min-w-[1080px] rồi bắt vuốt ngang.
  const [gridW, setGridW] = useState(0);
  const gridObserver = useRef<ResizeObserver | null>(null);
  const gridBoxRef = useCallback((el: HTMLDivElement | null) => {
    gridObserver.current?.disconnect();
    gridObserver.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setGridW(Math.round(entries[0].contentRect.width)));
    ro.observe(el);
    gridObserver.current = ro;
  }, []);
  // Ngày đầu của khung Lịch Tuần khi màn chỉ đủ chỗ < 7 ngày (null = theo ngày đang chọn).
  const [weekWinStart, setWeekWinStart] = useState<string | null>(null);
  const weekCols = visibleDayCount(gridW);
  // Đồng hồ phút cho app talent: ca đang live nhưng đoạn của riêng họ đã hết (đổi người giữa ca) phải chuyển "Đã xong" đúng giờ,
  // trong khi `sessions` giữ nguyên tham chiếu (withEffectiveStatus chỉ đổi khi cả ca đổi trạng thái).
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    if (!talentView) return;
    const t = setInterval(() => setClockMs(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [talentView]);
  // Giờ hiện trên đầu thẻ luôn là GIỜ CA THẬT (18:00–21:00) — không thu theo đoạn của talent (18:00–20:00), vì sẽ bị đọc nhầm
  // thành "ca 18–20". Đoạn của chính talent vẫn hiện ở từng dòng trong thẻ (giờ vào · tên · số giờ, xem buildSessionMeta).
  // Trạng thái (Đang live / Đã xong) vẫn theo cách nhìn của talent: đoạn của tôi đã hết thì "Đã xong" đúng giờ.
  const cardTime = (s: LiveSession) => {
    if (!talentView || !myTalentId || !isMine(s, myTalentId)) return { startTime: s.startTime, endTime: s.endTime, tone: SESSION_TONE[s.status] };
    return {
      startTime: s.startTime,
      endTime: s.endTime,
      tone: SESSION_TONE[myStatus(s, myTalentId, clockMs)]
    };
  };
  // Ca có người bị xếp trùng giờ (user chốt 06/10: một người chỉ đứng một ca tại một thời điểm) — viền đỏ trên thẻ ca.
  const clashList = useMemo(() => findPersonClashes(sessions), [sessions]);
  const clashMap = useMemo(() => clashedSessionIds(clashList), [clashList]);
  const clashWhy = useMemo(() => clashDescriptions(clashList), [clashList]);
  const clashRing = (id: string) =>
    clashMap.has(id) ? "ring-2 ring-rose-500" : pendingAckIds?.has(id) ? "ring-2 ring-amber-400" : undefined;
  // Tooltip của thẻ ca: nếu ca bị trùng người thì ghi rõ trùng với ca nào, đặt TRƯỚC câu hướng dẫn kéo thả.
  const clashTip = (id: string, base: string) => {
    const why = clashWhy.get(id);
    return why ? `⚠ Trùng lịch: ${why.join("; ")}\n${base}` : base;
  };

  // Selected Date string YYYY-MM-DD (defaults to real today's date)
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateString());

  // Selected Month Year state for Month view navigation (defaults to current month/year)
  const [currentYear, setCurrentYear] = useState<number>(() => new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(() => new Date().getMonth() + 1); // 1-indexed

  // Filters
  const [selectedStudioFilter, setSelectedStudioFilter] = useState<string>("ALL");
  const [selectedHostFilter, setSelectedHostFilter] = useState<string>("ALL");
  const [selectedBrandFilter, setSelectedBrandFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  // Điện thoại: 3 ô lọc gập sau nút "Lọc" (10/10 — mở sẵn thì 4 ô cao ~200px, lịch rơi khỏi màn đầu).
  const [showFilters, setShowFilters] = useState(false);

  // Modal State
  const [selectedSessionDetail, setSelectedSessionDetail] = useState<LiveSession | null>(null);
  const [selectedSlotDetail, setSelectedSlotDetail] = useState<ShiftSlot | null>(null);
  const canManageSlots = currentRole === "ceo" || currentRole === "admin" || currentRole === "operations" || currentRole === "trainer";
  // Kéo-thả ghi thẳng vào ca — chỉ khi có quyền VÀ có đường ghi. Trước 11/10 thiếu `onUpdateSession` thì thả vẫn báo "Đã chuyển".
  const canEdit = canManageSlots && !!onUpdateSession;
  // Mở ca lẻ: một chỗ duy nhất là Điều Phối Lịch Live (21/11) — màn này chỉ dẫn sang, không còn form mở ca riêng.

  const confirm = useConfirm();
  const prompt = usePrompt();
  const sessionActions = useContext(SessionActionsContext);
  // Kéo ca sang ngày khác = dời ca: cùng luật với Cửa sổ ca và Điều Phối (lib/scheduling/scheduledChange.ts) — ca chưa diễn ra phải ghi
  // lý do và vào nhật ký đổi lịch chung. Trước 21/11 kéo thả ghi thẳng, không lý do, không nhật ký.
  const moveToDay = async (session: LiveSession, targetDateStr: string): Promise<boolean> => {
    const next = { date: targetDateStr, startTime: session.startTime, endTime: session.endTime, studioId: session.studioId, hostId: session.hostId, coHostId: session.coHostId };
    if (planScheduledChange(session, next, getTodayDateString()).viaRoster && sessionActions.reschedule) {
      const reason = await prompt(`Lý do dời ca ${session.brandName} ${session.startTime}–${session.endTime} sang ${fmtDateVn(targetDateStr)} (host/trợ được báo)`, { choices: changeReasonChoices(false, true), placeholder: "Hoặc nhập lý do khác" });
      if (!reason?.trim()) return false;
      return sessionActions.reschedule(session, next, reason);
    }
    return onUpdateSession ? onUpdateSession({ ...session, date: targetDateStr }) : false;
  };

  // Drag and Drop State
  const [draggedSessionId, setDraggedSessionId] = useState<string | null>(null);
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [toastNotification, setToastNotification] = useState<{
    text: string;
    type: "success" | "warning";
  } | null>(null);

  const showToast = (text: string, type: "success" | "warning" = "success") => {
    setToastNotification({ text, type });
    setTimeout(() => {
      setToastNotification(null);
    }, 4500);
  };

  // Drag and Drop Handlers
  const handleDragStart = (e: React.DragEvent, session: LiveSession) => {
    e.dataTransfer.setData("text/plain", session.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggedSessionId(session.id);
  };

  const handleDragEnd = () => {
    setDraggedSessionId(null);
    setDragOverCellKey(null);
  };

  const handleDragOver = (e: React.DragEvent, cellKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverCellKey !== cellKey) {
      setDragOverCellKey(cellKey);
    }
  };

  const handleDragLeave = (e: React.DragEvent, cellKey: string) => {
    e.preventDefault();
    if (dragOverCellKey === cellKey) {
      setDragOverCellKey(null);
    }
  };

  // Q3: thả thẻ ca vào hàng phòng khác → chỉ đổi phòng, giữ nguyên giờ (giờ là cam kết với brand).
  // 0199 (05/11): phòng đích là phòng của CÙNG brand ở sàn kia ("Phòng live mặc định", brand_studios) ⇒ đổi luôn sàn của ca —
  // trước đây kéo ca Franklin Shopee xuống phòng FRANKLIN (TikTok) thì thẻ vẫn mang logo Shopee.
  const handleDropOnStudioRow = async (e: React.DragEvent, targetStudio: Studio) => {
    e.preventDefault();
    setDragOverCellKey(null);
    const sessionId = e.dataTransfer.getData("text/plain") || draggedSessionId;
    if (!sessionId) return;
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const targetPlatform = brandStudios.find((b) => b.brandId === session.brandId && b.studioId === targetStudio.id)?.platform;
    const switchPlatform = !!targetPlatform && targetPlatform !== session.platform;
    // Cùng phòng mà sàn lệch phòng (ca đã kéo sang trước khi có 0199) ⇒ thả lại tại chỗ cũng đổi được sàn.
    if (session.studioId === targetStudio.id && !switchPlatform) {
      setDraggedSessionId(null);
      return;
    }
    // Luật chung (lib/scheduling/conflicts.ts): ca chờ đăng ký còn mở cũng giữ phòng (audit 2026-09-28 mục 8).
    const conflict = studioClash(sessions, shiftSlots, { ...session, studioId: targetStudio.id }, { excludeSessionId: sessionId });
    if (conflict) {
      showToast(`Không chuyển được: Phòng ${targetStudio.name} đã có ${studioClashLabel(conflict)}.`, "warning");
      setDraggedSessionId(null);
      return;
    }
    setDraggedSessionId(null);
    if (switchPlatform && targetPlatform) {
      if (!onSwitchSessionPlatform) return;
      if (hasSessionData(session)) {
        showToast(`Không đổi sàn được: ca đã có số liệu ${session.platform}. Đổi phòng thì thả vào phòng ${session.platform} khác.`, "warning");
        return;
      }
      if (!(await confirm(
        `Phòng ${targetStudio.name} là phòng ${targetPlatform} của ${session.brandName}. Đổi ca ${session.startTime}–${session.endTime} từ ${session.platform} sang ${targetPlatform}?\n\n` +
        `Ca rời kế hoạch ${session.platform}; sang ${targetPlatform} nhận target của ca trống đúng giờ, không có thì thành ca tăng cường.`,
        { confirmLabel: `Đổi sang ${targetPlatform}` }
      ))) return;
      const ok = await onSwitchSessionPlatform(session, targetPlatform, targetStudio.id);
      if (ok) showToast(`Đã chuyển "${session.brandName}" ${session.startTime}–${session.endTime} sang ${targetStudio.name} · sàn ${targetPlatform}.`, "success");
      return;
    }
    if (!onUpdateSession) return;
    const ok = await onUpdateSession({ ...session, studioId: targetStudio.id, studioName: targetStudio.name });
    if (ok) showToast(`Đã chuyển "${session.brandName}" ${session.startTime}–${session.endTime} sang ${targetStudio.name}.`, "success");
  };

  // Kéo ca sang NGÀY khác (audit workflow 2026-10-04 #13): trước đây không kiểm gì — trùng người/phòng ở ngày
  // mới, ca đã có số, thả vào ngày đã qua đều lọt. Dùng cùng luật trùng với form Sửa ca (lib/scheduling/conflicts).
  const blockedMove = (session: LiveSession, targetDateStr: string): string | null => {
    if (session.status === "Cancelled") return "Ca đã huỷ — không dời được.";
    if (hasSessionData(session)) return "Ca đã có số liệu — không dời ngày được (ranh giới snapshot/đối soát tính theo giờ ca).";
    if (targetDateStr < getTodayDateString()) return "Không kéo ca vào ngày đã qua — ca sẽ thành \"đã xong\" mà không có số liệu.";
    const want = { ...session, date: targetDateStr };
    const st = studioClash(sessions, shiftSlots, want, { excludeSessionId: session.id });
    if (st) return `Phòng ${session.studioName || ""} ngày ${targetDateStr} đã có ${studioClashLabel(st)}.`;
    for (const [id, role] of [[session.hostId, "Host"], [session.coHostId, "Trợ live"]] as const) {
      const c = personClash(sessions, want, id || undefined, session.id);
      if (c) return `${role} ${role === "Host" ? session.hostName : session.coHostName} đã có ca ${c.brandName} ${c.startTime}–${c.endTime} ngày ${targetDateStr}.`;
    }
    return null;
  };

  const handleDropOnWeekDay = async (e: React.DragEvent, targetDateStr: string) => {
    e.preventDefault();
    setDragOverCellKey(null);
    const sessionId = e.dataTransfer.getData("text/plain") || draggedSessionId;
    if (!sessionId) return;

    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;

    if (session.date === targetDateStr) {
      setDraggedSessionId(null);
      return;
    }

    const blocked = blockedMove(session, targetDateStr);
    if (blocked) {
      showToast(`Không chuyển được: ${blocked}`, "warning");
      setDraggedSessionId(null);
      return;
    }
    setDraggedSessionId(null);
    const ok = await moveToDay(session, targetDateStr);
    if (ok) {
      showToast(
        `Đã chuyển phiên live "${session.brandName}" sang ngày ${targetDateStr}!`,
        "success"
      );
    }
  };

  const handleDropOnMonthDay = async (e: React.DragEvent, targetDateStr: string) => {
    e.preventDefault();
    setDragOverCellKey(null);
    const sessionId = e.dataTransfer.getData("text/plain") || draggedSessionId;
    if (!sessionId) return;

    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;

    if (session.date === targetDateStr) {
      setDraggedSessionId(null);
      return;
    }

    const blocked = blockedMove(session, targetDateStr);
    if (blocked) {
      showToast(`Không chuyển được: ${blocked}`, "warning");
      setDraggedSessionId(null);
      return;
    }
    setDraggedSessionId(null);
    const ok = await moveToDay(session, targetDateStr);
    if (ok) {
      showToast(
        `Đã chuyển phiên live "${session.brandName}" sang ngày ${targetDateStr}!`,
        "success"
      );
    }
  };

  // Helper Date Parsing & Formatters
  const formatDateString = (year: number, month: number, day: number) => {
    const m = month < 10 ? `0${month}` : `${month}`;
    const d = day < 10 ? `0${day}` : `${day}`;
    return `${year}-${m}-${d}`;
  };

  const parseDateString = (dateStr: string) => {
    const parts = dateStr.split("-").map(Number);
    return { year: parts[0], month: parts[1], day: parts[2] };
  };

  // `new Date("YYYY-MM-DD")` parses là UTC nửa đêm rồi các getter (getDay/getDate…) đọc lại theo
  // giờ LOCAL — lệch 1 ngày ở múi giờ âm so với UTC (Mỹ/Canada…). Agency dùng giờ VN (+7, luôn
  // sau UTC) nên chưa ai thấy lỗi, nhưng vẫn là bẫy thật nếu có ai mở app từ múi giờ khác. Dựng
  // Date bằng đúng 3 số (local) như các hàm fmtDate khác trong repo đã làm, không parse chuỗi.
  const toLocalDate = (dateStr: string) => {
    const { year, month, day } = parseDateString(dateStr);
    return new Date(year, month - 1, day);
  };

  // Helper to get day of week name in Vietnamese
  const getDayOfWeekName = (dateStr: string) => {
    const dayIndex = toLocalDate(dateStr).getDay(); // 0 = Sun, 1 = Mon...
    const names = ["Chủ Nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
    return names[dayIndex];
  };

  // Get week date range (Monday to Sunday) containing selectedDate
  const getWeekDates = (dateStr: string) => {
    const curr = toLocalDate(dateStr);
    const day = curr.getDay();
    // distance to Monday (0 is Sunday, so if Sunday go back 6 days, else go back day - 1)
    const diffToMon = day === 0 ? -6 : 1 - day;
    
    const monday = new Date(curr);
    monday.setDate(curr.getDate() + diffToMon);

    const weekDates: { dateStr: string; dayName: string; dayNum: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const dateNum = d.getDate();
      const formatted = formatDateString(year, month, dateNum);
      const dayNames = ["Chủ Nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
      weekDates.push({
        dateStr: formatted,
        dayName: dayNames[d.getDay()],
        dayNum: dateNum
      });
    }
    return weekDates;
  };

  // Get days array for Month View (7 columns starting Mon -> Sun)
  const getMonthGridDays = (year: number, month: number) => {
    const firstDayOfMonth = new Date(year, month - 1, 1);
    const lastDayOfMonth = new Date(year, month, 0);
    const daysInMonth = lastDayOfMonth.getDate();

    // 0 = Sun, 1 = Mon... convert to Monday-indexed (0 = Mon, 6 = Sun)
    let startDayOfWeek = firstDayOfMonth.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const days = [];

    // Padding days from previous month
    const prevMonthLastDay = new Date(year, month - 1, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const prevDayNum = prevMonthLastDay - i;
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      days.push({
        dateStr: formatDateString(prevYear, prevMonth, prevDayNum),
        dayNum: prevDayNum,
        isCurrentMonth: false
      });
    }

    // Days of current month
    for (let d = 1; d <= daysInMonth; d++) {
      days.push({
        dateStr: formatDateString(year, month, d),
        dayNum: d,
        isCurrentMonth: true
      });
    }

    // Padding days for next month to complete grid (42 cells or 35 cells)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;
      days.push({
        dateStr: formatDateString(nextYear, nextMonth, i),
        dayNum: i,
        isCurrentMonth: false
      });
    }

    return days;
  };

  // Navigation handlers
  const handlePrevPeriod = () => {
    if (viewMode === "month") {
      if (currentMonth === 1) {
        setCurrentMonth(12);
        setCurrentYear(currentYear - 1);
      } else {
        setCurrentMonth(currentMonth - 1);
      }
    } else if (viewMode === "week" && weekCols < 7) {
      moveWeekWindow(-weekCols);
    } else if (viewMode === "week") {
      const d = toLocalDate(selectedDate);
      d.setDate(d.getDate() - 7);
      const newStr = formatDateString(d.getFullYear(), d.getMonth() + 1, d.getDate());
      setSelectedDate(newStr);
      setCurrentMonth(d.getMonth() + 1);
      setCurrentYear(d.getFullYear());
    } else {
      // Day / Talent
      const d = toLocalDate(selectedDate);
      d.setDate(d.getDate() - 1);
      const newStr = formatDateString(d.getFullYear(), d.getMonth() + 1, d.getDate());
      setSelectedDate(newStr);
      setCurrentMonth(d.getMonth() + 1);
      setCurrentYear(d.getFullYear());
    }
  };

  const handleNextPeriod = () => {
    if (viewMode === "month") {
      if (currentMonth === 12) {
        setCurrentMonth(1);
        setCurrentYear(currentYear + 1);
      } else {
        setCurrentMonth(currentMonth + 1);
      }
    } else if (viewMode === "week" && weekCols < 7) {
      moveWeekWindow(weekCols);
    } else if (viewMode === "week") {
      const d = toLocalDate(selectedDate);
      d.setDate(d.getDate() + 7);
      const newStr = formatDateString(d.getFullYear(), d.getMonth() + 1, d.getDate());
      setSelectedDate(newStr);
      setCurrentMonth(d.getMonth() + 1);
      setCurrentYear(d.getFullYear());
    } else {
      // Day / Talent
      const d = toLocalDate(selectedDate);
      d.setDate(d.getDate() + 1);
      const newStr = formatDateString(d.getFullYear(), d.getMonth() + 1, d.getDate());
      setSelectedDate(newStr);
      setCurrentMonth(d.getMonth() + 1);
      setCurrentYear(d.getFullYear());
    }
  };

  // Lịch Tuần ít hơn 7 ngày: lùi/tới đúng số ngày đang hiện, ngày đầu khung thành ngày đang chọn.
  const moveWeekWindow = (delta: number) => {
    const next = addDays(weekWinStart ?? selectedDate, delta);
    setWeekWinStart(next);
    setSelectedDate(next);
    const parsed = parseDateString(next);
    setCurrentYear(parsed.year);
    setCurrentMonth(parsed.month);
  };

  const handleGoToday = () => {
    const today = getTodayDateString();
    setWeekWinStart(null);
    setSelectedDate(today);
    const parsed = parseDateString(today);
    setCurrentYear(parsed.year);
    setCurrentMonth(parsed.month);
  };

  const brandById = new Map<string, Brand>(brands.map((b) => [b.id, b]));
  const talentLookup = (id: string | undefined) => (id ? talents.find((t) => t.id === id) : undefined);
  // Session/ShiftSlot lưu sẵn `brandName`; tra theo tên để lấy logo cho các chỗ chỉ có tên (chú giải).
  const brandByName = new Map<string, Brand>(brands.map((b) => [b.name, b]));

  // Talent xem lại lịch + kết quả của một brand (user 23/12): hàng nút brand ngay trên lịch, chỉ brand có ca trong dữ liệu.
  const brandIdsWithShifts = new Set([...sessions.map((s) => s.brandId), ...shiftSlots.map((sl) => sl.brandId)]);
  const talentBrands = talentView ? brands.filter((b) => brandIdsWithShifts.has(b.id)).sort((a, b) => a.name.localeCompare(b.name, "vi")) : [];
  // Chọn brand = xem CẢ brand (mặc định "Của tôi" sẽ giấu ca người khác); bỏ chọn thì về phạm vi trước đó. Vẫn gạt "Của tôi" được.
  const pickTalentBrand = (id: string) => {
    if (id !== "ALL" && selectedBrandFilter === "ALL") {
      mineBeforeBrand.current = onlyMine;
      setOnlyMine(false);
    } else if (id === "ALL" && selectedBrandFilter !== "ALL") setOnlyMine(mineBeforeBrand.current);
    setSelectedBrandFilter(id);
  };

  // App talent chỉ tải sẵn ca người khác của 7 ngày gần nhất ⇒ đang lọc một brand thì ghép thêm ca cũ đã tải của brand đó.
  const pastOfBrand = selectedBrandFilter === "ALL" ? [] : (pastSessions ?? []).filter((s) => s.brandId === selectedBrandFilter && !s.excludedFromReports);
  const loadedIds = new Set(pastOfBrand.length > 0 ? sessions.map((s) => s.id) : []);
  const withPast = pastOfBrand.length > 0 ? [...sessions, ...pastOfBrand.filter((s) => !loadedIds.has(s.id))] : sessions;

  // Bộ lọc phòng/brand/ô tìm kiếm (không gồm talent) — "Tải Lịch Host" dùng để chọn người hiện ra.
  const matchesStudioBrandSearch = (s: LiveSession) => {
    if (selectedStudioFilter !== "ALL" && s.studioId !== selectedStudioFilter) return false;
    if (selectedBrandFilter !== "ALL" && s.brandId !== selectedBrandFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (q === "") return true;
    return [s.title, s.brandName, s.hostName, s.studioName].some((v) => v.toLowerCase().includes(q));
  };

  // Filter sessions
  const filteredSessions = withPast.filter((s) => {
    if (mineOnly && !isMine(s, myTalentId)) return false;
    if (selectedStudioFilter !== "ALL" && s.studioId !== selectedStudioFilter) return false;
    if (selectedHostFilter !== "ALL" && s.hostId !== selectedHostFilter) return false;
    if (selectedBrandFilter !== "ALL" && s.brandId !== selectedBrandFilter) return false;
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const matchTitle = s.title.toLowerCase().includes(q);
      const matchBrand = s.brandName.toLowerCase().includes(q);
      const matchHost = s.hostName.toLowerCase().includes(q);
      const matchStudio = s.studioName.toLowerCase().includes(q);
      if (!matchTitle && !matchBrand && !matchHost && !matchStudio) return false;
    }
    return true;
  })
    // Theo giờ bắt đầu cho MỌI cách xem (tháng/tuần/ngày): `sessions` đọc DB mới nhất trước ⇒ trước 16/10 Lịch Tuần hiện 20:00
    // trước 11:00 trong cùng một ngày.
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  // Ca đang mở chờ đăng ký (chưa có host) — vẽ song song với session đã chốt
  // trên mọi view, cùng bộ filter studio/brand (host filter không áp dụng vì
  // slot chưa có host).
  const openSlots = shiftSlots.filter((sl) => {
    if (sl.status !== "open") return false;
    if (mineOnly) return false;
    if (selectedStudioFilter !== "ALL" && sl.studioId !== selectedStudioFilter) return false;
    if (selectedBrandFilter !== "ALL" && sl.brandId !== selectedBrandFilter) return false;
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const matchBrand = sl.brandName.toLowerCase().includes(q);
      const matchStudio = sl.studioName.toLowerCase().includes(q);
      const matchNotes = sl.notes.toLowerCase().includes(q);
      if (!matchBrand && !matchStudio && !matchNotes) return false;
    }
    return true;
  });

  // Current Week dates for Week View
  const currentWeekDates = getWeekDates(selectedDate);
  // Khung Lịch Tuần đang hiện: đủ chỗ 7 ngày ⇒ y như cũ (T2–CN); hẹp hơn ⇒ weekCols ngày liền nhau từ ngày đầu khung.
  const WEEK_DAY_NAMES = ["Chủ Nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
  const weekStripDays = getWeekDates(weekWinStart ?? selectedDate);
  const weekShownDates =
    weekCols >= 7
      ? currentWeekDates
      : windowDays(weekWinStart ?? selectedDate, weekCols).map((d) => ({ dateStr: d, dayName: WEEK_DAY_NAMES[toLocalDate(d).getDay()], dayNum: Number(d.slice(8)) }));
  // Tháng đang hiện trên lịch — chọn brand rồi lùi tới đâu thì tải ca cũ của brand tới đó.
  const shownMonths = [
    ...new Set((viewMode === "month" ? getMonthGridDays(currentYear, currentMonth).map((d) => d.dateStr) : viewMode === "week" ? [...weekStripDays, ...weekShownDates].map((d) => d.dateStr) : [selectedDate]).map((d) => d.slice(0, 7)))
  ].sort().join(",");
  const [pastState, setPastState] = useState<"idle" | "loading" | "error">("idle");
  const [pastRetry, setPastRetry] = useState(0);
  useEffect(() => {
    if (!onNeedPast || selectedBrandFilter === "ALL") return;
    let cancelled = false;
    const slow = setTimeout(() => { if (!cancelled) setPastState("loading"); }, 150); // đã có sẵn thì không nháy chữ
    Promise.all(shownMonths.split(",").map((m) => onNeedPast(selectedBrandFilter, m)))
      .then(() => { if (!cancelled) setPastState("idle"); })
      .catch(() => { if (!cancelled) setPastState("error"); })
      .finally(() => clearTimeout(slow));
    return () => { cancelled = true; clearTimeout(slow); };
  }, [onNeedPast, selectedBrandFilter, shownMonths, pastRetry]);
  // Bấm một ngày trong khung hẹp: chỉ đánh dấu ngày, khung đứng yên (không nhảy theo ngày vừa bấm).
  const weekHasCamp = weekShownDates.some((d) => !!getCampaignDayInfo(d.dateStr, CALENDAR_PLATFORM));
  const pickWeekDay = (d: string) => {
    if (weekCols < 7 && !weekWinStart) setWeekWinStart(weekShownDates[0]?.dateStr ?? d);
    setSelectedDate(d);
  };

  // Month Grid Days for Month View
  const monthGridDays = getMonthGridDays(currentYear, currentMonth);

  // Chú giải màu brand cho Lịch Tháng — chỉ liệt kê brand thật sự có phiên/ca trong tháng đang xem,
  // để bảng chú giải không dài bằng cả danh sách brand của agency.
  const monthPrefix = `${currentYear}-${`${currentMonth}`.padStart(2, "0")}`;
  const monthBrandNames = Array.from(
    new Set(
      [
        ...filteredSessions.filter((s) => s.date.startsWith(monthPrefix) && s.status !== "Cancelled").map((s) => s.brandName),
        ...openSlots.filter((sl) => sl.date.startsWith(monthPrefix)).map((sl) => sl.brandName)
      ].filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, "vi"));

  // Danh sách ca của ngày đang chọn, đặt ngay dưới lưới Tháng/Tuần (user 08/11). Dưới xl lưới 7 cột phải cuộn
  // ngang (thẻ ca giữ cỡ to như desktop) nên bấm ô ngày ⇒ đọc trọn ca của ngày đó ở đây, không phải cuộn tìm.
  const renderDayList = () => {
    const picked = {
      sessions: filteredSessions.filter((s) => s.date === selectedDate && s.status !== "Cancelled"),
      slots: openSlots.filter((sl) => sl.date === selectedDate)
    };
    const pickedCount = picked.sessions.length + picked.slots.length;
    return (
      <div className="xl:hidden space-y-3 border-t border-[var(--border)] pt-3">
        <div className="space-y-2">
          <p className="text-xs font-black text-[var(--text)]">
            {getDayOfWeekName(selectedDate)}, {fmtDateVn(selectedDate)}
            <span className="font-bold text-[var(--text-muted)]"> · {pickedCount > 0 ? `${pickedCount} ca` : "không có ca"}</span>
          </p>
          {picked.slots.map((sl) => (
            <SessionEventCard
              key={sl.id}
              theme={getBrandTheme(sl.brandName)}
              brand={brandById.get(sl.brandId ?? "")}
              brandName={sl.brandName} platform={sl.platform}
              startTime={sl.startTime}
              endTime={sl.endTime}
              meta={buildSlotMeta(sl)}
              tone="pending"
              pending
              onClick={() => setSelectedSlotDetail(sl)}
            />
          ))}
          {picked.sessions.map((ds) => (
            <SessionEventCard
              key={ds.id}
              theme={getBrandTheme(ds.brandName)}
              brand={brandById.get(ds.brandId)}
              brandName={ds.brandName} platform={ds.platform}
              startTime={cardTime(ds).startTime}
              endTime={cardTime(ds).endTime}
              title={ds.title}
              meta={buildSessionMeta(ds, talentLookup, undefined, talentView ? myTalentId : undefined)} durationBadge={buildDurationBadge(ds, "agency")} lateBadge={buildLateBadge(ds, lateStarts.get(ds.id), "agency")} pctBadge={buildPctBadge(ds, "agency")} resultGmv={talentView ? buildResultGmv(ds) : undefined} className={clashRing(ds.id)}
              targetGmv={ds.targetGmv}
              tone={cardTime(ds).tone}
              tooltip={clashTip(ds.id, `${ds.studioName} · Host ${ds.hostName}`)}
              onClick={() => setSelectedSessionDetail(ds)}
            />
          ))}
        </div>
      </div>
    );
  };

  const activeFilterCount = [selectedStudioFilter, selectedHostFilter, talentView ? "ALL" : selectedBrandFilter].filter((v) => v !== "ALL").length + (searchQuery.trim() ? 1 : 0);

  return (
    <div className="space-y-3 sm:space-y-5">
      {talentView ? (
        /* Thanh điều khiển gọn cho Talent: Desktop gom 1 hàng trái-phải tận dụng hết chiều ngang; Mobile tự wrap 2 hàng gọn + dải brand 1 hàng vuốt ngang. */
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 sm:p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {/* Cụm trái: Chế độ xem + Phạm vi */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-[var(--surface-base)] p-1 rounded-xl border border-[var(--border)] font-bold">
                {([
                  ["week", "Tuần", CalendarIcon],
                  ["month", "Tháng", CalendarIcon],
                  ["day", "Ngày", Building2]
                ] as const).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={viewMode === id}
                    onClick={() => setViewMode(id)}
                    className={`px-2.5 sm:px-3 py-1.5 min-h-8 rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${
                      viewMode === id ? "seg-on font-black" : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" /> {label}
                  </button>
                ))}
              </div>

              {viewMode !== "day" && (
                <div role="group" aria-label="Phạm vi lịch" className="flex items-center bg-[var(--surface-base)] p-1 rounded-xl border border-[var(--border)] font-bold">
                  {([[true, "Của tôi"], [false, "Toàn agency"]] as const).map(([v, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={onlyMine === v}
                      onClick={() => setOnlyMine(v)}
                      className={`px-2.5 sm:px-3 py-1.5 min-h-8 rounded-lg transition-all whitespace-nowrap ${
                        onlyMine === v ? "seg-on font-black" : "text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Cụm phải: Điều hướng ngày + chọn ngày + Lọc + Thêm lịch điện thoại */}
            <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto lg:ml-auto">
              <div className="flex items-center gap-0.5 bg-[var(--surface-base)] p-1 rounded-xl border border-[var(--border)] flex-1 sm:flex-initial justify-between">
                <button
                  type="button"
                  onClick={handlePrevPeriod}
                  className="p-1.5 hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] rounded-lg transition-colors"
                  title="Thời gian trước"
                  aria-label="Thời gian trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleGoToday}
                  className="px-2 py-1 text-2xs font-bold bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--accent-text)] rounded-lg transition-colors shrink-0"
                >
                  Hôm nay
                </button>

                <span className="font-mono font-bold text-[var(--text)] px-1.5 text-xs text-center truncate">
                  {viewMode === "month" && `Tháng ${currentMonth < 10 ? "0" + currentMonth : currentMonth}/${currentYear}`}
                  {viewMode === "week" && weekCols >= 7 && `${currentWeekDates[0]?.dayNum}/${parseDateString(currentWeekDates[0]?.dateStr || "").month} – ${currentWeekDates[6]?.dayNum}/${parseDateString(currentWeekDates[6]?.dateStr || "").month}`}
                  {viewMode === "week" && weekCols < 7 && `${weekShownDates[0]?.dayNum}/${parseDateString(weekShownDates[0]?.dateStr || "").month} – ${weekShownDates[weekShownDates.length - 1]?.dayNum}/${parseDateString(weekShownDates[weekShownDates.length - 1]?.dateStr || "").month}`}
                  {viewMode === "day" && `${getDayOfWeekName(selectedDate)}, ${fmtDateVn(selectedDate, false)}`}
                </span>

                <button
                  type="button"
                  onClick={handleNextPeriod}
                  className="p-1.5 hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] rounded-lg transition-colors"
                  title="Thời gian tiếp"
                  aria-label="Thời gian tiếp"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <label
                title="Chọn ngày"
                className="relative flex items-center justify-center w-9 h-9 shrink-0 bg-[var(--surface-base)] rounded-xl border border-[var(--border)] cursor-pointer hover:bg-[var(--surface-elevated)]"
              >
                <CalendarIcon className="w-3.5 h-3.5 text-[var(--accent-text)] pointer-events-none" />
                <input
                  type="date"
                  aria-label="Chọn ngày"
                  value={selectedDate}
                  onClick={(e) => (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val) {
                      setWeekWinStart(null);
                      setSelectedDate(val);
                      const parsed = parseDateString(val);
                      setCurrentYear(parsed.year);
                      setCurrentMonth(parsed.month);
                    }
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={`shrink-0 flex items-center gap-1.5 h-9 px-2.5 rounded-xl border font-bold transition-colors ${
                  showFilters || activeFilterCount > 0
                    ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent-text)]"
                    : "border-[var(--border)] bg-[var(--surface-base)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Lọc</span>
                {activeFilterCount > 0 && <span>({activeFilterCount})</span>}
              </button>

              <CalendarFeedCard chip />
            </div>
          </div>

          {/* Hàng 3: Brand chips 1 hàng vuốt ngang gọn */}
          {talentBrands.length > 1 && (
            <div role="group" aria-label="Lọc theo brand" className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1.5 pb-0.5 text-xs font-bold">
              {[{ id: "ALL", name: "Tất cả" }, ...talentBrands].map((b) => {
                const on = selectedBrandFilter === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pickTalentBrand(on ? "ALL" : b.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-full border whitespace-nowrap transition-all ${
                      on ? "border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent-text)] font-black" : "border-[var(--border)] bg-[var(--surface-base)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {b.id !== "ALL" && <BrandLogo brand={brandById.get(b.id)} size="xs" className="rounded bg-white" />}
                    {b.name}
                  </button>
                );
              })}
              {selectedBrandFilter !== "ALL" && pastState === "loading" && <span role="status" className="self-center shrink-0 text-[var(--text-muted)]">Đang tải…</span>}
              {selectedBrandFilter !== "ALL" && pastState === "error" && (
                <button type="button" onClick={() => setPastRetry((n) => n + 1)} className="self-center shrink-0 text-rose-400 underline">Thử lại</button>
              )}
            </div>
          )}

          {/* Bộ lọc mở rộng (chỉ hiện khi bấm nút Lọc) */}
          {showFilters && (
            <div className="pt-2 border-t border-[var(--border-muted)] grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Tìm theo tên phiên, Host, Brand..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
                />
              </div>
              <select
                value={selectedStudioFilter}
                onChange={(e) => setSelectedStudioFilter(e.target.value)}
                className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
              >
                <option value="ALL">Tất cả phòng Studio ({studios.length})</option>
                {studios.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <SearchSelect
                value={selectedHostFilter === "ALL" ? "" : selectedHostFilter}
                onChange={(v) => setSelectedHostFilter(v || "ALL")}
                className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
                emptyLabel={`Tất cả talent (${talents.length})`}
                ariaLabel="Talent"
                options={talents.map((t) => ({ value: t.id, label: `${t.name} (${talentRoleLabel(t.role)})` }))}
              />
            </div>
          )}
        </div>
      ) : (
      <PageHeader
        icon={CalendarIcon}
        title={title}
        description="Ca live theo tháng, tuần, phòng studio và host. Kéo thẻ ca sang hàng phòng khác để đổi phòng (giữ giờ), sang ngày khác để đổi ngày; đổi giờ thì mở ca → Sửa."
        tabs={
          <div className="overflow-x-auto no-scrollbar pb-1 lg:pb-0">
            <div className="flex items-center bg-[var(--surface-base)] p-1 rounded-xl border border-[var(--border)] text-xs font-bold whitespace-nowrap min-w-max">
              <button
                onClick={() => setViewMode("month")}
                className={`px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 ${
                  viewMode === "month"
                    ? "seg-on font-black"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" /> Lịch Tháng
              </button>
              <button
                onClick={() => setViewMode("week")}
                className={`px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 ${
                  viewMode === "week"
                    ? "seg-on font-black"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" /> Lịch Tuần
              </button>
              <button
                onClick={() => setViewMode("day")}
                className={`px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 ${
                  viewMode === "day"
                    ? "seg-on font-black"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Phòng theo giờ
              </button>
              {canManageSlots && <button
                onClick={() => setViewMode("talent_workload")}
                className={`px-3 py-2 rounded-lg transition-all flex items-center gap-1.5 ${
                  viewMode === "talent_workload"
                    ? "seg-on font-black"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <User className="w-3.5 h-3.5" /> Tải Lịch Host
              </button>}
            </div>
          </div>
        }
        actions={
          <>
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 text-xs">
            <div className="flex items-center gap-1 bg-[var(--surface-base)] p-1 rounded-xl border border-[var(--border)]">
              <button
                onClick={handlePrevPeriod}
                className="p-1.5 hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] rounded-lg transition-colors"
                title="Thời gian trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                onClick={handleGoToday}
                className="px-2.5 py-1 text-2xs font-bold bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--accent-text)] rounded-lg transition-colors"
              >
                Hôm Nay
              </button>

              <span className="font-mono font-bold text-[var(--text)] px-2.5 text-xs text-center min-w-[140px]">
                {viewMode === "month" && `Tháng ${currentMonth < 10 ? '0' + currentMonth : currentMonth} / ${currentYear}`}
                {viewMode === "week" && weekCols >= 7 && `Tuần (${currentWeekDates[0]?.dayNum}/${parseDateString(currentWeekDates[0]?.dateStr || '').month} - ${currentWeekDates[6]?.dayNum}/${parseDateString(currentWeekDates[6]?.dateStr || '').month})`}
                {viewMode === "week" && weekCols < 7 && `${weekShownDates[0]?.dayNum}/${parseDateString(weekShownDates[0]?.dateStr || '').month} – ${weekShownDates[weekShownDates.length - 1]?.dayNum}/${parseDateString(weekShownDates[weekShownDates.length - 1]?.dateStr || '').month}`}
                {(viewMode === "day" || viewMode === "talent_workload") && `${getDayOfWeekName(selectedDate)}, ${fmtDateVn(selectedDate)}`}
              </span>

              <button
                onClick={handleNextPeriod}
                className="p-1.5 hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] rounded-lg transition-colors"
                title="Thời gian tiếp"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Date Picker — chỉ còn nút lịch (ô ngày đầy đủ làm hàng tiêu đề tràn, 08/11); nhãn ngày đã có ở bộ điều hướng */}
            <label
              title="Chọn ngày"
              className="relative flex items-center justify-center w-9 h-9 bg-[var(--surface-base)] rounded-xl border border-[var(--border)] cursor-pointer hover:bg-[var(--surface-elevated)]"
            >
              <CalendarIcon className="w-3.5 h-3.5 text-[var(--accent-text)] pointer-events-none" />
              <input
                type="date"
                aria-label="Chọn ngày"
                value={selectedDate}
                onClick={(e) => (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    setWeekWinStart(null);
                    setSelectedDate(val);
                    const parsed = parseDateString(val);
                    setCurrentYear(parsed.year);
                    setCurrentMonth(parsed.month);
                  }
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </label>
          </div>
          {canManageSlots && onOpenRoster && (
          <button
            type="button"
            onClick={() => onOpenRoster()}
            title="Mở thêm ca làm ở một chỗ: Điều Phối Lịch Live"
            className="w-full sm:w-auto border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)] font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all"
          >
            <Plus className="w-4 h-4" /> Mở ca ở Điều Phối Lịch Live
          </button>
          )}
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Tìm theo tên phiên, Host, Brand..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
            />
          </div>
          {(() => {
            const activeFilters = [selectedStudioFilter, selectedHostFilter, selectedBrandFilter].filter((v) => v !== "ALL").length;
            return (
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={`sm:hidden shrink-0 flex items-center gap-1.5 px-3 rounded-xl border font-bold ${
                  activeFilters > 0 ? "border-[var(--accent)] text-[var(--accent-text)]" : "border-[var(--border)] text-[var(--text-muted)]"
                } bg-[var(--surface-base)]`}
              >
                <SlidersHorizontal className="w-4 h-4" /> Lọc{activeFilters > 0 ? ` (${activeFilters})` : ""}
              </button>
            );
          })()}
          </div>

          <div className={`${showFilters ? "contents" : "hidden"} sm:contents`}>

          <select
            value={selectedStudioFilter}
            onChange={(e) => setSelectedStudioFilter(e.target.value)}
            className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
          >
            <option value="ALL">Tất cả phòng Studio ({studios.length})</option>
            {studios.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <SearchSelect
            value={selectedHostFilter === "ALL" ? "" : selectedHostFilter}
            onChange={(v) => setSelectedHostFilter(v || "ALL")}
            className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
            emptyLabel={`Tất cả talent (${talents.length})`}
            ariaLabel="Talent"
            options={talents.map((t) => ({ value: t.id, label: `${t.name} (${talentRoleLabel(t.role)})` }))}
          />

          <select
            value={selectedBrandFilter}
            onChange={(e) => setSelectedBrandFilter(e.target.value)}
            className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-2 text-[var(--text)] focus:outline-none focus:border-[var(--accent)] text-xs font-bold"
          >
            <option value="ALL">Tất cả brand ({brands.length})</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          </div>
        </div>

      </PageHeader>
      )}

      {/* Đang kéo: nhãn nổi cố định — trước đây là một dải chèn vào giữa trang, đẩy cả lịch xuống đúng lúc đang kéo. */}
      {draggedSessionId && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white px-4 py-2.5 rounded-2xl shadow-xl border border-blue-400/50 flex items-center gap-2.5 text-xs font-bold pointer-events-none">
          <GripVertical className="w-5 h-5 text-amber-300 shrink-0" />
          <span>Đang kéo — thả vào phòng / ngày mới để đổi lịch</span>
        </div>
      )}

      {/* TOAST NOTIFICATION POPUP */}
      {toastNotification && (
        <div
          className={`fixed bottom-6 right-6 z-50 p-4 rounded-2xl shadow-2xl border backdrop-blur-md flex items-center gap-3 text-xs font-bold max-w-md animate-bounce ${
            toastNotification.type === "warning"
              ? "bg-rose-950/90 border-rose-600 text-rose-200"
              : "bg-emerald-950/90 border-emerald-500 text-emerald-200"
          }`}
        >
          {toastNotification.type === "warning" ? (
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          )}
          <span className="flex-1 leading-relaxed">{toastNotification.text}</span>
          <button
            onClick={() => setToastNotification(null)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* VIEW 1: MONTH VIEW (Lịch Tháng - Bảng Lịch 30/31 Ngày) */}
      {viewMode === "month" && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 sm:p-6 shadow-xl space-y-3 sm:space-y-4">
          {!talentView && (
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-[var(--border)] pb-3 gap-2">
            <div>
              <h3 className="font-black text-[var(--text)] text-base flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-[var(--accent-text)] shrink-0" /> Tổng Quan Lịch Tháng {currentMonth}/{currentYear}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">{canEdit ? "Kéo thả để đổi lịch · " : ""}Màu thẻ = màu nhận diện của brand</p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap text-2xs font-semibold">
              {monthBrandNames.map((name) => {
                const theme = getBrandTheme(name);
                return (
                  <span
                    key={name}
                    style={{ "--b": theme.accent } as React.CSSProperties}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full border-[1.5px] text-[var(--text)] text-2xs font-black uppercase tracking-tight bg-[color-mix(in_srgb,var(--b)_14%,var(--surface))] border-[color-mix(in_srgb,var(--b)_60%,var(--surface))]"
                  >
                    <BrandLogo brand={brandByName.get(name)} size="sm" className="rounded-md bg-white" />
                    {name}
                  </span>
                );
              })}
            </div>
          </div>
          )}

          {/* Mobile Month Grid cho Talent (< sm): lưới 7 cột vừa khít màn hình, không cuộn ngang 1080px. Chạm ô ngày xem ca chi tiết ở danh sách ngay dưới. */}
          {talentView && (
            <div className="sm:hidden space-y-1.5">
              <div className="grid grid-cols-7 gap-1">
                {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d, idx) => (
                  <div
                    key={d}
                    className={`py-1 text-center font-bold text-2xs rounded-lg ${
                      idx >= 5 ? "text-rose-400" : "text-[var(--text-faint)]"
                    }`}
                  >
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthGridDays.map((cell) => {
                  const daySessions = filteredSessions.filter((s) => s.date === cell.dateStr && s.status !== "Cancelled");
                  const daySlots = openSlots.filter((sl) => sl.date === cell.dateStr);
                  const isSelected = cell.dateStr === selectedDate;
                  const isToday = cell.dateStr === getTodayDateString();
                  const hasLive = daySessions.some((s) => s.status === "Live Now");
                  const hasClash = daySessions.some((s) => clashMap.has(s.id));
                  const hasNew = daySessions.some((s) => pendingAckIds?.has(s.id));
                  const dots = [
                    ...daySessions.map((s) => ({ c: clashMap.has(s.id) ? "#f43f5e" : getBrandTheme(s.brandName).accent, open: false })),
                    ...daySlots.map((sl) => ({ c: getBrandTheme(sl.brandName).accent, open: true }))
                  ];
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedDate(cell.dateStr)}
                      aria-pressed={isSelected}
                      className={`relative min-h-[50px] py-1.5 px-0.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-colors ${
                        !cell.isCurrentMonth
                          ? "opacity-35 border-transparent"
                          : isSelected
                            ? "border-[var(--accent)] bg-[var(--accent)]/15"
                            : isToday
                              ? "border-amber-500/70 bg-amber-500/10"
                              : hasClash
                                ? "border-rose-500/60 bg-rose-950/20"
                                : "border-[var(--border-muted)] bg-[var(--surface-base)]/40"
                      }`}
                    >
                      <span
                        className={`text-xs font-black tabular-nums leading-none ${
                          isToday ? "text-amber-400" : isSelected ? "text-[var(--accent-text)]" : "text-[var(--text)]"
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      <span className="h-1.5 flex items-center justify-center gap-0.5">
                        {dots.slice(0, 3).map((d, k) => (
                          <i
                            key={k}
                            className="w-1.5 h-1.5 rounded-full"
                            style={d.open ? { boxShadow: `inset 0 0 0 1.5px ${d.c}` } : { background: d.c }}
                          />
                        ))}
                        {dots.length > 3 && <span className="text-[9px] font-black leading-none text-[var(--text-faint)]">+</span>}
                      </span>
                      {hasLive && <span className="absolute top-1 left-1 w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />}
                      {hasNew && !hasLive && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Month Calendar Grid — đầy đủ trên desktop (và mọi màn cho OPS); ẩn trên mobile khi talentView vì đã có lưới gọn ở trên. */}
          <div className={`${talentView ? "hidden sm:block" : ""} overflow-x-auto -mx-1 px-1 pb-1`}>
          <div className="grid grid-cols-7 gap-1 sm:gap-2 min-w-[1080px] xl:min-w-0">
            {/* Header days of week */}
            {["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"].map((d, idx) => (
              <div
                key={idx}
                className={`p-1 sm:p-2 text-center font-bold text-xs rounded-xl ${
                  idx >= 5
                    ? "bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400"
                    : "bg-[var(--surface-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <span className="hidden sm:inline">{d}</span>
                <span className="sm:hidden">{d === "Chủ Nhật" ? "CN" : d.replace("Thứ ", "T")}</span>
              </div>
            ))}

            {/* Grid Days */}
            {monthGridDays.map((cell, idx) => {
              const daySessions = filteredSessions.filter((s) => s.date === cell.dateStr && s.status !== "Cancelled");
              const daySlots = openSlots.filter((sl) => sl.date === cell.dateStr);
              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === getTodayDateString();
              // Target tách theo sàn — user chốt 07/10: không cộng target/GMV TikTok với Shopee.
              // planTargetOf: target đề xuất của ca tăng cường không cộng vào target ngày (0165/0186).
              const dayTarget = sumByPlatform(daySessions, planTargetOf);
              const dayTargetPlatforms = platformsWithValue(dayTarget);
              const hasLiveNow = daySessions.some((s) => s.status === "Live Now");

              const monthCellKey = `month_${cell.dateStr}`;
              const isMonthHovered = dragOverCellKey === monthCellKey;
              const daySchemes = schemesForDate(schemes, cell.dateStr);
              const campaignDay = getCampaignDayInfo(cell.dateStr, CALENDAR_PLATFORM);

              return (
                <div
                  key={idx}
                  onDragOver={(e) => handleDragOver(e, monthCellKey)}
                  onDragLeave={(e) => handleDragLeave(e, monthCellKey)}
                  onDrop={(e) => handleDropOnMonthDay(e, cell.dateStr)}
                  onClick={() => {
                    setSelectedDate(cell.dateStr);
                    // Talent không có "Phòng theo giờ" ⇒ bấm ngày chỉ chọn ngày, ca của ngày hiện ở danh sách dưới lưới.
                    if (!talentView) setViewMode("day");
                  }}
                  title={campaignDay?.label}
                  className={`min-h-[110px] sm:min-h-[215px] p-1 sm:p-2.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between relative overflow-visible ${
                    isMonthHovered
                      ? "bg-[var(--accent)]/15 border-2 border-dashed border-[var(--accent)] scale-[1.02] shadow-xl shadow-[var(--accent)]/20"
                      : !cell.isCurrentMonth
                      ? "bg-[var(--surface-muted)] border-[var(--border-muted)] opacity-40 hover:opacity-80"
                      : isToday
                      ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/60 ring-2 ring-amber-400 shadow-md"
                      : isSelected
                      ? "bg-[var(--accent)]/10 border-[var(--accent)] shadow-md shadow-[var(--accent)]/10"
                      : campaignDay
                      ? CAMPAIGN_DAY_STYLES[campaignDay.type].cell
                      : "bg-[var(--surface)] border-[var(--border)] hover:border-[var(--text-faint)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  {isToday && (
                    // z-30 > z-20 của CampaignDayRibbon — ngày "hôm nay" rơi vào dải camp (D-Day/
                    // Mid-Month/Pay Day) vẫn phải đọc được chữ "HÔM NAY", không bị dải banner đè lên.
                    <span className="absolute -top-2 right-1.5 shrink-0 text-2xs sm:text-2xs font-black px-2 py-0.5 rounded-full bg-orange-500 text-white leading-none shadow-md z-30 tracking-wide">
                      HÔM NAY
                    </span>
                  )}
                  {/* Gọi ở MỌI ô (kể cả ngày thường) — ô thường chừa dải trống cùng chiều cao nên
                      số ngày của 3 ngày Campaign không bị đẩy tụt so với cả hàng. */}
                  <CampaignDayRibbon
                    info={campaignDay}
                    columnIndex={idx % 7}
                    isGridStart={idx === 0}
                    cellsRemainingInGrid={monthGridDays.length - idx}
                    variant="liveMonth"
                  />

                  <div className="flex justify-between items-start flex-wrap gap-1">
                    <span
                      className={`shrink-0 text-sm sm:text-base font-black ${
                        isToday
                          ? "text-orange-600 dark:text-orange-400"
                          : isSelected
                          ? "text-[var(--accent-text)]"
                          : "text-[var(--text)]"
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    <div className="flex items-center gap-1 flex-wrap shrink-0">
                      {daySchemes.length > 0 && (
                        <span
                          title={daySchemes.map((s) => `${s.title}${s.description ? ` — ${s.description}` : ""}`).join("\n")}
                          className="text-2xs leading-none"
                        >
                          <Tag className="w-2.5 h-2.5" />
                        </span>
                      )}
                      {hasLiveNow && (
                        <span className="text-2xs sm:text-2xs font-black px-1.5 py-0.5 rounded-full bg-rose-600 text-white animate-pulse tracking-wide">
                          LIVE
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Session badges in cell — card to theo màu brand (lib/brandTheme.ts).
                      Ô lịch tự cao ra theo số thẻ (07/10: bỏ cuộn trong ô — thẻ nằm dưới bị che là mất thông tin). */}
                  <div className="space-y-1.5 my-1 flex-1">
                    {daySessions.map((ds) => (
                      <SessionEventCard
                        key={ds.id}
                        theme={getBrandTheme(ds.brandName)}
                        brand={brandById.get(ds.brandId)}
                        brandName={ds.brandName} platform={ds.platform}
                        startTime={cardTime(ds).startTime}
                        endTime={cardTime(ds).endTime}
                        meta={buildSessionMeta(ds, talentLookup, undefined, talentView ? myTalentId : undefined)} durationBadge={buildDurationBadge(ds, "agency")} lateBadge={buildLateBadge(ds, lateStarts.get(ds.id), "agency")} pctBadge={buildPctBadge(ds, "agency")} resultGmv={talentView ? buildResultGmv(ds) : undefined} className={clashRing(ds.id)}
                        targetGmv={ds.targetGmv}
                        tone={cardTime(ds).tone}
                        dragging={draggedSessionId === ds.id}
                        draggable={canEdit}
                        tooltip={clashTip(ds.id, `${ds.title} · ${ds.studioName} · Host ${ds.hostName}${
                          ds.coHostName ? ` · Trợ ${ds.coHostName}` : ""
                        }${canEdit ? " — kéo thả sang ngày khác để chuyển lịch" : ""}`)}
                        onDragStart={canEdit ? (e) => {
                          e.stopPropagation();
                          handleDragStart(e, ds);
                        } : undefined}
                        onDragEnd={handleDragEnd}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSessionDetail(ds);
                        }}
                      />
                    ))}
                    {daySlots.map((sl) => (
                      <SessionEventCard
                        key={sl.id}
                        theme={getBrandTheme(sl.brandName)}
                        brand={brandById.get(sl.brandId ?? "")}
                        brandName={sl.brandName} platform={sl.platform}
                        startTime={sl.startTime}
                        endTime={sl.endTime}
                        meta={buildSlotMeta(sl)}
                        tone="pending"
                        pending
                        tooltip={`Ca chờ đăng ký · ${sl.startTime}-${sl.endTime} · ${sl.studioName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSlotDetail(sl);
                        }}
                      />
                    ))}
                  </div>

                  {/* Day total GMV */}
                  {dayTargetPlatforms.length > 0 ? (
                    <div className="text-2xs font-mono font-bold text-[var(--success)] pt-1 border-t border-[var(--border-muted)]">
                      {dayTargetPlatforms.map((p) => (
                        <div key={p} className="truncate flex items-center gap-1" title={`Target ${p}`}>Target <PlatformLogo platform={p} size="xs" /> {fmtVndShort(dayTarget[p])}</div>
                      ))}
                    </div>
                  ) : daySessions.length > 0 ? null : (
                    <div className="text-2xs text-[var(--text-faint)] italic">Trống lịch</div>
                  )}
                </div>
              );
            })}
          </div>
          </div>
          {renderDayList()}
        </div>
      )}

      {/* VIEW 2: WEEK VIEW (Lịch Tuần - 7 Ngày Từ T2 Đến CN) */}
      {viewMode === "week" && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 sm:p-6 shadow-xl space-y-3 sm:space-y-4">
          {!talentView && (
          <div className="border-b border-[var(--border)] pb-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="font-black text-[var(--text)] text-base flex items-center gap-2 whitespace-nowrap">
                <CalendarIcon className="w-5 h-5 text-[var(--accent-text)]" /> Lịch Vận Hành Tuần
              </h3>
              {canEdit && <p className="text-xs text-[var(--text-muted)]">Kéo thả để đổi lịch</p>}
            </div>
          </div>
          )}

          {/* Vừa màn (26/11): đủ chỗ thì 7 cột T2–CN như cũ; hẹp hơn thì hiện ít ngày hơn, thẻ ca giữ nguyên cỡ, không vuốt ngang.
              Khi ít hơn 7 ngày: dải 7 ngày của tuần ở trên để biết đang xem ngày nào và nhảy ngày. */}
          {weekCols < 7 && (
            <div className="grid grid-cols-7 p-1 rounded-2xl bg-[var(--surface-base)] border border-[var(--border)]" role="group" aria-label="Chọn ngày trong tuần">
              {weekStripDays.map((wd, i) => {
                const inWin = (d?: string) => !!d && weekShownDates.some((x) => x.dateStr === d);
                const on = inWin(wd.dateStr);
                const joinLeft = on && inWin(weekStripDays[i - 1]?.dateStr);
                const joinRight = on && inWin(weekStripDays[i + 1]?.dateStr);
                const isToday = wd.dateStr === getTodayDateString();
                // Mỗi ca một chấm màu brand (ca chờ đăng ký: chấm rỗng) — thay chữ "2 ca" cho dải gọn.
                const dots = [
                  ...filteredSessions.filter((s) => s.date === wd.dateStr && s.status !== "Cancelled").map((s) => ({ c: getBrandTheme(s.brandName).accent, open: false })),
                  ...openSlots.filter((sl) => sl.date === wd.dateStr).map((sl) => ({ c: getBrandTheme(sl.brandName).accent, open: true }))
                ];
                return (
                  <button
                    key={wd.dateStr}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${wd.dayName} ${wd.dayNum}/${parseDateString(wd.dateStr).month}, ${dots.length} ca`}
                    title={`${dots.length} ca`}
                    onClick={() => {
                      setWeekWinStart(wd.dateStr);
                      setSelectedDate(wd.dateStr);
                    }}
                    className={`min-h-[52px] py-1.5 flex flex-col items-center justify-center gap-1 transition-colors ${
                      on
                        ? `bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] ${joinLeft ? "" : "rounded-l-xl"} ${joinRight ? "" : "rounded-r-xl"}`
                        : "rounded-xl hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <span className={`text-2xs font-bold leading-none ${i >= 5 ? "text-rose-600 dark:text-rose-400" : "text-[var(--text-muted)]"}`}>
                      {wd.dayName === "Chủ Nhật" ? "CN" : wd.dayName.replace("Thứ ", "T")}
                    </span>
                    <span
                      className={`text-base font-black leading-none tabular-nums ${
                        isToday ? "text-[var(--accent-text)] underline decoration-2 underline-offset-4" : "text-[var(--text)]"
                      }`}
                    >
                      {wd.dayNum}
                    </span>
                    <span className="flex items-center gap-0.5 h-1.5">
                      {dots.slice(0, 4).map((d, k) => (
                        <i
                          key={k}
                          className="w-1.5 h-1.5 rounded-full"
                          style={d.open ? { boxShadow: `inset 0 0 0 1.5px ${d.c}` } : { background: d.c }}
                        />
                      ))}
                      {dots.length > 4 && <span className="text-2xs font-bold leading-none text-[var(--text-faint)]">+</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <div ref={gridBoxRef}>
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${weekShownDates.length}, minmax(0, 1fr))` }}>
            {weekShownDates.map((wDay, wIdx) => {
              const daySessions = filteredSessions.filter((s) => s.date === wDay.dateStr && s.status !== "Cancelled");
              const daySlots = openSlots.filter((sl) => sl.date === wDay.dateStr);
              const isSelected = wDay.dateStr === selectedDate;
              const isToday = wDay.dateStr === getTodayDateString();

              const weekCellKey = `week_${wDay.dateStr}`;
              const isWeekHovered = dragOverCellKey === weekCellKey;
              const daySchemes = schemesForDate(schemes, wDay.dateStr);
              const campaignDay = getCampaignDayInfo(wDay.dateStr, CALENDAR_PLATFORM);

              return (
                <div
                  key={wDay.dateStr}
                  onDragOver={(e) => handleDragOver(e, weekCellKey)}
                  onDragLeave={(e) => handleDragLeave(e, weekCellKey)}
                  onDrop={(e) => handleDropOnWeekDay(e, wDay.dateStr)}
                  onClick={() => pickWeekDay(wDay.dateStr)}
                  title={campaignDay?.label}
                  className={`bg-[var(--surface)] rounded-2xl p-3 border space-y-3 transition-all overflow-visible ${
                    isWeekHovered
                      ? "border-2 border-dashed border-[var(--accent)] bg-[var(--accent)]/10 shadow-xl shadow-[var(--accent)]/20 scale-[1.01]"
                      : isSelected
                      ? "border-[var(--accent)]/80 bg-[var(--accent)]/5"
                      : campaignDay
                      ? CAMPAIGN_DAY_STYLES[campaignDay.type].cell
                      : "border-[var(--border)]"
                  }`}
                >
                  {/* Desktop (md:grid-cols-7, hàng ngang thật): dải banner nối liền qua 3 ngày của
                      đợt Campaign, đồng bộ kỹ thuật với Poster Calendar/lịch tháng. Mobile xếp dọc
                      1 cột nên "nối ngang" vô nghĩa — vẫn dùng badge rời như cũ. */}
                  {/* Chỗ chừa cho dải camp chỉ khi khung đang xem CÓ ngày camp (02/12): trước đó mọi tuần thường cũng chừa ~40px trống
                      phía trên tên ngày — ở màn nhỏ là khoảng trắng lớn nhất của cột. */}
                  {weekHasCamp && <div>
                    <CampaignDayRibbon
                      info={campaignDay}
                      columnIndex={wIdx}
                      isGridStart={wIdx === 0}
                      cellsRemainingInGrid={weekShownDates.length - wIdx}
                      variant="liveWeek"
                    />
                  </div>}
                  <div
                    onClick={() => pickWeekDay(wDay.dateStr)}
                    className="flex justify-between items-center border-b border-[var(--border-muted)] pb-2 cursor-pointer"
                  >
                    <div>
                      <span className="text-2xs font-bold text-[var(--text-muted)] flex items-center gap-1">
                        {wDay.dayName}
                        {daySchemes.length > 0 && (
                          <span title={daySchemes.map((s) => `${s.title}${s.description ? ` — ${s.description}` : ""}`).join("\n")}>
                            <Tag className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </span>
                      <strong className={`text-sm font-mono font-bold ${isToday ? "text-[var(--accent-text)]" : "text-[var(--text)]"}`}>
                        {wDay.dayNum}/{parseDateString(wDay.dateStr).month}
                      </strong>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-2xs bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold px-2 py-0.5 rounded-full">
                        {daySessions.length}
                      </span>
                      {daySlots.length > 0 && (
                        <span className="text-2xs bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-700/50 font-bold px-2 py-0.5 rounded-full">
                          {daySlots.length} chờ đăng ký
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Session cards under this day — cột tuần cao ra theo số thẻ, không cuộn trong ô. */}
                  <div className={`space-y-2 ${talentView ? "min-h-0 sm:min-h-[140px]" : "min-h-[160px]"}`}>
                    {daySlots.map((sl) => (
                      <SessionEventCard
                        key={sl.id}
                        theme={getBrandTheme(sl.brandName)}
                        brand={brandById.get(sl.brandId ?? "")}
                        brandName={sl.brandName} platform={sl.platform}
                        startTime={sl.startTime}
                        endTime={sl.endTime}
                        meta={buildSlotMeta(sl)}
                        tone="pending"
                        pending
                        tooltip="Ca chờ đăng ký — bấm để xem/đăng ký/chốt lịch"
                        onClick={() => setSelectedSlotDetail(sl)}
                      />
                    ))}
                    {daySessions.map((ds) => (
                      <SessionEventCard
                        key={ds.id}
                        theme={getBrandTheme(ds.brandName)}
                        brand={brandById.get(ds.brandId)}
                        brandName={ds.brandName} platform={ds.platform}
                        startTime={cardTime(ds).startTime}
                        endTime={cardTime(ds).endTime}
                        title={ds.title}
                        meta={buildSessionMeta(ds, talentLookup, undefined, talentView ? myTalentId : undefined)} durationBadge={buildDurationBadge(ds, "agency")} lateBadge={buildLateBadge(ds, lateStarts.get(ds.id), "agency")} pctBadge={buildPctBadge(ds, "agency")} resultGmv={talentView ? buildResultGmv(ds) : undefined} className={clashRing(ds.id)}
                        targetGmv={ds.targetGmv}
                        tone={cardTime(ds).tone}
                        dragging={draggedSessionId === ds.id}
                        draggable={canEdit}
                        tooltip={clashTip(ds.id, canEdit ? "Kéo để đổi ngày" : `${ds.studioName} · Host ${ds.hostName}`)}
                        onDragStart={canEdit ? (e) => handleDragStart(e, ds) : undefined}
                        onDragEnd={handleDragEnd}
                        onClick={() => setSelectedSessionDetail(ds)}
                      />
                    ))}

                    {/* Người không mở ca được (talent): một dòng chữ — ô "+ Trống" cao 96px mời một thao tác họ không có,
                        và 4–5 ngày trống liền nhau đẩy ca thật xuống dưới màn điện thoại. */}
                    {daySessions.length === 0 && daySlots.length === 0 && !canManageSlots && (
                      <p className="text-2xs text-[var(--text-faint)] italic">Không có ca</p>
                    )}
                    {daySessions.length === 0 && daySlots.length === 0 && canManageSlots && (
                      <div
                        className={`h-24 rounded-xl border border-dashed transition-all flex flex-col items-center justify-center space-y-1 ${
                          isWeekHovered
                            ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent-text)] font-bold"
                            : "border-[var(--border)] text-[var(--text-faint)]"
                        }`}
                      >
                        <span className="text-2xs font-semibold">
                          {isWeekHovered ? "Thả vào đây" : "Trống"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          </div>
        </div>
      )}

      {/* VIEW 3: TIMELINE PHÒNG STUDIO — Q3 (audit 2026-09-21): trục giờ liên tục thay 5 khối 3h cố
          định; mỗi ca là 1 khối đúng giờ thật (09–12, 21–00…), 2 ca sát nhau không đè nhau. */}
      {viewMode === "day" && (() => {
        const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
        // Ca qua đêm (end <= start) kéo sang hôm sau.
        const endMin = (start: string, end: string) => { const e = toMin(end); return e <= toMin(start) ? e + 24 * 60 : e; };
        const daySessions = filteredSessions.filter((s) => s.date === selectedDate && s.status !== "Cancelled");
        const daySlots = openSlots.filter((sl) => sl.date === selectedDate);
        const allStarts = [...daySessions.map((s) => toMin(s.startTime)), ...daySlots.map((sl) => toMin(sl.startTime))];
        const allEnds = [...daySessions.map((s) => endMin(s.startTime, s.endTime)), ...daySlots.map((sl) => endMin(sl.startTime, sl.endTime))];
        const axisStart = Math.min(8 * 60, ...allStarts.map((m) => Math.floor(m / 60) * 60));
        const axisEnd = Math.max(23 * 60, ...allEnds.map((m) => Math.ceil(m / 60) * 60));
        const span = axisEnd - axisStart;
        const hours: number[] = [];
        for (let m = axisStart; m <= axisEnd; m += 60) hours.push(m);
        const fmtHour = (m: number) => `${`${Math.floor(m / 60) % 24}`.padStart(2, "0")}:00`;
        const pos = (start: string, end: string) => ({ left: `${((toMin(start) - axisStart) / span) * 100}%`, width: `${((endMin(start, end) - toMin(start)) / span) * 100}%` });
        // Mỗi giờ trên trục tối thiểu HOUR_PX để ca 1 tiếng còn thẻ vi mô đọc được (trước: ~43px/giờ ⇒ chữ bị cắt).
        const timelineMinWidth = (span / 60) * HOUR_PX;
        // Xếp làn: ca chồng giờ trong CÙNG phòng xuống làn dưới thay vì đè lên nhau (trước: absolute chồng nhau).
        type LaneItem = { id: string; s: number; e: number; lane: number; slot?: ShiftSlot; session?: LiveSession };
        const layoutLanes = (slots: ShiftSlot[], sessions: LiveSession[]) => {
          const items: LaneItem[] = [
            ...slots.map((sl) => ({ id: `slot_${sl.id}`, s: toMin(sl.startTime), e: endMin(sl.startTime, sl.endTime), lane: 0, slot: sl })),
            ...sessions.map((ms) => ({ id: `ses_${ms.id}`, s: toMin(ms.startTime), e: endMin(ms.startTime, ms.endTime), lane: 0, session: ms }))
          ].sort((a, b) => a.s - b.s || a.e - b.e);
          const laneEnds: number[] = [];
          for (const it of items) {
            const free = laneEnds.findIndex((end) => end <= it.s);
            it.lane = free >= 0 ? free : laneEnds.length;
            laneEnds[it.lane] = it.e;
          }
          // Phòng trống thu thấp (vẫn đủ chỗ cho chữ "Trống" + thả/bấm đôi) — không chiếm cao bằng hàng có ca.
          if (items.length === 0) return { items, height: EMPTY_ROW_H, laneH: LANE_H };
          const lanes = laneEnds.length;
          // Chiều cao làn = đủ cho thẻ cần nhiều chỗ nhất trong hàng (bảng đổi người 3 dòng + huy hiệu Trễ/Off xuống dòng
          // làm thẻ cao hơn 124px ⇒ chân thẻ/Target GMV tràn xuống đè hàng dưới, 20/12). Mọi thẻ trong hàng vẫn cùng chiều cao.
          const laneH = Math.max(LANE_H, ...items.map(cardNeedH));
          return { items, height: LANE_PAD * 2 + lanes * laneH + (lanes - 1) * LANE_GAP, laneH };
        };
        // Ước chiều cao nội dung thẻ (px) theo bề rộng tối thiểu của nó trên trục; ước dư vài px còn hơn tràn.
        const cardNeedH = (it: LaneItem) => {
          const w = ((it.e - it.s) / 60) * HOUR_PX;
          const meta = it.session ? buildSessionMeta(it.session, talentLookup, undefined, talentView ? myTalentId : undefined) : buildSlotMeta(it.slot!);
          const badges = it.session ? (lateStarts.get(it.session.id) !== undefined && !!buildLateBadge(it.session, lateStarts.get(it.session.id), "agency")) || !!buildDurationBadge(it.session, "agency") : false;
          const headH = 22 + (badges && w < 330 ? 21 : 0);
          const chips = meta.filter((m) => !m.rows).length;
          const perLine = w >= 220 ? 2 : 1;
          const chipLines = Math.ceil(chips / perLine);
          const segH = meta.reduce((n, m) => n + (m.rows ? 4 + m.rows.length * 15 : 0), 0);
          const segCount = meta.filter((m) => m.rows).length;
          const whoLines = chipLines + segCount;
          const whoH = whoLines === 0 ? 0 : chipLines * 21 + segH + (whoLines - 1) * 4;
          // Thẻ < 180px: viên có GMV thực đạt gấp thành 2 dòng (index.css .sc-pill-split).
          const footH = it.session?.targetGmv ? 25 + (w < 184 && buildPctBadge(it.session, "agency") ? 17 : 0) : talentView && it.session && buildResultGmv(it.session) !== undefined ? 25 : 0;
          return 15 + headH + (whoH ? 5 + whoH : 0) + footH + 4;
        };
        const renderLaneItem = (it: LaneItem, laneH: number) => {
          const start = it.slot?.startTime ?? it.session!.startTime;
          const end = it.slot?.endTime ?? it.session!.endTime;
          return (
            <div key={it.id} className="absolute px-0.5" style={{ ...pos(start, end), top: LANE_PAD + it.lane * (laneH + LANE_GAP), height: laneH }}>
              {it.slot ? (
                <SessionEventCard
                  theme={getBrandTheme(it.slot.brandName)}
                  brand={brandById.get(it.slot.brandId ?? "")}
                  brandName={it.slot.brandName}
                  platform={it.slot.platform}
                  startTime={it.slot.startTime}
                  endTime={it.slot.endTime}
                  meta={buildSlotMeta(it.slot)}
                  tone="pending"
                  pending
                  fill
                  tooltip={`Ca chờ đăng ký · ${it.slot.startTime}-${it.slot.endTime} · Bấm để xem/đăng ký/chốt lịch`}
                  onClick={() => setSelectedSlotDetail(it.slot!)}
                />
              ) : (
                <SessionEventCard
                  theme={getBrandTheme(it.session!.brandName)}
                  brand={brandById.get(it.session!.brandId)}
                  brandName={it.session!.brandName}
                  platform={it.session!.platform}
                  startTime={cardTime(it.session!).startTime}
                  endTime={cardTime(it.session!).endTime}
                  title={it.session!.title}
                  meta={buildSessionMeta(it.session!, talentLookup, undefined, talentView ? myTalentId : undefined)}
                  durationBadge={buildDurationBadge(it.session!, "agency")}
                  lateBadge={buildLateBadge(it.session!, lateStarts.get(it.session!.id), "agency")}
                  pctBadge={buildPctBadge(it.session!, "agency")}
                  resultGmv={talentView ? buildResultGmv(it.session!) : undefined}
                  className={clashRing(it.session!.id) ?? (talentView && isMine(it.session!, myTalentId) ? "ring-2 ring-[var(--accent)]" : undefined)}
                  targetGmv={it.session!.targetGmv}
                  tone={cardTime(it.session!).tone}
                  dragging={draggedSessionId === it.session!.id}
                  draggable={canEdit}
                  fill
                  tooltip={clashTip(it.session!.id, canEdit ? "Kéo sang hàng phòng khác để đổi phòng" : talentView ? (isMine(it.session!, myTalentId) ? "Ca của bạn" : `${it.session!.brandName} · Host ${it.session!.hostName} · chỉ xem`) : `${it.session!.brandName} · Host ${it.session!.hostName}`)}
                  onDragStart={canEdit ? (e) => handleDragStart(e, it.session!) : undefined}
                  onDragEnd={handleDragEnd}
                  onClick={() => setSelectedSessionDetail(it.session!)}
                />
              )}
            </div>
          );
        };
        const noRoomSessions = daySessions.filter((s) => !studios.some((st) => st.id === s.studioId));
        const noRoomSlots = daySlots.filter((sl) => !studios.some((st) => st.id === sl.studioId));
        const noRoomLayout = layoutLanes(noRoomSlots, noRoomSessions);
        const totalHours = daySessions.reduce((a, s) => a + (endMin(s.startTime, s.endTime) - toMin(s.startTime)) / 60, 0);
        const campaignDay = getCampaignDayInfo(selectedDate, CALENDAR_PLATFORM);
        return (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          {campaignDay && <CampaignDayBanner info={campaignDay} className="w-full !rounded-xl justify-center py-1.5" />}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-[var(--border)] pb-3 gap-2">
            <div>
              <h3 className="font-bold text-[var(--text)] text-base flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[var(--accent-text)] shrink-0" /> {talentView ? "Lịch ngày" : "Phòng Studio theo giờ"} — {fmtDateVn(selectedDate)} ({getDayOfWeekName(selectedDate)})
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {daySessions.length} ca đã chốt · {daySlots.length} ca chờ đăng ký · {totalHours.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}h live.{canEdit ? " Kéo thẻ ca sang hàng phòng khác để đổi phòng, giữ giờ." : talentView ? " Ca viền màu là ca của bạn." : ""}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[var(--border)]/80 scrollbar-thin">
            <div style={{ minWidth: 176 + timelineMinWidth }}>
              {/* Trục giờ */}
              <div className="flex border-b border-[var(--border)] bg-[var(--surface-base)] text-2xs font-mono text-[var(--text-muted)]">
                <div className="w-28 sm:w-44 shrink-0 p-2 font-semibold border-r border-[var(--border)] sticky left-0 bg-[var(--surface-base)] z-10">Phòng</div>
                <div className="relative flex-1 h-8" style={{ minWidth: timelineMinWidth }}>
                  {/* Nhãn đầu/cuối trục căn vào trong (trước: cùng -50% nên "08:00" bị cắt còn ":00", "23:00" còn "23:"). */}
                  {hours.map((m, i) => (
                    <span
                      key={m}
                      className={`absolute top-2 ${i === 0 ? "ml-1.5" : i === hours.length - 1 ? "-translate-x-full -ml-1.5" : "-translate-x-1/2"}`}
                      style={{ left: `${((m - axisStart) / span) * 100}%` }}
                    >{fmtHour(m)}</span>
                  ))}
                </div>
              </div>
              {studios.map((std) => {
                const rowSessions = daySessions.filter((s) => s.studioId === std.id).sort((a, b) => a.startTime.localeCompare(b.startTime));
                const rowSlots = daySlots.filter((sl) => sl.studioId === std.id);
                const rowKey = `row_${std.id}`;
                const hovered = dragOverCellKey === rowKey;
                const rowLayout = layoutLanes(rowSlots, rowSessions);
                return (
                  <div key={std.id} className={`flex border-b border-[var(--border)]/60 last:border-b-0 transition-colors ${hovered ? "bg-[var(--accent)]/15" : "hover:bg-[var(--surface-elevated)]/20"}`}>
                    <div className="w-28 sm:w-44 shrink-0 p-2 sm:p-3 border-r border-[var(--border)] sticky left-0 bg-[var(--surface)] z-10">
                      <div className="flex items-center gap-2">
                        {/* Điện thoại (02/12): cột phòng 112px, bỏ ô biểu tượng — trước 176px ăn nửa màn 375px, trục giờ chỉ còn ~2 tiếng. */}
                        <span className="hidden sm:inline-flex p-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--accent-text)] shrink-0"><Building2 className="w-3.5 h-3.5" /></span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[var(--text)] truncate">{std.name}</p>
                          <p className="text-2xs text-[var(--text-muted)] font-mono">{std.roomNumber}</p>
                        </div>
                      </div>
                    </div>
                    <div
                      className="relative flex-1"
                      style={{ height: rowLayout.height, minWidth: timelineMinWidth }}
                      onDragOver={(e) => handleDragOver(e, rowKey)}
                      onDragLeave={(e) => handleDragLeave(e, rowKey)}
                      onDrop={(e) => handleDropOnStudioRow(e, std)}
                    >
                      {hours.map((m) => (
                        <span key={m} className="absolute top-0 bottom-0 border-l border-[var(--border)]/40" style={{ left: `${((m - axisStart) / span) * 100}%` }} />
                      ))}
                      {rowLayout.items.map((it) => renderLaneItem(it, rowLayout.laneH))}
                      {rowSessions.length === 0 && rowSlots.length === 0 && (
                        <span className="absolute inset-0 flex items-center justify-center text-2xs text-[var(--text-faint)] pointer-events-none">
                          {hovered ? "Thả vào đây để đổi phòng" : "Trống"}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              {(noRoomSessions.length > 0 || noRoomSlots.length > 0) && (
                <div className="flex border-t border-amber-900/60 bg-amber-950/20">
                  <div className="w-28 sm:w-44 shrink-0 p-2 sm:p-3 border-r border-[var(--border)] sticky left-0 bg-[var(--surface)] z-10">
                    <p className="text-xs font-bold text-amber-300">Chưa gán phòng</p>
                    <p className="text-2xs text-[var(--text-muted)]">mở ca → sửa phòng</p>
                  </div>
                  <div className="relative flex-1" style={{ height: noRoomLayout.height, minWidth: timelineMinWidth }}>
                    {noRoomLayout.items.map((it) => renderLaneItem(it, noRoomLayout.laneH))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* VIEW 4: TẢI LỊCH HOST — mỗi người một hàng trên trục giờ (scheduling/TalentLoadTimeline) */}
      {viewMode === "talent_workload" && (
        <TalentLoadTimeline
          date={selectedDate}
          sessions={sessions}
          talents={talents}
          talentFilter={selectedHostFilter}
          sessionMatches={matchesStudioBrandSearch}
          hasSessionFilter={selectedStudioFilter !== "ALL" || selectedBrandFilter !== "ALL" || searchQuery.trim() !== ""}
          searchQuery={searchQuery}
          onOpenSession={setSelectedSessionDetail}
        />
      )}


      {/* SESSION DETAIL MODAL */}
      {selectedSessionDetail && (
        <SessionWindow
          session={sessions.find((x) => x.id === selectedSessionDetail.id) ?? selectedSessionDetail}
          brand={brandById.get(selectedSessionDetail.brandId)}
          viewer={{ role: currentRole ?? "talent", myTalentId }}
          today={getTodayDateString()}
          allSessions={sessions}
          studios={studios}
          talents={talents}
          shiftSlots={shiftSlots}
          onClose={() => setSelectedSessionDetail(null)}
          onSessionsUpdated={onSessionsUpdated}
          onUpdateSession={onUpdateSession}
          onDeleteSession={onDeleteSession}
          onCancelSession={onCancelSession}
          onSetSessionExcluded={onSetSessionExcluded}
          onRequestDropout={onRequestDropout}
          onLogAudit={onLogAudit}
        />
      )}

      {selectedSlotDetail && (
        <SlotDetailModal
          slot={selectedSlotDetail}
          onClose={() => setSelectedSlotDetail(null)}
          talents={talents}
          registrations={shiftRegistrations}
          sessions={sessions}
          shiftSlots={shiftSlots}
          canManage={canManageSlots}
          myTalentId={myTalentId}
          onRegister={onRegisterSlot}
          onUnregister={onUnregisterSlot}
          onOpenRoster={onOpenRoster ? () => onOpenRoster(selectedSlotDetail.date, selectedSlotDetail.id) : undefined}
          onDeleteSlot={onDeleteSlot}
        />
      )}
    </div>
  );
};
