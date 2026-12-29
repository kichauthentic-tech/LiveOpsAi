import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Bot, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Copy, Send, Sparkles, X } from "lucide-react";
import { getBrandTheme } from "../lib/brandTheme";
import type { Brand, BrandChannel, BrandPlatformRate, BrandStudio, LiveSession, ShiftRegistration, ShiftSlot, Studio, Talent, TalentRateHistoryEntry, UserRole } from "../types";
import { PageHeader } from "./common/PageHeader";
import { RosterChat } from "./roster/RosterChat";
import { checkProposal, type ProposalRow } from "../lib/roster/chat/proposal";
import { ruleEnvOf, type RosterChatData } from "../lib/roster/chat/tools";
import { checkRuleProposal, type RuleProposalRow } from "../lib/roster/chat/ruleProposal";
import { useToast } from "../hooks/useToast";
import { useConfirm, usePrompt } from "../hooks/useConfirm";
import { errorMessage } from "../lib/errorMessage";
import { fmtVndShort } from "../lib/format";
import { talentShortName } from "../lib/talentName";
import { pickableTalents } from "../lib/talentStatus";
import { addDays, getTodayDate, isoWeekStart } from "../lib/dateUtils";
import { sumGmvByPlatform } from "../lib/platforms/perf";
import { cancelOpenSlot, reopenCancelledSlot, updateOpenSlotTime } from "../lib/db/shiftSlots";
import {
  fetchRosterChanges,
  fetchRosterDrafts,
  fetchRosterMonths,
  fetchRosterRules,
  fetchRosterWeeks,
  isRosterBackendMissing,
  publishRosterWeek,
  publishRosterRange,
  rosterMoveSession,
  rosterReassign,
  rosterReleaseRole,
  rosterReopenCancelled,
  rosterSetSegments,
  saveRosterDraft,
  setSlotNoAssistant,
  openSlotsForSignup,
  saveRosterDrafts,
  updateRosterRules,
  type RosterChange,
  type RosterDraft,
  type RosterMonth,
  type RosterWeek
} from "../lib/db/roster";
import type { BrandTalentRule, TermsPeriod } from "../lib/commercial/terms";
import { accountRevPerGmv } from "../lib/breakEven";
import { useCompanyPerHour } from "../lib/useCompanyPerHour";
import { inferRoleRows, type TalentBrandRole } from "../lib/roster/talentBrandRoles";
import { analyzeRoster, buildBrandRuleIndex, buildCancelledShifts, buildRosterShifts, channelKeyOf, DEFAULT_ROSTER_RULES, noAssistantBlock, shiftHours, type RosterIssue, type RosterRole, type RosterRules, type RosterShift } from "../lib/roster/rules";
import { buildFamiliarity, famOf, planCostCut, shiftCost, type CostMove, type RankContext, type RankMode } from "../lib/roster/candidates";
import { ShiftPanel, dayLabel } from "./roster/ShiftPanel";
import { CancelledShiftPanel } from "./roster/CancelledShiftPanel";
import { QuickAssign } from "./roster/QuickAssign";
import { buildVacancies } from "../lib/roster/vacancies";
import { useAssignmentLog } from "./roster/useAssignmentLog";
import { fetchEditorNames } from "../lib/db/rosterHistory";
import { buildHistoryIndex, pastSummary } from "../lib/roster/history";
import { ChangeLogPanel } from "./roster/ChangeLogPanel";
import { AbsencePanel, ChecksPanel, HoursCostPanel, MatrixPanel, RulesPanel, WeekGrid, type ChannelRow } from "./roster/panels";
import { PersonWeekGrid } from "./roster/PersonWeekGrid";
import { TriageQueue } from "./roster/TriageQueue";
import { NextDesk, nextMonthOf, useRosterDesk } from "./roster/MonthDesk";
import { MonthBadge, MonthStrip, fmtWhen, type MonthAction, type MonthCard } from "./roster/MonthStrip";
import { monthStatus } from "../lib/roster/monthStatus";
import { OpenMonthWizard } from "./roster/OpenMonthWizard";
import { BrandScheduleExportDialog } from "./roster/BrandScheduleExportDialog";
import { OpenSlotModal } from "./scheduling/OpenSlotModal";
import { MonthPlanPanel } from "./roster/MonthPlanPanel";
import { useMonthRules } from "../hooks/useMonthRules";
import { PersonRulesGrid } from "./roster/PersonRulesGrid";
import { hasContent, plannerInputsFromRules } from "../lib/roster/monthRules";
import { schedulePlatformsOfBrand } from "../lib/channels";
import { inferAutoCaps } from "../lib/roster/autoCaps";
import { PersonBar } from "./roster/PersonBar";
import { buildPersonRows, defaultRole, personLoad, personShiftMatch, planPersonBulk, registrationCounts, type BulkPlan } from "../lib/roster/byPerson";
import { buildPersonColors } from "../lib/roster/personColor";
import { WorkloadTable } from "./roster/WorkloadTable";
import { MonthReviewPanel } from "./roster/MonthReviewPanel";
import { DEFAULT_BOUNDS, GOALS, GOAL_HINT, GOAL_LABEL, applyPlanRows, buildBandStrength, buildHostChannelGmv, buildHostPerformance, buildHostPerformancePrevMonth, daysInMonth, personBounds, planMonth, releaseAutoFilled, releaseRoleViolations, type AutoFill, type MonthBounds, type PlanGoal, type PlanTuning } from "../lib/roster/monthPlanner";
import type { EngineParams } from "../lib/scheduling/engineParams";
import { platformOf, type ReportPlatform, type SchedulePlatform } from "../lib/reportPlatform";
import { FeatureOffNote } from "./common/FeatureOffNote";
import { InfoDot } from "./common/InfoDot";
import { changeReasonChoices, effectiveChangeReason } from "../lib/scheduling/changeReasons";

// Điều Phối Lịch Live (0175/0176, 13/10). Quy trình tuần user chốt: Kế Hoạch Tháng chốt ⇒ ca mở → trainer đặt HẠN ĐĂNG KÝ → host/trợ báo rảnh
// (tab Đăng Ký Ca) → trainer xếp NHÁP ở đây (talent/brand không thấy) → "Công bố tuần": chốt cả tuần trong một transaction, mỗi người
// một tin. Sau công bố, đổi người / dời giờ phải có lý do (nhật ký roster_changes). Quá 48 giờ/tuần là luật chặn; còn lại cảnh báo.
// Đợt 1 (24/10, đổi tên từ Bàn Trainer): thêm hai chế độ theo tháng trước lưới tuần — "Tháng này" (giờ live thật so cam kết, hao hụt,
// việc nên làm) và "Tháng sau" (mọi kênh × 6 bước mở lịch, giờ cần mở theo hao hụt kênh). Vẽ ở roster/MonthDesk.tsx.

interface Props {
  sessions: LiveSession[];
  /** Toàn bộ ca công ty (không lọc) — biết account nào đang chạy + giờ lịch của nó để chia phí quản lý account cho mức Hoà vốn. */
  allSessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  shiftRegistrations: ShiftRegistration[];
  talents: Talent[];
  talentRateHistory: TalentRateHistoryEntry[];
  /** Điều khoản về host với brand (0191) — cảnh báo khi xếp host brand không nhận / độc quyền brand khác. */
  talentRules?: BrandTalentRule[];
  /** Vai được xếp theo brand (0221) — Tự fill / gợi ý / cảnh báo lịch. */
  talentBrandRoles?: TalentBrandRole[];
  brandChannels: BrandChannel[];
  brandStudios: BrandStudio[];
  studios: Studio[];
  brands: Brand[];
  currentRole: UserRole;
  currentUserId?: string;
  onCreateSlot: (slot: ShiftSlot) => Promise<boolean>;
  onDeleteSlot: (id: string) => Promise<void>;
  /** Slot id của mọi dòng kế hoạch ĐÃ CHỐT (App: planTargetsBySlotId) — ca mở huỷ ở Điều Phối chỉ vẽ gạch ngang khi còn dòng kế hoạch. */
  planSlotIds?: { has(slotId: string): boolean };
  onCancelSession: (id: string, reason: string, reopenSlot?: boolean) => Promise<boolean>;
  /** Chốt một ca mở ngay (finalize_shift_slot) — cửa chốt lẻ duy nhất từ 21/11 (Đợt 2 gom việc trên ca). */
  onFinalizeSlot: (slot: ShiftSlot, hostId: string, coHostId: string | null) => Promise<LiveSession | null>;
  /** Màn khác bấm "Xếp người ở Điều Phối": mở đúng tuần, chọn sẵn ca mở (n đổi mỗi lần bấm). `view: "short"` = mở thẳng view Ca thiếu người
   *  (link cũ /ca-thieu-nguoi của module sidebar đã gộp vào đây 06/12). */
  focus?: { date?: string; slotId?: string; n: number } | null;
  /** Nút "Ca thiếu người · n" mở module sidebar Ca thiếu người (07/12: user muốn module riêng, Điều Phối chỉ giữ nút) ở tháng đang xem. */
  onOpenVacancies?: (month: string) => void;
  /** Nạp lại ca + ca mở + đăng ký sau khi DB đổi lịch (công bố, đổi người, dời giờ). */
  onScheduleChanged: () => Promise<void>;
  onSessionUpdated: (s: LiveSession) => void;
  onSlotUpdated: (s: ShiftSlot) => void;
  engineParams: EngineParams;
  onOpenMonthPlan?: (brandId: string, platform: SchedulePlatform) => void;
  onOpenCrm?: (brandId: string, platform: SchedulePlatform) => void;
  /** Quyền manage_month_plan (0180) — nút mở Kế Hoạch Tháng ở màn "Mở lịch tháng sau". */
  canOpenMonthPlan?: boolean;
  /** Mốc hoà vốn ở ngăn ca (06/12): điều khoản + % hoàn để ra doanh thu trên 1 đồng GMV của account % NMV. */
  termPeriods?: TermsPeriod[] | null;
  brandPlatformRates?: BrandPlatformRate[];
}

// Bản gọn (đợt 1, 25/10 — user chốt cả 4 điểm theo demo https://claude.ai/artifact/6YoM6U3rE89iGcSNESPUyq): bỏ 3 chế độ
// Tháng này / Tháng sau / Tuần và 6 tab con. Một màn: dải trạng thái theo tháng (MonthStrip) + "Việc cần làm" (mỗi việc một nút)
// + lưới tuần có giờ tháng cạnh mỗi kênh. Các màn phụ (Kiểm lịch, Báo nghỉ theo người, Ma trận kênh, Giờ & chi phí, Luật & nhật
// ký, giờ từng kênh tháng này, mở lịch tháng sau) mở dưới lưới từ menu "Thêm" hoặc từ nút của thẻ tháng.
// Đợt 3 (07/12): màn phụ mở thành NGĂN BÊN PHẢI (không rơi xuống đáy trang); "Tổng kết tháng theo người" vào đây thay vì luôn mở dưới lưới.
type Section = "plan" | "people" | "next" | "checks" | "absence" | "matrix" | "hours" | "rules";
const MORE_GROUPS: { title: string; items: { id: Section; label: string }[] }[] = [
  {
    title: "Lập lịch & Luật",
    items: [
      { id: "next", label: "Mở lịch tháng sau (từng kênh)" },
      { id: "people", label: "Luật đặt giờ từng người" },
      { id: "absence", label: "Báo nghỉ theo người" },
      { id: "rules", label: "Luật & nhật ký" }
    ]
  },
  {
    title: "Phân tích & Kiểm tra",
    items: [
      { id: "hours", label: "Tải & Chi phí nhân sự" },
      { id: "checks", label: "Kiểm tra lịch (mọi lỗi + cảnh báo)" },
      { id: "matrix", label: "Ma trận kênh" },
      { id: "plan", label: "So sánh 3 mục tiêu xếp tháng" }
    ]
  }
];
const SECTION_TITLE: Record<Section, string> = {
  plan: "So sánh 3 mục tiêu xếp tháng",
  people: "Luật đặt giờ từng người",
  next: "Mở lịch tháng sau",
  checks: "Kiểm tra lịch",
  absence: "Báo nghỉ theo người",
  matrix: "Ma trận kênh",
  hours: "Tải & Chi phí nhân sự",
  rules: "Luật & nhật ký"
};

const STAFF: UserRole[] = ["ceo", "admin", "operations", "trainer"];
/** Từ 0234 trùng giờ người không chặn công bố — nêu đích danh trong hộp xác nhận để sửa sau. */
const clashNotice = (list: readonly RosterIssue[]) =>
  list.length === 0 ? "" : `⚠ ${list.length} lượt trùng người (sửa sau): ${list.slice(0, 6).map((i) => i.text).join("; ")}${list.length > 6 ? "…" : ""}.`;
const loadMode = (): RankMode => {
  try {
    const m = localStorage.getItem("roster.mode");
    return m === "cost" || m === "gmv" ? m : "balance";
  } catch {
    return "balance";
  }
};

export const RosterBoard: React.FC<Props> = (p) => {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const canWrite = STAFF.includes(p.currentRole);
  const [weekStart, setWeekStart] = useState(() => isoWeekStart(addDays(getTodayDate(), 7)));
  // 06/11: lịch xếp theo THÁNG — chọn tháng trước rồi tới tuần trong tháng; lưới chỉ vẽ ngày của tháng đang chọn
  // (tuần vắt hai tháng không còn trộn ca tháng trước vào). Mặc định: tháng chứa thứ Năm của tuần tới.
  const [viewMonth, setViewMonth] = useState(() => addDays(isoWeekStart(addDays(getTodayDate(), 7)), 3).slice(0, 7));
  const [section, setSectionState] = useState<Section | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const openSection = (s: Section | null) => {
    setSectionState(s);
    if (moreRef.current) moreRef.current.open = false;
  };
  useEffect(() => {
    if (!section) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[aria-label="Chi tiết ca"]')) setSectionState(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [section]);
  const [months, setMonths] = useState<RosterMonth[]>([]);
  // Đợt 2 (25/10): "Mở lịch tháng sau" 3 bước trong module (thay việc phải sang Kế Hoạch Tháng từng kênh).
  const [wizardOpen, setWizardOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // Xếp nháp theo mục tiêu (01/11): phạm vi theo mốc chốt (ngày 1–15 ~ ngày 20, cả tháng ~ ngày 25), mục tiêu, giờ tối thiểu/tối đa.
  const [goal, setGoal] = useState<PlanGoal>(() => {
    try {
      const g = localStorage.getItem("roster.goal");
      return g === "performance" || g === "cost" ? g : "balance";
    } catch {
      return "balance";
    }
  });
  const [scope, setScope] = useState<"half" | "half2" | "full">(() => (Number(getTodayDate().slice(8, 10)) < 16 ? "half" : Number(getTodayDate().slice(8, 10)) < 25 ? "half2" : "full"));
  const [bounds, setBounds] = useState<MonthBounds>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("roster.bounds") ?? "null");
      if (raw?.host && raw?.co_host) return raw as MonthBounds;
    } catch {
      /* mặc định */
    }
    return DEFAULT_BOUNDS;
  });
  // Luật đặt giờ THEO THÁNG × người × vai (0229): trần giờ tháng/nửa đầu/vai/brand/làn, loại ngày, ca đêm. Tháng đã qua tự khoá.
  const monthRules = useMonthRules(viewMonth);
  const bandStrength = useMemo(() => buildBandStrength(p.sessions, getTodayDate()), [p.sessions]);
  // Mặc định mọi người có trần giờ TỰ SUY từ 3 tháng đã qua (để chia đợt); cam kết nhập tay (ngoại lệ) ghi đè.
  const autoCaps = useMemo(() => inferAutoCaps(p.sessions, p.talents, getTodayDate(), bounds, p.engineParams.rosterAutoCapSlack), [p.sessions, p.talents, bounds, p.engineParams.rosterAutoCapSlack]);
  const tuning = useMemo<PlanTuning>(() => {
    const soft = Object.fromEntries(Object.entries(autoCaps).map(([id, c]) => [id, { monthMax: c.monthMax, soft: true }]));
    const fromRules = plannerInputsFromRules(monthRules.rules);
    return { params: p.engineParams, personCaps: { ...soft, ...fromRules.personCaps }, monthRules: fromRules.monthRules, bandStrength };
  }, [p.engineParams, autoCaps, monthRules.rules, bandStrength]);
  // Ô nháp do bộ xếp tự fill (slotId → người). Ô Trainer đã đổi tay khác giá trị này nên không bị ghi đè lần sau. Lưu theo trình duyệt.
  const [auto, setAuto] = useState<AutoFill>(() => {
    try {
      return JSON.parse(localStorage.getItem("roster.autofill") ?? "{}") as AutoFill;
    } catch {
      return {};
    }
  });
  const [planNote, setPlanNote] = useState<string | null>(null);
  const [monthsNonce, setMonthsNonce] = useState(0);
  const [mode, setMode] = useState<RankMode>(loadMode);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // "Xếp theo người" (17/11): làm ngay trên lưới tuần — chọn người + vai ⇒ lưới tô sáng, bấm ô để xếp / bỏ. Không có danh sách ca riêng.
  const [moreStats, setMoreStats] = useState(false);
  const [autoFillOpen, setAutoFillOpen] = useState(false);
  const [workloadRole, setWorkloadRole] = useState<"host" | "assistant">("host");
  const [hoursTab, setHoursTab] = useState<"month" | "week" | "review">("month");
  const [statusFilter, setStatusFilter] = useState<"all" | "short" | "issues" | "draft">("all");
  const [viewMode, setViewMode] = useState<"channel" | "person">("channel");
  const [showEmptyChannels, setShowEmptyChannels] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // Tách riêng phạm vi Công bố khỏi `scope` của Tự xếp / Khối lượng; mặc định thông minh theo tháng đang xem.
  const [publishScope, setPublishScope] = useState<"week" | "half" | "half2" | "full">(() =>
    addDays(isoWeekStart(addDays(getTodayDate(), 7)), 3).slice(0, 7) > getTodayDate().slice(0, 7) ? "half" : "week"
  );
  const [personId, setPersonId] = useState("");
  const [personMode, setPersonMode] = useState<"find" | "xep">("find");
  const [personRole, setPersonRole] = useState<RosterRole | null>(null);
  // Lọc lưới theo brand (mặc định Tất cả). Chỉ ảnh hưởng cách hiển thị lưới, giờ/luật vẫn tính mọi brand.
  const [brandView, setBrandView] = useState<string>("all");
  // View "Ca thiếu người" (06/12: gộp module sidebar vào đây — một màn): thay lưới tuần bằng thẻ ngày các ca còn trống vai.
  // Ô đổi người cạnh thẻ ca / ô ca (Đợt 1, 06/12).
  const [quick, setQuick] = useState<{ key: string; role: RosterRole; rect: DOMRect } | null>(null);
  const [busy, setBusy] = useState(false);
  const [weeks, setWeeks] = useState<RosterWeek[]>([]);
  const [drafts, setDrafts] = useState<RosterDraft[]>([]);
  const [rules, setRules] = useState<RosterRules>(DEFAULT_ROSTER_RULES);
  const [backendMissing, setBackendMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [costLimit, setCostLimit] = useState(10);
  const [costPlan, setCostPlan] = useState<{ moves: CostMove[]; save: number; shifts: RosterShift[] } | null>(null);
  const [changes, setChanges] = useState<RosterChange[] | null>(null);
  const [changesNonce, setChangesNonce] = useState(0);
  const [editors, setEditors] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (section !== "rules") return;
    let cancelled = false;
    fetchEditorNames(new Date(Date.now() - 30 * 86400000).toISOString())
      .then((m) => !cancelled && setEditors(m))
      .catch((e) => console.error("Không tải được tên người đổi:", e));
    fetchRosterChanges(new Date(Date.now() - 30 * 86400000).toISOString())
      .then((c) => !cancelled && setChanges(c))
      .catch(() => !cancelled && setChanges([]));
    return () => {
      cancelled = true;
    };
  }, [section, changesNonce]);
  // Hạn đăng ký theo tháng (0180) cho dải tháng. Đọc lại khi đóng màn "Mở lịch tháng sau" (nơi đặt hạn).
  useEffect(() => {
    let cancelled = false;
    fetchRosterMonths(getTodayDate().slice(0, 7))
      .then((m) => !cancelled && setMonths(m))
      .catch(() => !cancelled && setMonths([]));
    return () => {
      cancelled = true;
    };
  }, [monthsNonce]);

  const applyRosterError = useCallback((e: unknown) => {
    if (isRosterBackendMissing(e)) setBackendMissing(true);
    else setLoadError(errorMessage(e));
  }, []);
  const applyRoster = useCallback(([w, d, r]: [RosterWeek[], RosterDraft[], RosterRules]) => {
    setWeeks(w);
    setDrafts(d);
    setRules(r);
    setBackendMissing(false);
    setLoadError(null);
  }, []);
  const loadRoster = () => Promise.all([fetchRosterWeeks(addDays(isoWeekStart(getTodayDate()), -7)), fetchRosterDrafts(), fetchRosterRules()]);
  const reloadRoster = async () => {
    try {
      applyRoster(await loadRoster());
    } catch (e) {
      applyRosterError(e);
    }
  };
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchRosterWeeks(addDays(isoWeekStart(getTodayDate()), -7)), fetchRosterDrafts(), fetchRosterRules()])
      .then((r) => !cancelled && applyRoster(r))
      .catch((e) => !cancelled && applyRosterError(e));
    return () => {
      cancelled = true;
    };
  }, [applyRoster, applyRosterError]);

  const readOnly = !canWrite || backendMissing;
  const weekEnd = addDays(weekStart, 6);
  const goMonth = (delta: number) => {
    const [y, m] = viewMonth.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    const next = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const now = getTodayDate();
    setViewMonth(next);
    setWeekStart(isoWeekStart(now.slice(0, 7) === next ? now : `${next}-01`));
    setPublishScope(next > now.slice(0, 7) ? "half" : "week");
    setSelectedKey(null);
    setCostPlan(null);
  };
  /** Các tuần (thứ Hai) chạm tháng đang xem, kèm nhãn ngày trong tháng ("1–6", "7–13"…). */
  const monthWeeks = useMemo(() => {
    const first = `${viewMonth}-01`;
    const last = `${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`;
    const out: { start: string; label: string }[] = [];
    for (let w = isoWeekStart(first); w <= last; w = addDays(w, 7)) {
      const a = w < first ? first : w;
      const b = addDays(w, 6) > last ? last : addDays(w, 6);
      out.push({ start: w, label: a === b ? String(Number(a.slice(8))) : `${Number(a.slice(8))}–${Number(b.slice(8))}` });
    }
    return out;
  }, [viewMonth]);

  const talentById = useMemo(() => new Map(p.talents.map((t) => [t.id, t])), [p.talents]);
  const nameOf = useCallback((id: string) => talentShortName(talentById.get(id)) || "?", [talentById]);
  const fam = useMemo(() => buildFamiliarity(p.sessions, weekStart), [p.sessions, weekStart]);
  const familiar = useCallback((tid: string, ck: string) => {
    const f = famOf(fam, tid, ck);
    return f.host + f.co;
  }, [fam]);

  // Tuần trước + tuần đang xem (bắt khoảng nghỉ / chuỗi ngày qua tuần) + 1 ngày sau (ca qua đêm CN).
  const shifts = useMemo(
    () => buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(weekStart, -7), addDays(weekEnd, 1)),
    [p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, weekStart, weekEnd]
  );
  const cancelledWk = useMemo(() => buildCancelledShifts(p.sessions, weekStart, weekEnd, p.shiftSlots, p.planSlotIds), [p.sessions, p.shiftSlots, p.planSlotIds, weekStart, weekEnd]);
  const personColors = useMemo(() => buildPersonColors(p.talents), [p.talents]);
  const inferredRoles = useMemo(() => inferRoleRows(p.sessions), [p.sessions]);
  const brandRules = useMemo(
    () => ((p.talentRules?.length ?? 0) > 0 || (p.talentBrandRoles?.length ?? 0) > 0 || inferredRoles.length > 0 ? buildBrandRuleIndex(p.talentRules ?? [], (id) => p.brands.find((b) => b.id === id)?.name ?? "brand", p.talentBrandRoles ?? [], inferredRoles) : undefined),
    [p.talentRules, p.talentBrandRoles, p.brands, inferredRoles]
  );
  // Lịch sử xếp người (0252): sổ của tháng đang xem ± 7 ngày; ca / nháp đổi thì tải thêm dòng mới.
  const logSignal = useMemo(() => ({ drafts, sessions: p.sessions, slots: p.shiftSlots }), [drafts, p.sessions, p.shiftSlots]);
  const assignmentLog = useAssignmentLog(addDays(`${viewMonth}-01`, -7), addDays(`${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`, 7), logSignal);
  const historyOf = useMemo(() => {
    const live = new Set<string>();
    for (const s of p.sessions) if (s.status !== "Cancelled") live.add(s.id);
    for (const sl of p.shiftSlots) if (sl.status !== "cancelled") live.add(sl.id);
    return buildHistoryIndex(assignmentLog, live);
  }, [assignmentLog, p.sessions, p.shiftSlots]);
  const pastOf = useCallback((s: RosterShift) => pastSummary(historyOf(s), s.hostId, s.coHostId, nameOf), [historyOf, nameOf]);
  const analysis = useMemo(() => analyzeRoster(shifts, rules, weekStart, nameOf, familiar, brandRules), [shifts, rules, weekStart, nameOf, familiar, brandRules]);
  const hostPerf = useMemo(() => buildHostPerformance(p.sessions, getTodayDate()), [p.sessions]);
  const hostChGmv = useMemo(() => buildHostChannelGmv(p.sessions, getTodayDate()), [p.sessions]);
  const ctx: RankContext = useMemo(
    () => ({ shifts, rules, weekStart, fam, talents: p.talents, history: p.talentRateHistory, mode, nameOf, brandRules, perf: hostPerf, chGmv: hostChGmv, monthRules: tuning.monthRules }),
    [shifts, rules, weekStart, fam, p.talents, p.talentRateHistory, mode, nameOf, brandRules, hostPerf, hostChGmv, tuning.monthRules]
  );
  const wk = useMemo(() => shifts.filter((s) => s.date >= weekStart && s.date <= weekEnd), [shifts, weekStart, weekEnd]);
  // Cả tháng đang xem để đếm số ca đã đăng ký của từng người trong nút "Xếp theo người" + đếm số ca theo tuần.
  const monthShifts = useMemo(
    () => buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(`${viewMonth}-01`, -7), addDays(`${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`, 1)),
    [p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, viewMonth]
  );

  const brandNameById = useMemo(() => new Map(p.brands.map((b) => [b.id, b.name])), [p.brands]);
  const channels: ChannelRow[] = useMemo(() => {
    const rows = new Map<string, ChannelRow>();
    for (const c of p.brandChannels) {
      // Brand không còn trong danh sách hiển thị (đã ẩn / ngừng hợp tác) ⇒ không vẽ dòng kênh không tên.
      if (c.status !== "active" || !brandNameById.has(c.brandId)) continue;
      rows.set(channelKeyOf(c.brandId, c.platform), { key: channelKeyOf(c.brandId, c.platform), brandId: c.brandId, brandName: brandNameById.get(c.brandId) ?? "", platform: c.platform });
    }
    for (const s of [...wk, ...cancelledWk]) if (!rows.has(s.channelKey)) rows.set(s.channelKey, { key: s.channelKey, brandId: s.brandId, brandName: s.brandName, platform: s.platform });
    return [...rows.values()].sort((a, b) => a.brandName.localeCompare(b.brandName) || (a.platform === b.platform ? 0 : a.platform.toLowerCase() === "tiktok" ? -1 : b.platform.toLowerCase() === "tiktok" ? 1 : a.platform.localeCompare(b.platform)));
  }, [p.brandChannels, brandNameById, wk, cancelledWk]);

  // Lọc theo người: "find" = chỉ ca đang giữ (host/trợ); "xep" = cả ca đã đăng ký để bấm xếp/bỏ trên lưới.
  const filterPid = personId;
  const mineOf = useCallback((s: RosterShift) => personShiftMatch(s, filterPid, personMode), [filterPid, personMode]);
  // Bộ lọc nhanh theo trạng thái ca ngay trên lưới (Tất cả / Thiếu người / Có lỗi / Nháp).
  const isShortShift = useCallback((s: RosterShift) => !s.hostId || (!s.coHostId && !s.noAssistant), []);
  const hasIssueShift = useCallback((s: RosterShift) => (analysis.byShift.get(s.key)?.length ?? 0) > 0, [analysis]);
  const isDraftShift = useCallback((s: RosterShift) => s.kind === "open" && s.drafted, []);
  const wkBase = useMemo(() => (filterPid ? wk.filter(mineOf) : wk), [wk, filterPid, mineOf]);
  const statusCounts = useMemo(() => {
    let short = 0, issues = 0, draft = 0;
    for (const s of wkBase) {
      if (isShortShift(s)) short++;
      if (hasIssueShift(s)) issues++;
      if (isDraftShift(s)) draft++;
    }
    return { all: wkBase.length, short, issues, draft };
  }, [wkBase, isShortShift, hasIssueShift, isDraftShift]);
  const wkGrid = useMemo(() => {
    if (statusFilter === "short") return wkBase.filter(isShortShift);
    if (statusFilter === "issues") return wkBase.filter(hasIssueShift);
    if (statusFilter === "draft") return wkBase.filter(isDraftShift);
    return wkBase;
  }, [wkBase, statusFilter, isShortShift, hasIssueShift, isDraftShift]);
  // Số ca của người đang lọc theo từng tuần (nhãn tab tuần) — trong tháng đang xem, bỏ ca huỷ.
  const weekCounts = useMemo(() => {
    if (!filterPid) return null;
    const out = new Map<string, number>();
    for (const s of monthShifts) {
      if (s.cancelled || !s.date.startsWith(viewMonth) || !mineOf(s)) continue;
      const w = isoWeekStart(s.date);
      out.set(w, (out.get(w) ?? 0) + 1);
    }
    return out;
  }, [filterPid, monthShifts, viewMonth, mineOf]);
  // Số trên nút "Ca thiếu người" = số ô của module sidebar ở tháng đang xem (mặc định module: gồm ca mở chưa ai xếp, ca chốt có ca chờ ĐK).
  const shortCount = useMemo(() => {
    const t = getTodayDate();
    const monthEnd = `${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`;
    if (monthEnd < t) return 0;
    const all = buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, t, monthEnd);
    return buildVacancies(all, { today: t, from: `${viewMonth}-01`, to: monthEnd, includeUnplanned: true }).length;
  }, [p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, viewMonth]);
  const cancelledGrid = useMemo(() => (statusFilter !== "all" ? [] : filterPid ? cancelledWk.filter(mineOf) : cancelledWk), [cancelledWk, filterPid, mineOf, statusFilter]);
  const channelsByBrand = useMemo(() => (brandView === "all" || !channels.some((c) => c.brandId === brandView) ? channels : channels.filter((c) => c.brandId === brandView)), [channels, brandView]);
  const emptyChannelCount = useMemo(
    () => channelsByBrand.filter((c) => !wkGrid.some((s) => s.channelKey === c.key) && !cancelledGrid.some((s) => s.channelKey === c.key)).length,
    [channelsByBrand, wkGrid, cancelledGrid]
  );
  const gridChannels = useMemo(() => {
    const hideEmpty = !showEmptyChannels || !!filterPid || statusFilter !== "all";
    return hideEmpty ? channelsByBrand.filter((c) => wkGrid.some((s) => s.channelKey === c.key) || cancelledGrid.some((s) => s.channelKey === c.key)) : channelsByBrand;
  }, [channelsByBrand, showEmptyChannels, filterPid, statusFilter, wkGrid, cancelledGrid]);
  const gridBrands = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of channels) if (c.brandName) seen.set(c.brandId, c.brandName);
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [channels]);

  // Brand + sàn của từng brand cho lưới luật (nhóm cột theo brand).
  const ruleBrands = useMemo(() => gridBrands.map((b) => ({ id: b.id, name: b.name, platforms: schedulePlatformsOfBrand(p.brandChannels, b.id, false) as string[] })).filter((b) => b.platforms.length > 0), [gridBrands, p.brandChannels]);

  const showCost = p.talents.some((t) => t.ratePerHour > 0 || t.assistantRatePerHour > 0 || t.ratePerSession > 0) || p.talentRateHistory.length > 0;
  const companyPerHourOf = useCompanyPerHour(p.allSessions, showCost);
  const weekIssues = analysis.issues;
  const blocks = weekIssues.filter((i) => i.severity === "block");
  const warns = weekIssues.filter((i) => i.severity === "warn");
  const overWeek = warns.filter((i) => i.code === "week_over");
  const openShifts = wk.filter((s) => s.kind === "open");
  // 0207: nháp có host mà chưa trợ / No Asst KHÔNG công bố (RPC bỏ qua, ca vẫn mở cho talent đăng ký trợ) ⇒ đếm riêng.
  const holdCoShifts = openShifts.filter((s) => s.drafted && !!s.hostId && !s.coHostId && !s.noAssistant);
  const publishableShifts = openShifts.filter((s) => s.drafted && !!s.hostId);
  const draftedCount = publishableShifts.length;
  const outsideDrafts = publishableShifts.filter((s) => s.date.slice(0, 7) !== viewMonth).length;
  const weekCost = wk.reduce((s, x) => s + shiftCost(x, p.talents, p.talentRateHistory).amount, 0);
  const costMissing = wk.filter((x) => shiftCost(x, p.talents, p.talentRateHistory).missing).length;
  const selected = selectedKey ? shifts.find((s) => s.key === selectedKey) ?? null : null;
  const selectedCancelled = selectedKey?.startsWith("x:") ? cancelledWk.find((s) => s.key === selectedKey) ?? null : null;

  // ---- số theo tháng (dải tháng + giờ cạnh kênh + việc cần làm) ----
  const today = getTodayDate();
  const deskProps = {
    today,
    sessions: p.sessions,
    shiftSlots: p.shiftSlots,
    brands: p.brands,
    brandChannels: p.brandChannels,
    engineParams: p.engineParams,
    currentRole: p.currentRole,
    onOpenMonthPlan: p.onOpenMonthPlan,
    onOpenCrm: p.onOpenCrm,
    canOpenMonthPlan: p.canOpenMonthPlan,
    canWrite: !readOnly
  };
  const desk = useRosterDesk({ ...deskProps, registrations: p.shiftRegistrations, drafts, weeks });
  // GMV/giờ theo KÊNH (brand × sàn) 28 ngày gần nhất — nền cho GMV ước tính của tuần. Không chia theo host (hiệu suất host phần lớn là nhiễu).
  const chGmvPerHour = useMemo(() => {
    const from = addDays(today, -28);
    const byCh = new Map<string, LiveSession[]>();
    for (const x of p.sessions) {
      if (x.status === "Cancelled" || x.date < from || x.date >= today || !(x.actualGmv > 0) || shiftHours(x) <= 0) continue;
      const k = channelKeyOf(x.brandId, x.platform);
      byCh.set(k, [...(byCh.get(k) ?? []), x]);
    }
    const out = new Map<string, number>();
    for (const [k, rows] of byCh) {
      // Mỗi nhóm là MỘT kênh brand × sàn nên cộng không lẫn hai sàn.
      const gmv = sumGmvByPlatform(rows)[rows[0].platform as ReportPlatform] ?? 0;
      const hrs = rows.map(shiftHours).reduce((u, v) => u + v, 0);
      if (hrs >= 10) out.set(k, gmv / hrs);
    }
    return out;
  }, [p.sessions, today]);
  // Thanh chỉ số của phạm vi đang xem (brand đang chọn hoặc tất cả): giờ tháng, chi phí tuần, độ phủ ca, độ tập trung giờ trong tuần.
  const brandStats = useMemo(() => {
    const inScope = (s: { brandId: string }) => brandView === "all" || !channels.some((c) => c.brandId === brandView) || s.brandId === brandView;
    const ws = wk.filter(inScope);
    const hours = new Map<string, number>();
    let filled = 0, cost = 0, missing = 0, noRate = 0;
    const gmv: Record<"TikTok" | "Shopee", number> = { TikTok: 0, Shopee: 0 };
    for (const s of ws) {
      const h = shiftHours(s);
      const r = chGmvPerHour.get(s.channelKey);
      if (r) gmv[platformOf(s)] += r * h;
      else noRate++;
      for (const id of [s.hostId, s.coHostId]) if (id) hours.set(id, (hours.get(id) ?? 0) + h);
      if (s.hostId && (s.coHostId || s.noAssistant)) filled++;
      const c = shiftCost(s, p.talents, p.talentRateHistory);
      cost += c.amount;
      if (c.missing) missing++;
    }
    const sorted = [...hours.values()].sort((a, b) => b - a);
    const total = sorted.reduce((a, b) => a + b, 0);
    const top = (n: number) => (total > 0 ? Math.round((sorted.slice(0, n).reduce((a, b) => a + b, 0) / total) * 100) : 0);
    const month = viewMonth === desk.month ? desk.nowRows.filter((r) => inScope(r)) : [];
    const done = month.reduce((a, r) => a + r.h.delivered, 0);
    const planned = month.reduce((a, r) => a + r.h.scheduled + r.h.open, 0);
    const committed = month.reduce((a, r) => a + r.committed, 0);
    return { gmv, noRate, shifts: ws.length, filled, cost, missing, people: hours.size, top1: top(1), top3: top(3), done, planned, committed, hasMonth: month.length > 0 };
  }, [wk, brandView, channels, p.talents, p.talentRateHistory, viewMonth, desk.month, desk.nowRows, chGmvPerHour]);

  const m0 = desk.month, m1 = desk.next, m2 = nextMonthOf(m1);
  const wizardChannels = useMemo(
    () =>
      // Website (sàn chỉ lịch) không có cam kết giờ / kế hoạch tháng nên không qua trình mở tháng: xếp bằng "Thêm ca mở" + lưới tuần.
      desk.nextRows.filter((r): r is typeof r & { platform: ReportPlatform } => r.platform !== "Website").map((r) => ({
        brandId: r.brandId,
        platform: r.platform,
        brandName: r.brandName,
        shrink: r.shrink,
        prevHours: desk.nowRows.find((x) => x.brandId === r.brandId && x.platform === r.platform)?.committed ?? 0
      })),
    [desk.nextRows, desk.nowRows]
  );
  const openWizard = () => {
    if (desk.loading) {
      showToast("Đang tính số các kênh, thử lại sau vài giây.");
      return;
    }
    setWizardOpen(true);
  };
  const nowIso = new Date().toISOString();
  const statusOf = useCallback(
    (month: string) =>
      monthStatus({ month, today, now: nowIso, sessions: p.sessions, slots: p.shiftSlots, registrations: p.shiftRegistrations, drafts, weeks, milestones: months.find((m) => m.month === month) }),
    // nowIso đổi mỗi lần vẽ — chỉ dùng để so với hạn đăng ký, không cần vào deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today, p.sessions, p.shiftSlots, p.shiftRegistrations, drafts, weeks, months]
  );
  const st0 = useMemo(() => statusOf(m0), [statusOf, m0]);
  const st1 = useMemo(() => statusOf(m1), [statusOf, m1]);
  const st2 = useMemo(() => statusOf(m2), [statusOf, m2]);
  const short = desk.nowRows.filter((r) => r.verdict && r.verdict.add > 0.5).sort((a, b) => b.verdict!.add - a.verdict!.add);
  const monthEndDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  const daysLeft = monthEndDay(m0) - Number(today.slice(8, 10)) + 1;
  const daysToNext = daysLeft;
  const noCommitNext = desk.nextRows.filter((r) => r.r.step === "commit").length;
  const monthCards: MonthCard[] = [
    { status: st0, liveText: desk.loading ? "Đang tính giờ các kênh…" : `Còn ${daysLeft} ngày · ${short.length ? `${short.length} kênh thiếu giờ` : "các kênh đủ giờ"}` },
    { status: st1, noneText: desk.loading ? undefined : `Còn ${daysToNext} ngày tới ngày 1 · ${noCommitNext}/${desk.nextRows.length} kênh chưa có giờ cam kết.` },
    { status: st2, later: true }
  ];
  // Đợt 3 (07/12): màn tự đổi theo trạng thái tháng đang xem — tháng đang nhận đăng ký / xếp người / chờ công bố mới hiện hàng
  // Tự fill + nút Công bố theo phạm vi; tháng đã chốt (đang live, xong, đã qua, chưa mở ca) chỉ còn lưới để sửa lịch.
  const viewCard: MonthCard = monthCards.find((c) => c.status.month === viewMonth) ?? { status: statusOf(viewMonth) };
  const sameCh = (ch: ChannelRow) => (r: { brandId: string; platform: string }) => r.brandId === ch.brandId && r.platform === ch.platform;
  const channelMeta = (ch: ChannelRow): React.ReactNode => {
    if (viewMonth === m0) {
      const r = desk.nowRows.find(sameCh(ch));
      if (!r) return null;
      const h = r.h;
      const sum = Math.round(h.delivered + h.scheduled + h.open);
      const total = Math.max(r.committed, h.delivered + h.scheduled + h.open, 1);
      const w = (v: number) => `${Math.min(100, (v / total) * 100)}%`;
      const tip = `Đã live ${Math.round(h.delivered)}h + còn lịch ${Math.round(h.scheduled + h.open)}h${r.committed > 0 ? ` / cam kết ${Math.round(r.committed)}h` : ""}${r.verdict ? ` · ${r.verdict.text}` : ""}`;
      return (
        <span className="mt-1 block space-y-0.5" title={tip}>
          <span className="flex h-1 rounded-full bg-[var(--surface-base)] overflow-hidden">
            <i className="block bg-[var(--success)]" style={{ width: w(h.delivered) }} />
            <i className="block bg-[var(--success)] opacity-40" style={{ width: w(h.scheduled + h.open) }} />
          </span>
          <span className="flex items-center justify-between gap-1 text-2xs tabular-nums text-[var(--text-muted)]">
            <span>{sum}{r.committed > 0 ? `/${Math.round(r.committed)}h` : "h"}</span>
            {r.verdict && <span className={`font-bold ${r.verdict.tone === "bad" ? "text-[var(--danger)]" : r.verdict.tone === "good" ? "text-[var(--success)]" : "text-[var(--text-faint)]"}`}>{r.verdict.tone === "good" ? "✓" : r.verdict.tone === "bad" ? "!" : ""}</span>}
          </span>
        </span>
      );
    }
    if (viewMonth === m1) {
      const r = desk.nextRows.find(sameCh(ch));
      if (!r) return null;
      const need = r.r.toOpen;
      const tip = `${Math.round(r.r.opened)}${need ? ` / ${Math.ceil(need)} giờ cần mở` : " giờ đã mở"} · ${r.r.next}`;
      return (
        <span className="mt-1 block space-y-0.5" title={tip}>
          {need ? (
            <span className="flex h-1 rounded-full bg-[var(--surface-base)] overflow-hidden">
              <i className="block bg-[var(--success)] opacity-60" style={{ width: `${Math.min(100, (r.r.opened / need) * 100)}%` }} />
            </span>
          ) : null}
          <span className="flex items-center justify-between gap-1 text-2xs tabular-nums text-[var(--text-muted)]">
            <span>{Math.round(r.r.opened)}{need ? `/${Math.ceil(need)}h` : "h"}</span>
            <span className={`font-bold ${r.r.step === "done" ? "text-[var(--success)]" : r.r.step === "commit" || r.r.step === "plan" ? "text-[var(--danger)]" : "text-[var(--warning)]"}`}>
              {r.r.step === "done" ? "✓" : need && r.r.opened < need ? `-${Math.ceil(need - r.r.opened)}h` : "!"}
            </span>
          </span>
        </span>
      );
    }
    return null;
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      showToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // ---- ghi ----
  // Hoàn tác (Đợt 3, 07/12): sau mỗi lần đổi người một ca, thanh dưới đáy giữ trạng thái cũ ~15 giây; bấm Hoàn tác là ghi lại người cũ
  // qua đúng đường lưu (nháp ⇒ saveRosterDraft; ca đã chốt ⇒ rosterReassign có lý do "Hoàn tác", vẫn ghi nhật ký + báo người liên quan).
  const [undo, setUndo] = useState<{ shift: RosterShift; text: string; n: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo((u) => (u?.n === undo.n ? null : u)), 15000);
    return () => window.clearTimeout(t);
  }, [undo]);
  const remember = (shift: RosterShift, role: RosterRole, talentId: string | undefined) => {
    const before = role === "host" ? shift.hostId : shift.coHostId;
    const w = role === "host" ? "host" : "trợ";
    setUndo({ shift, n: Date.now(), text: `${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime} · ${w}: ${before ? nameOf(before) : "trống"} → ${talentId ? nameOf(talentId) : "trống"}` });
  };
  const undoLast = () => {
    const u = undo;
    if (!u) return;
    setUndo(null);
    const s0 = u.shift;
    return run(async () => {
      if (s0.kind === "open") {
        const prev: RosterDraft = { slotId: s0.slotId!, hostId: s0.hostId, coHostId: s0.coHostId, noAssistant: s0.coHostId ? undefined : s0.noAssistant };
        await saveRosterDraft(prev, p.currentUserId);
        setDrafts((cur) => [...cur.filter((d) => d.slotId !== prev.slotId), ...(prev.hostId || prev.coHostId || prev.noAssistant ? [prev] : [])]);
        showToast("Đã hoàn tác nháp");
        return;
      }
      if (!s0.hostId) return showToast("Không hoàn tác được: ca trước đó chưa có host — dùng bảng chi tiết ca.");
      const saved = await rosterReassign(s0.sessionId!, s0.hostId, s0.coHostId ?? null, "Hoàn tác (bấm nhầm)");
      p.onSessionUpdated(saved);
      setChangesNonce((n) => n + 1);
      showToast(`Đã hoàn tác${s0.date < today ? "" : " — đã báo người liên quan"}`);
    });
  };
  const assign = (shift: RosterShift, role: RosterRole, talentId: string | undefined, presetReason?: string) =>
    run(async () => {
      if (shift.kind === "open") {
        const coHostId = role === "co_host" ? talentId : shift.coHostId;
        // Chọn trợ thì thẻ No Asst tự tắt (một ca không vừa có trợ vừa không trợ).
        const next: RosterDraft = { slotId: shift.slotId!, hostId: role === "host" ? talentId : shift.hostId, coHostId, noAssistant: coHostId ? undefined : shift.noAssistant };
        await saveRosterDraft(next, p.currentUserId);
        setDrafts((prev) => [...prev.filter((d) => d.slotId !== next.slotId), ...(next.hostId || next.coHostId ? [next] : [])]);
        showToast(talentId ? `Nháp: ${nameOf(talentId)} vào ca ${shift.brandName} ${shift.startTime}${shift.date < today ? " — ca đã qua, mở thẻ ca bấm Chốt ngay để tính công" : ""}` : "Đã bỏ người khỏi nháp");
        remember(shift, role, talentId);
        return;
      }
      const hostId = role === "host" ? talentId : shift.hostId;
      const coId = role === "co_host" ? talentId : shift.coHostId;
      if (!hostId) {
        showToast("Ca đã lên lịch phải có host — chọn người thay trước, hoặc huỷ ca.");
        return;
      }
      const reason = presetReason ?? (await prompt(`Lý do đổi ${role === "host" ? "host" : "trợ live"} ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime} (ghi vào nhật ký${shift.date < today ? "" : ", người bị rút nhận thông báo"})`, { choices: changeReasonChoices(true, false), placeholder: "Hoặc nhập lý do khác" }));
      if (!reason?.trim()) return;
      const saved = await rosterReassign(shift.sessionId!, hostId, coId ?? null, reason.trim());
      p.onSessionUpdated(saved);
      setChangesNonce((n) => n + 1);
      showToast(`Đã đổi người ca ${shift.brandName} ${shift.startTime}${shift.date < today ? "" : " — đã báo người liên quan"}`);
      remember(shift, role, talentId);
    });

  /** 0237: host (hoặc trợ) rút khỏi ca đã chốt ⇒ bỏ trống vai, ca hiện lại ở Đăng Ký Ca của talent kèm nhãn "Cần host/trợ". */
  const releaseRole = (shift: RosterShift, role: RosterRole, presetReason?: string) =>
    run(async () => {
      if (!shift.sessionId) return;
      const who = role === "host" ? "host" : "trợ live";
      const reason = presetReason ?? (await prompt(`Lý do bỏ trống ${who} ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}`));
      if (!reason?.trim()) return;
      const saved = await rosterReleaseRole(shift.sessionId, role, reason.trim());
      p.onSessionUpdated(saved);
      setChangesNonce((n) => n + 1);
      showToast(`Đã bỏ trống ${who} ca ${shift.brandName} ${shift.startTime}`);
    });

  /** Thẻ "No Asst" (0207): ca nháp lưu vào nháp (cần host trước); ca đã công bố đổi cột trên ca chờ đăng ký đã chốt. */
  const setNoAssistant = (shift: RosterShift, value: boolean, presetReason?: string) =>
    run(async () => {
      const blocked = noAssistantBlock(shift);
      if (blocked) {
        showToast(`Chưa gắn được No Asst: ${blocked}.`);
        return;
      }
      if (shift.kind === "open") {
        const next: RosterDraft = { slotId: shift.slotId!, hostId: shift.hostId, coHostId: value ? undefined : shift.coHostId, noAssistant: value };
        await saveRosterDraft(next, p.currentUserId);
        setDrafts((prev) => [...prev.filter((d) => d.slotId !== next.slotId), next]);
        showToast(value ? "Đã gắn No Asst — ca này chủ ý không có trợ live (OPS giao ca)" : "Đã gỡ No Asst — ca lại cần trợ live trước khi công bố");
        return;
      }
      const slot = p.shiftSlots.find((sl) => sl.id === shift.finalSlotId);
      if (!slot) {
        showToast("Chưa gắn được No Asst: không thấy ca đăng ký đi kèm, tải lại trang rồi thử lại.");
        return;
      }
      // Ca đang có trợ: gỡ trợ trước (ghi lý do như đổi người) vì DB không cho gắn No Asst khi còn trợ.
      const dropped = value ? shift.coHostId : undefined;
      if (dropped) {
        const reason = presetReason ?? (await prompt(`Lý do bỏ trợ ${nameOf(dropped)} ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime} (ghi vào nhật ký)`, { choices: changeReasonChoices(true, false), placeholder: "Hoặc nhập lý do khác" }));
        if (!reason?.trim()) return;
        const saved = await rosterReassign(shift.sessionId!, shift.hostId!, null, reason.trim());
        p.onSessionUpdated(saved);
        setChangesNonce((n) => n + 1);
      }
      await setSlotNoAssistant(slot.id, value);
      p.onSlotUpdated({ ...slot, noAssistant: value || undefined });
      showToast(value ? `Đã gắn No Asst${dropped ? `, bỏ trợ ${nameOf(dropped)}` : ""}` : "Đã gỡ No Asst");
    });

  /** Đặt hạn đăng ký riêng cho ca còn thiếu người (0207) — sau đó talent đăng ký thêm được dù hạn tháng/đợt đã qua. */
  const reopenSignup = (shift: RosterShift, deadline: Date) =>
    run(async () => {
      const when = `${deadline.getHours()}:${String(deadline.getMinutes()).padStart(2, "0")} ${deadline.getDate()}/${deadline.getMonth() + 1}`;
      if (!(await confirm(`Mở đăng ký thêm cho ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime} tới ${when}? Talent thấy ca trong tab Đăng ký ca với thẻ "Cần ${shift.hostId ? "trợ live" : "host"}".`, { confirmLabel: "Mở đăng ký" }))) return;
      const n = await openSlotsForSignup([shift.slotId!], deadline);
      await p.onScheduleChanged();
      showToast(n > 0 ? `Đã mở đăng ký thêm tới ${when}` : "Ca không còn mở — không đặt được hạn");
    });

  const move = (shift: RosterShift, v: { date: string; startTime: string; endTime: string }) =>
    run(async () => {
      if (shift.kind === "open") {
        const saved = await updateOpenSlotTime(shift.slotId!, v);
        p.onSlotUpdated(saved);
        setSelectedKey(`o:${saved.id}`);
        showToast("Đã dời ca mở");
        return;
      }
      const reason = await prompt(`Lý do dời ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime} sang ${dayLabel(v.date)} ${v.startTime}–${v.endTime}`, { choices: changeReasonChoices(false, true), placeholder: "Hoặc nhập lý do khác" });
      if (!reason?.trim()) return;
      const saved = await rosterMoveSession(shift.sessionId!, v.date, v.startTime, v.endTime, reason.trim());
      p.onSessionUpdated(saved);
      setChangesNonce((n) => n + 1);
      showToast("Đã dời ca — host/trợ nhận thông báo đổi giờ");
    });

  const remove = (shift: RosterShift) =>
    run(async () => {
      if (shift.kind === "open") {
        if (shift.planId) {
          // Ca của Kế Hoạch Tháng: huỷ KHÔNG xoá — ca ở lại lưới dạng gạch ngang (như ca đã chốt bị huỷ), mở lại được ngay tại đó.
          if (!(await confirm(`Huỷ ca mở ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}–${shift.endTime}? Ca hiện gạch ngang trên lịch (cả file gửi brand), bấm thẻ để mở lại. ${shift.date > today ? "Target dồn sang ca sau, mở lại thì lấy lại." : "Huỷ trong ngày: ca giữ target."}`, { danger: true, confirmLabel: "Huỷ ca" }))) return;
          await cancelOpenSlot(shift.slotId!);
          await p.onScheduleChanged();
          setSelectedKey(null);
          showToast("Đã huỷ ca mở — hiện gạch ngang trên lịch, bấm vào để mở lại");
          return;
        }
        if (!(await confirm(`Bỏ ca mở ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}–${shift.endTime}? Lượt đăng ký của ca này cũng mất.`, { danger: true, confirmLabel: "Bỏ ca" }))) return;
        await p.onDeleteSlot(shift.slotId!);
        setSelectedKey(null);
        return;
      }
      const reason = await prompt(`Lý do huỷ ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}–${shift.endTime} (host/trợ nhận thông báo)`, { placeholder: "vd: Brand dừng live ngày này" });
      if (!reason?.trim()) return;
      if (await p.onCancelSession(shift.sessionId!, reason.trim(), false)) setSelectedKey(null);
    });

  /** Mở lại ca đã huỷ (0233). `hostId` có ⇒ khôi phục chính ca; không ⇒ thành ca mở để xếp người như ca mở khác. */
  const reopenCancelled = (shift: RosterShift, hostId?: string, coHostId?: string) =>
    run(async () => {
      const label = `${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}–${shift.endTime}`;
      if (shift.kind === "open") {
        // Ca MỞ đã huỷ (không có phiên): chỉ đổi slot về `open`, lượt báo rảnh cũ còn nguyên — không có host/trợ để báo.
        await reopenCancelledSlot(shift.slotId!);
        await p.onScheduleChanged();
        setSelectedKey(`o:${shift.slotId}`);
        showToast(`Đã mở lại ca mở ${label} — chọn host/trợ bên phải`);
        return;
      }
      const what = hostId ? `Mở lại ca ${label} với host ${nameOf(hostId)}${coHostId ? `, trợ ${nameOf(coHostId)}` : ", chưa có trợ"}` : `Mở lại ca ${label} thành ca mở để xếp người`;
      const reason = await prompt(`${what} — lý do (ghi vào nhật ký)`, { choices: ["Brand mở lại ca này", "Huỷ nhầm", "Lịch sheet đổi lại"], placeholder: "Hoặc nhập lý do khác" });
      if (!reason?.trim()) return;
      const r = await rosterReopenCancelled(shift.sessionId!, reason.trim(), hostId, coHostId);
      await p.onScheduleChanged();
      setChangesNonce((n) => n + 1);
      setSelectedKey(r.mode === "open" && r.slotId ? `o:${r.slotId}` : `s:${r.sessionId}`);
      showToast(r.mode === "open" ? `Đã mở lại ${label} thành ca mở — chọn host/trợ bên phải` : `Đã mở lại ca ${label} — đã báo host/trợ`);
    });

  /** Xếp người theo đoạn giờ (0233): ca đã lên lịch. Lý do bắt buộc, DB báo từng người vào/ra/đổi giờ đoạn (ca đã qua không gửi, 0248). */
  const saveSegments = async (shift: RosterShift, segments: Parameters<typeof rosterSetSegments>[1], reason: string): Promise<boolean> => {
    // Không bắt gõ (luật 21/11 changeReasons): để trống ⇒ lý do mặc định "Xếp lại lịch".
    const why = effectiveChangeReason(reason);
    setBusy(true);
    try {
      const saved = await rosterSetSegments(shift.sessionId!, segments, why);
      p.onSessionUpdated(saved);
      setChangesNonce((n) => n + 1);
      showToast(segments.length === 0 ? "Đã bỏ chia đoạn — host/trợ làm cả ca" : `Đã xếp ${segments.length} đoạn người ca ${shift.brandName} ${shift.startTime}${shift.date < today ? "" : " — đã báo từng người"}`);
      return true;
    } catch (e) {
      showToast(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Mở ca lẻ (21/11, gom việc trên ca): Điều Phối là chỗ DUY NHẤT mở thêm một ca — Lịch & Studio / Lịch brand chỉ dẫn sang đây. Dùng
  // chung form OpenSlotModal (trùng phòng, khung giờ hay dùng, cảnh báo ngày đã qua) thay hai ô hỏi giờ cũ không kiểm trùng phòng.
  const [addFor, setAddFor] = useState<{ ch: ChannelRow; date: string } | null>(null);
  const addShift = (ch: ChannelRow, date: string) => setAddFor({ ch, date });
  const createExtraSlot = async (slot: ShiftSlot): Promise<boolean> => {
    const ok = await p.onCreateSlot(slot);
    if (ok) showToast(`Đã thêm ca mở ${slot.brandName} ${dayLabel(slot.date)} ${slot.startTime}–${slot.endTime}. Kênh đã chốt kế hoạch thì đây là ca tăng cường (không cộng target tháng).`);
    return ok;
  };

  /** "Xếp tất cả ca hợp lệ" ở màn Theo người: ghi nháp những ô `planPersonBulk` đã chọn. */
  const applyPersonBulk = (plan: BulkPlan, name: string) =>
    run(async () => {
      const rows = new Map<string, RosterDraft>();
      for (const pl of plan.placed) {
        const s = plan.shifts.find((x) => x.key === pl.shiftKey)!;
        rows.set(pl.slotId, { slotId: pl.slotId, hostId: s.hostId, coHostId: s.coHostId, noAssistant: s.coHostId ? undefined : s.noAssistant });
      }
      await saveRosterDrafts([...rows.values()], p.currentUserId);
      setDrafts((prev) => [...prev.filter((d) => !rows.has(d.slotId)), ...rows.values()]);
      showToast(`Đã xếp ${name} vào ${plan.placed.length} ca (nháp)${plan.skipped ? `, bỏ qua ${plan.skipped} ca` : ""}`);
    });

  const personTalent = personMode === "xep" && personId ? talentById.get(personId) : undefined;
  const monthCtx = useMemo(() => ({ ...ctx, shifts: monthShifts }), [ctx, monthShifts]);
  const personCounts = useMemo(() => registrationCounts(monthShifts, viewMonth), [monthShifts, viewMonth]);
  // Người đã nghỉ (0263) không hiện ở danh sách chọn người của tháng: tháng đang chạy xét theo hôm nay, tháng khác theo ngày 1.
  const monthPeople = useMemo(() => pickableTalents(p.talents, today.startsWith(viewMonth) ? today : `${viewMonth}-01`), [p.talents, today, viewMonth]);
  const personPeople = useMemo(
    () =>
      monthPeople
        // Mọi host/trợ đều chọn được (người mới chưa đăng ký ca nào vẫn tìm thấy để xếp tay); người đăng ký nhiều lên trước.
        .filter((t) => personCounts.has(t.id) || t.role === "Host" || t.role === "Assistant")
        .map((t) => ({ talent: t, registered: personCounts.get(t.id)?.registered ?? 0 }))
        .sort((a, b) => b.registered - a.registered || talentShortName(a.talent).localeCompare(talentShortName(b.talent), "vi")),
    [monthPeople, personCounts]
  );
  const roleNow: RosterRole = personRole ?? (personTalent ? defaultRole(personTalent, { hostId: undefined, coHostId: undefined, noAssistant: false } as RosterShift) : "host");
  const personRows = useMemo(() => (personTalent ? buildPersonRows(monthShifts, personTalent, viewMonth, monthCtx, roleNow) : []), [personTalent, monthShifts, viewMonth, monthCtx, roleNow]);
  const personBulk = useMemo(() => (personTalent ? planPersonBulk(monthShifts, personTalent, viewMonth, monthCtx, roleNow) : null), [personTalent, monthShifts, viewMonth, monthCtx, roleNow]);
  const personHours = useMemo(() => {
    if (!personTalent || !personBulk) return undefined;
    const l = personLoad(monthShifts, personTalent.id, viewMonth);
    const b = personBounds(personTalent, bounds, rules, viewMonth);
    const add = personBulk.placed.reduce((sum, pl) => sum + shiftHours(monthShifts.find((x) => x.key === pl.shiftKey)!), 0);
    return { placed: l.host + l.co, min: b.min, max: b.max, addIfAll: add };
  }, [personTalent, personBulk, monthShifts, viewMonth, bounds, rules]);

  /** Bấm ô trên lưới. Đang chọn người: ô họ đăng ký ⇒ xếp (hỏi nếu cảnh báo / thay người); ô họ đã xếp ⇒ hỏi rồi bỏ; ô khác ⇒ mở chi tiết ca như thường. */
  const onGridSelect = async (key: string) => {
    const row = personTalent ? personRows.find((r) => r.shift.key === key) : undefined;
    if (!personTalent || !row) return setSelectedKey(key);
    if (readOnly) return showToast("Bạn chỉ có quyền xem lịch.");
    const nm = nameOf(personTalent.id);
    const label = `${row.shift.brandName} ${dayLabel(row.shift.date)} ${row.shift.startTime}`;
    if (row.holds) {
      if (await confirm(`Bỏ ${nm} khỏi ca ${label}?`, { confirmLabel: "Bỏ khỏi ca" })) await assign(row.shift, row.holds, undefined);
      return;
    }
    if (row.blocked) return showToast(`Không xếp được: ${row.blocked}`);
    if (row.noCo) return showToast("Ca này gắn No Asst — không có chỗ trợ.");
    const rl = row.role === "host" ? "Host" : "Trợ";
    if (row.takenBy) {
      if (!(await confirm(`Thay ${nameOf(row.takenBy)} bằng ${nm} (${rl}) — ${label}? ${nameOf(row.takenBy)} vẫn giữ lượt đăng ký ca này.`, { confirmLabel: "Thay người" }))) return;
    } else if (row.issues.length > 0) {
      if (!(await confirm(`${nm} vào ca ${label} sẽ có cảnh báo: ${row.issues.join("; ")}. Vẫn xếp?`, { confirmLabel: "Vẫn xếp" }))) return;
    }
    await assign(row.shift, row.role, personTalent.id);
  };
  const bulkPerson = async () => {
    if (!personTalent || !personBulk || personBulk.placed.length === 0) return;
    const h = personHours?.addIfAll ?? 0;
    if (!(await confirm(`Xếp ${nameOf(personTalent.id)} làm ${roleNow === "host" ? "Host" : "Trợ"} vào ${personBulk.placed.length} ca (${Math.round(h * 10) / 10} giờ) trong NHÁP — chỉ ca còn trống, không trùng giờ, không cảnh báo. Talent chưa thấy cho tới khi công bố.`, { confirmLabel: `Xếp ${personBulk.placed.length} ca` }))) return;
    await applyPersonBulk(personBulk, nameOf(personTalent.id));
  };

  const applyCost = () =>
    run(async () => {
      if (!costPlan) return;
      const rows = new Map<string, RosterDraft>();
      for (const m of costPlan.moves) {
        const s = costPlan.shifts.find((x) => x.key === m.shiftKey)!;
        rows.set(s.slotId!, { slotId: s.slotId!, hostId: s.hostId, coHostId: s.coHostId, noAssistant: s.noAssistant });
      }
      await saveRosterDrafts([...rows.values()], p.currentUserId);
      setDrafts((prev) => [...prev.filter((d) => !rows.has(d.slotId)), ...rows.values()]);
      showToast(`Đã đổi ${costPlan.moves.length} người trong nháp, tiết kiệm ${fmtVndShort(costPlan.save)} tuần này`);
      setCostPlan(null);
    });

  const planRange = useMemo(() => {
    const last = `${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`;
    return scope === "half" ? { from: `${viewMonth}-01`, to: `${viewMonth}-15` } : scope === "half2" ? { from: `${viewMonth}-16`, to: last } : { from: `${viewMonth}-01`, to: last };
  }, [viewMonth, scope]);
  const planMinScale = scope === "full" ? 1 : (scope === "half" ? 15 : daysInMonth(viewMonth) - 15) / daysInMonth(viewMonth);
  const planScopeLabel = `${scope === "half" ? "ngày 1–15" : scope === "half2" ? `ngày 16–${daysInMonth(viewMonth)}` : "cả tháng"} tháng ${Number(viewMonth.slice(5))}`;
  const persistAuto = (a: AutoFill) => {
    setAuto(a);
    try {
      localStorage.setItem("roster.autofill", JSON.stringify(a));
    } catch {
      /* chỉ là tiện ích */
    }
  };
  const changeBounds = (b: MonthBounds) => {
    setBounds(b);
    try {
      localStorage.setItem("roster.bounds", JSON.stringify(b));
    } catch {
      /* chỉ là tiện ích */
    }
  };
  /** Bấm một mục tiêu: xếp lại và GHI NHÁP ngay (talent chưa thấy). Chỉ ghi đè ô do bộ xếp đã fill; ô Trainer tự xếp được giữ. */
  const pickGoal = (g: PlanGoal) =>
    run(async () => {
      setGoal(g);
      try {
        localStorage.setItem("roster.goal", g);
      } catch {
        /* chỉ là tiện ích */
      }
      const monthEnd = `${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`;
      const freed0 = releaseAutoFilled(buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(`${viewMonth}-01`, -7), addDays(monthEnd, 7)), auto, planRange);
      // Nháp đang đứng sai vai (theo cài đặt vai hoặc tự suy từ lịch sử) cũng được gỡ để xếp lại, kể cả ô xếp tay / nháp cũ.
      const { shifts: freed, released: wrongRole } = releaseRoleViolations(freed0, brandRules, planRange);
      const plan = planMonth({ shifts: freed, month: viewMonth, today, goal: g, bounds, guaranteeMin: true, rules, talents: p.talents, history: p.talentRateHistory, fam, perf: buildHostPerformancePrevMonth(p.sessions, viewMonth, today), brandRules, range: planRange, minScale: planMinScale, tuning });
      const { rows, nextAuto } = applyPlanRows(plan, freed, auto, planRange);
      // Ô bị gỡ vì sai vai mà lần này không ai lấp được ⇒ vẫn phải ghi dòng rỗng để xoá nháp cũ.
      for (const w of wrongRole) {
        if (rows.some((r) => r.slotId === w.slotId)) continue;
        const sh = freed.find((x) => x.slotId === w.slotId);
        if (sh) rows.push({ slotId: w.slotId, hostId: sh.hostId, coHostId: sh.coHostId, noAssistant: sh.noAssistant });
      }
      if (plan.totals.openShifts === 0) {
        setPlanNote(`Chưa có ca mở nào trong ${planScopeLabel}. Mở lịch ở "Mở lịch tháng sau" trước.`);
        return;
      }
      if (rows.length > 0) {
        await saveRosterDrafts(rows, p.currentUserId);
        setDrafts((prev) => [...prev.filter((d) => !rows.some((r) => r.slotId === d.slotId)), ...rows.filter((r) => r.hostId || r.coHostId)]);
      }
      persistAuto(nextAuto);
      const empty = plan.unfilled.filter((u) => u.reason === "no_registrant").length;
      setPlanNote(`${GOAL_LABEL[g]} · ${planScopeLabel}: xếp ${plan.totals.plannedCount} chỗ vào nháp, còn ${plan.unfilled.length} chỗ trống${empty ? ` (${empty} chỗ chưa ai đăng ký)` : ""}.${wrongRole.length ? ` Đã gỡ ${wrongRole.length} ô đang sai vai (${[...new Set(wrongRole.map((w) => nameOf(w.talentId)))].slice(0, 4).join(", ")}${new Set(wrongRole.map((w) => w.talentId)).size > 4 ? "…" : ""}) để xếp lại.` : ""} Nháp, talent chưa thấy.`);
    });
  // Phạm vi Công bố tách riêng (không dùng chung với `scope` của Tự xếp / Khối lượng).
  const pubRange = useMemo(() => {
    const last = `${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`;
    return publishScope === "half" ? { from: `${viewMonth}-01`, to: `${viewMonth}-15` } : publishScope === "half2" ? { from: `${viewMonth}-16`, to: last } : { from: `${viewMonth}-01`, to: last };
  }, [viewMonth, publishScope]);
  const rangeWeeks = useMemo(() => {
    const byWeek = new Map<string, number>();
    for (const sl of p.shiftSlots) {
      if (sl.status !== "open" || sl.sessionId || sl.date < pubRange.from || sl.date > pubRange.to) continue;
      if (!drafts.some((d) => d.slotId === sl.id && d.hostId)) continue;
      const w = isoWeekStart(sl.date);
      byWeek.set(w, (byWeek.get(w) ?? 0) + 1);
    }
    return [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [p.shiftSlots, drafts, pubRange]);
  const rangeTotal = rangeWeeks.reduce((n, [, c]) => n + c, 0);
  const pubScopeLabel = publishScope === "week" ? "tuần này" : publishScope === "half" ? "Đợt 1 (1–15)" : publishScope === "half2" ? "Đợt 2 (16–cuối)" : "cả tháng";
  /** Công bố lần lượt mọi tuần có nháp trong phạm vi đang chọn ở nút Công bố. */
  const publishRange = () =>
    run(async () => {
      const weekEndOf = (w: string) => addDays(w, 6);
      const total = rangeWeeks.reduce((n, [, c]) => n + c, 0);
      const people = new Set<string>();
      for (const d of drafts) if (p.shiftSlots.some((sl) => sl.id === d.slotId && rangeWeeks.some(([w]) => sl.date >= w && sl.date <= weekEndOf(w)))) [d.hostId, d.coHostId].forEach((x) => x && people.add(x));
      const rangeIssues = rangeWeeks.flatMap(([w]) =>
        analyzeRoster(buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(w, -7), addDays(w, 7)), rules, w, nameOf, undefined, brandRules)
          .issues.map((i) => ({ ...i, week: w }))
      );
      const overLines = rangeIssues.filter((i) => i.code === "week_over").map((i) => `tuần ${dayLabel(i.week)}: ${i.text.replace(/ có (.+) trong tuần.*/, " $1")}`);
      const inRange = p.shiftSlots.filter((sl) => sl.status === "open" && !sl.sessionId && sl.date >= pubRange.from && sl.date <= pubRange.to);
      const hostOf = (id: string) => drafts.find((d) => d.slotId === id)?.hostId;
      const noHostN = inRange.filter((sl) => !hostOf(sl.id)).length;
      const noCoN = inRange.filter((sl) => { const d = drafts.find((x) => x.slotId === sl.id); return !!d?.hostId && !d.coHostId && !d.noAssistant; }).length;
      const msg = [
        `Công bố lịch ${dayLabel(pubRange.from)} – ${dayLabel(pubRange.to)} một lần?`,
        `${total} ca có host thành ca thật; khoảng ${people.size} host/trợ nhận tin (mỗi người một tin cho mỗi tuần).`,
        noCoN > 0 ? `${noCoN} ca chưa có trợ vẫn được chốt — thêm trợ (hoặc No Asst) sau.` : "",
        noHostN > 0 ? `${noHostN} ca chưa có host giữ là ca mở, talent thấy "Cần host" và đăng ký thêm.` : "",
        `Chỉ công bố ca trong ${dayLabel(pubRange.from)} – ${dayLabel(pubRange.to)}, ca ngoài khoảng này giữ nguyên nháp.`,
        clashNotice(rangeIssues.filter((i) => i.severity === "block")),
        overLines.length > 0 ? `⚠ Quá ${rules.maxWeekHours} giờ/tuần (không chặn): ${overLines.join("; ")}.` : ""
      ]
        .filter(Boolean)
        .join("\n");
      if (!(await confirm(msg, { confirmLabel: `Công bố ${total} ca` }))) return;
      let result: Awaited<ReturnType<typeof publishRosterRange>>;
      try {
        result = await publishRosterRange(pubRange.from, pubRange.to, rangeWeeks.map(([w]) => w));
      } catch (e) {
        await Promise.all([p.onScheduleChanged(), reloadRoster()]);
        showToast(`Chưa công bố được: ${errorMessage(e)}`);
        return;
      }
      const { published, notified } = result;
      await Promise.all([p.onScheduleChanged(), reloadRoster()]);
      persistAuto(
        Object.fromEntries(
          Object.entries(auto).filter(([id]) => {
            const sl = p.shiftSlots.find((x) => x.id === id);
            return !!sl && !rangeWeeks.some(([w]) => sl.date >= w && sl.date <= weekEndOf(w));
          })
        )
      );
      setPlanNote(null);
      showToast(`Đã công bố ${published} ca (${dayLabel(pubRange.from)}–${dayLabel(pubRange.to)}), gửi ${notified} tin cho host/trợ${noCoN > 0 ? ` · ${noCoN} ca chờ chốt trợ` : ""}${noHostN > 0 ? ` · ${noHostN} ca chờ host` : ""}`);
    });
  // Khối lượng từng người theo lịch + nháp HIỆN CÓ (không xếp thêm), tính tới hết phạm vi đang chọn (1–15 hoặc cả tháng).
  const workload = useMemo(() => {
    const monthShifts = buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(`${viewMonth}-01`, -7), addDays(`${viewMonth}-31`, 7));
    return planMonth({ shifts: monthShifts, month: viewMonth, today, goal, bounds, guaranteeMin: false, rules, talents: p.talents, history: p.talentRateHistory, fam: new Map(), perf: buildHostPerformancePrevMonth(p.sessions, viewMonth, today), brandRules, minScale: planMinScale, reportOnly: true, loadFrom: planRange.from, loadTo: planRange.to, tuning });
  }, [p.sessions, p.shiftSlots, p.shiftRegistrations, drafts, viewMonth, today, goal, bounds, rules, p.talents, p.talentRateHistory, brandRules, planMinScale, planRange.from, planRange.to, tuning]);
  // "Giờ đăng ký" theo đúng phạm vi đang xem, đếm từ bảng đăng ký (còn nguyên cả khi ca đã công bố, không chỉ ca mở).
  const regLoad = useMemo(() => {
    const slotById = new Map(p.shiftSlots.map((sl) => [sl.id, sl] as const));
    const hoursOf = (a: string, b: string) => {
      const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      const d = m(b) - m(a);
      return (d <= 0 ? d + 1440 : d) / 60;
    };
    const out = new Map<string, { shifts: number; hours: number }>();
    for (const r of p.shiftRegistrations) {
      const sl = slotById.get(r.slotId);
      if (!sl || sl.status === "cancelled" || sl.date < planRange.from || sl.date > planRange.to) continue;
      const cur = out.get(r.talentId) ?? { shifts: 0, hours: 0 };
      cur.shifts += 1;
      cur.hours += hoursOf(sl.startTime, sl.endTime);
      out.set(r.talentId, cur);
    }
    return out;
  }, [p.shiftSlots, p.shiftRegistrations, planRange.from, planRange.to]);
  const clearAuto = () =>
    run(async () => {
      const freed = releaseAutoFilled(buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, `${viewMonth}-01`, planRange.to), auto, planRange);
      const { rows, nextAuto } = applyPlanRows({ assignments: [], unfilled: [], load: [], totals: {} as never }, freed, auto, planRange);
      if (rows.length > 0) {
        await saveRosterDrafts(rows, p.currentUserId);
        setDrafts((prev) => [...prev.filter((d) => !rows.some((r) => r.slotId === d.slotId)), ...rows.filter((r) => r.hostId || r.coHostId)]);
      }
      persistAuto(nextAuto);
      setPlanNote(`Đã gỡ phần tự xếp của ${planScopeLabel}. Ô bạn xếp tay được giữ.`);
    });

  const publish = () =>
    run(async () => {
      const holes = openShifts.filter((s) => !s.hostId).length;
      const msg = [
        `Công bố lịch tuần ${dayLabel(weekStart)} – ${dayLabel(weekEnd)}?`,
        `${draftedCount} ca nháp sẽ thành ca thật, mỗi host/trợ nhận MỘT tin liệt kê ca của mình.`,
        outsideDrafts > 0 ? `Gồm cả ${outsideDrafts} ca nháp ngoài tháng ${Number(viewMonth.slice(5))}.` : "",
        holes > 0 ? `${holes} ca mở chưa có host sẽ vẫn mở (không công bố).` : "",
        holdCoShifts.length > 0 ? `${holdCoShifts.length} ca đã có host nhưng chưa có trợ vẫn được chốt — thêm trợ (hoặc No Asst) sau: ${holdCoShifts.slice(0, 4).map((s) => `${s.brandName} ${dayLabel(s.date)} ${s.startTime}`).join(", ")}${holdCoShifts.length > 4 ? "…" : ""}.` : "",
        clashNotice(blocks),
        // 0206: quá giờ tuần chỉ cảnh báo — nêu đích danh để người công bố nhìn thấy trước khi bấm.
        overWeek.length > 0 ? `⚠ Quá ${rules.maxWeekHours} giờ/tuần (không chặn): ${overWeek.map((i) => i.text.replace(/ có (.+) trong tuần.*/, " $1")).join("; ")}.` : "",
        warns.length - overWeek.length > 0 ? `Còn ${warns.length - overWeek.length} cảnh báo khác (không chặn).` : ""
      ]
        .filter(Boolean)
        .join("\n");
      if (!(await confirm(msg, { confirmLabel: "Công bố" }))) return;
      const r = await publishRosterWeek(weekStart);
      await Promise.all([p.onScheduleChanged(), reloadRoster()]);
      showToast(`Đã công bố ${r.published} ca, gửi ${r.notified} tin cho host/trợ${holdCoShifts.length > 0 ? ` · ${holdCoShifts.length} ca chờ chốt trợ` : ""}`);
    });

  const saveRules = (r: RosterRules) =>
    run(async () => {
      await updateRosterRules(r, p.currentUserId);
      setRules(r);
      showToast("Đã lưu ngưỡng luật lịch");
    });

  const changeMode = (m: RankMode) => {
    setMode(m);
    setCostPlan(null);
    try {
      localStorage.setItem("roster.mode", m);
    } catch {
      /* chế độ chỉ là tiện ích */
    }
  };


  // ---- việc cần làm: mỗi việc một nút ----
  const goWeekOf = (date: string) => {
    setViewMonth(date.slice(0, 7));
    setWeekStart(isoWeekStart(date));
    setSelectedKey(null);
    setCostPlan(null);
  };
  // Đi từ màn khác sang (nút "Xếp người ở Điều Phối Lịch Live"): mở tuần của ca, chọn sẵn ca mở đó.
  const focusN = p.focus?.n;
  useEffect(() => {
    if (!p.focus) return;
    if (!p.focus.date) return;
    goWeekOf(p.focus.date);
    if (p.focus.slotId) setSelectedKey(`o:${p.focus.slotId}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chạy một lần cho mỗi lần bấm (n), không theo lịch
  }, [focusN]);

  // Chốt riêng một ca mở ngay (ca gấp) — cùng RPC finalize_shift_slot như trước ở Bảng Vận Hành; nháp của ca đó bỏ đi, ca khác giữ nháp.
  // `thenSegment` (26/11): bấm "Xếp người theo đoạn" ngay trên ca mở nháp — đoạn người gắn vào phiên nên chốt ca trước, rồi mở sẵn bảng chia đoạn trên phiên vừa tạo.
  const [segFor, setSegFor] = useState<string | null>(null);
  const finalizeNow = (shift: RosterShift, thenSegment = false) =>
    run(async () => {
      const slot = p.shiftSlots.find((sl) => sl.id === shift.slotId);
      if (!slot || !shift.hostId) return;
      const who = `host ${nameOf(shift.hostId)}${shift.coHostId ? `, trợ ${nameOf(shift.coHostId)}` : shift.noAssistant ? ", No Asst" : ", chưa có trợ"}`;
      if (!(await confirm(`Chốt ngay ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}–${shift.endTime}: ${who}?\nCa thành ca thật ngay${shift.date < today ? " (ca đã qua, không gửi tin)" : ", host/trợ nhận tin"}.${thenSegment ? " Sau đó bạn chia đoạn người (vd host A 18–20h, host B 20–22h)." : ""} Ca nháp khác của tuần vẫn chờ công bố.`, { confirmLabel: thenSegment ? "Chốt và chia đoạn" : "Chốt ngay" }))) return;
      const created = await p.onFinalizeSlot(slot, shift.hostId, shift.coHostId ?? null);
      if (!created) return;
      if (shift.noAssistant && !shift.coHostId) await setSlotNoAssistant(slot.id, true);
      await saveRosterDraft({ slotId: slot.id }, p.currentUserId);
      setDrafts((prev) => prev.filter((d) => d.slotId !== slot.id));
      setSelectedKey(thenSegment ? `s:${created.id}` : null);
      setSegFor(thenSegment ? created.id : null);
      showToast(`Đã chốt ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}${shift.date < today ? "" : " — đã báo host/trợ"}`);
    });

  const copyText = async (text: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(ok);
    } catch {
      showToast("Trình duyệt chặn copy — thử lại bằng Chrome/Safari bản mới");
    }
  };
  const nudge = (month: string) => {
    const st = statusOf(month);
    const missing = pickableTalents(p.talents, `${month}-01`).filter((t) => t.profileId && (t.role === "Host" || t.role === "Assistant") && !st.signedIds.has(t.id)).map((t) => talentShortName(t));
    if (missing.length === 0) {
      showToast("Ai có tài khoản cũng đã đăng ký ít nhất một ca.");
      return;
    }
    const text = `Nhắc đăng ký ca tháng ${Number(month.slice(5))}${st.deadline ? ` trước ${fmtWhen(st.deadline)}` : ""}: ${missing.join(", ")}. Vào app → Đăng ký ca: ${window.location.origin}/nhan-su-ca`;
    void copyText(text, `Đã copy tin nhắc ${missing.length} người chưa đăng ký — dán vào nhóm Zalo`);
  };
  const onMonthAction = (kind: MonthAction, month: string) => {
    if (kind === "next") {
      if (month === m1) openWizard();
      else openSection("next");
    }
    else if (kind === "nudge") nudge(month);
    else if (kind === "staff") {
      const first = p.shiftSlots
        .filter((sl) => sl.date.slice(0, 7) === month && sl.date >= today && sl.status === "open" && !sl.sessionId && !drafts.find((d) => d.slotId === sl.id)?.hostId)
        .map((sl) => sl.date)
        .sort()[0];
      // Không còn ca thiếu host thì tới ca đã có host mà chờ trợ / No Asst (0207).
      const firstCo = p.shiftSlots
        .filter((sl) => sl.date.slice(0, 7) === month && sl.date >= today && sl.status === "open" && !sl.sessionId && (() => { const d = drafts.find((x) => x.slotId === sl.id); return !!d?.hostId && !d.coHostId && !d.noAssistant; })())
        .map((sl) => sl.date)
        .sort()[0];
      if (first ?? firstCo) goWeekOf((first ?? firstCo)!);
    } else if (kind === "publish") {
      const w = statusOf(month).weeksToPublish[0];
      if (w) goWeekOf(w);
    }
  };

  // Trợ lý lịch (Đợt 1, 02/12/2026): dữ liệu dựng LƯỜI đúng lúc bấm gửi (không tốn gì khi chưa ai hỏi); chỉ đọc.
  const chatData = (): RosterChatData => {
    const chatShifts = buildRosterShifts(p.sessions, p.shiftSlots, drafts, p.shiftRegistrations, addDays(`${viewMonth}-01`, -7), addDays(`${viewMonth}-${String(daysInMonth(viewMonth)).padStart(2, "0")}`, 1));
    return {
      today,
      month: viewMonth,
      scopeLabel: planScopeLabel,
      shifts: chatShifts,
      ctx: { ...ctx, shifts: chatShifts },
      familiar,
      talents: p.talents,
      nameOf,
      brandName: (id) => brandNameById.get(id) ?? "brand",
      workload: workload.load,
      monthRules: monthRules.rules,
      brands: ruleBrands.map((b) => ({ id: b.id, name: b.name, platforms: b.platforms })),
      rulesLoaded: monthRules.backend !== "loading",
      autoMax: (id) => autoCaps[id]?.monthMax ?? 0
    };
  };
  // Đợt 2: người dùng tick + Áp dụng ⇒ kiểm LẠI bằng luật hiện tại (lịch có thể đã đổi) rồi ghi NHÁP (không báo ai, không công bố).
  const applyChatProposal = async (rows: ProposalRow[]) => {
    const d = chatData();
    const res = checkProposal({ shifts: d.shifts, ctx: d.ctx, talents: d.talents, nameOf, today }, rows.map((r) => ({ key: r.key, role: r.role, talentId: r.talentId, reason: r.reason })));
    const bySlot = new Map<string, RosterDraft>();
    for (const r of res.ok) {
      const s = d.shifts.find((x) => x.key === r.key)!;
      const row = bySlot.get(r.slotId) ?? { slotId: r.slotId, hostId: s.hostId, coHostId: s.coHostId, noAssistant: s.noAssistant };
      if (r.role === "host") row.hostId = r.talentId;
      else {
        row.coHostId = r.talentId;
        row.noAssistant = undefined;
      }
      bySlot.set(r.slotId, row);
    }
    if (bySlot.size > 0) {
      await saveRosterDrafts([...bySlot.values()], p.currentUserId);
      setDrafts((prev) => [...prev.filter((x) => !bySlot.has(x.slotId)), ...bySlot.values()]);
      showToast(`Đã ghi ${res.ok.length} nháp từ trợ lý lịch`);
    }
    return { applied: res.ok.length, rejected: res.rejected.map((r) => `${r.label} ${r.talentName}: ${r.why}`) };
  };
  // Đợt 3: Áp dụng luật giờ = kiểm lại trên luật hiện hành rồi lưu qua đúng đường của lưới (`monthRules.save`).
  const applyChatRules = async (rows: RuleProposalRow[]) => {
    const stale = rows.filter((r) => r.rule.month !== viewMonth);
    const res = checkRuleProposal(ruleEnvOf(chatData()), rows.filter((r) => r.rule.month === viewMonth).map((r) => r.edit));
    if (res.ok.length > 0) {
      await monthRules.save(res.ok.map((r) => r.rule));
      showToast(`Đã lưu ${res.ok.length} luật giờ vào lưới`);
    }
    return { applied: res.ok.length, rejected: [...stale.map((r) => `${r.talentName}: đã đổi tháng`), ...res.rejected.map((r) => `${r.talentName}: ${r.why}`)] };
  };
  const quickShift = quick ? shifts.find((s) => s.key === quick.key) ?? null : null;
  const closeQuick = useCallback(() => setQuick(null), []);
  const openChatShift = (key: string, date: string) => {
    goWeekOf(date);
    setSelectedKey(key);
  };

  const hasOpenSlotsInMonth = useMemo(() => p.shiftSlots.some((sl) => sl.status === "open" && !sl.sessionId && sl.date.startsWith(viewMonth)), [p.shiftSlots, viewMonth]);
  const isSignupPhase = viewCard.status.phase === "no_deadline" || viewCard.status.phase === "signup";
  const showMonthBanner =
    viewCard.status.phase === "none" ||
    viewCard.status.halves.some((h) => !!h.publishBy && h.publishBy < today && (h.noHost > 0 || h.toPublish > 0));
  const pubCount = publishScope === "week" ? draftedCount : rangeTotal;
  const runPublish = () => (publishScope === "week" ? void publish() : void publishRange());
  const isCurrentWeek = weekStart === isoWeekStart(today) && viewMonth === today.slice(0, 7);
  const issueCount = blocks.length + warns.length;

  return (
    <div className="space-y-2.5">
      <PageHeader
        icon={ClipboardList}
        title="Điều Phối Lịch Live"
        description="Xếp người, soát lỗi và công bố lịch live mọi brand trên cùng một lưới tuần."
        actions={
          <>
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1">
              <button type="button" onClick={() => goMonth(-1)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Tháng trước">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-xs font-bold text-[var(--text)] whitespace-nowrap">
                Tháng {Number(viewMonth.slice(5))}/{viewMonth.slice(0, 4)}
              </span>
              <MonthBadge card={viewCard} />
              <button type="button" onClick={() => goMonth(1)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Tháng sau">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {!isCurrentWeek && (
              <button type="button" onClick={() => goWeekOf(today)} className="px-2.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)]">
                Hôm nay
              </button>
            )}
            <button
              type="button"
              onClick={() => openSection("hours")}
              title="Mở ngăn Tải & Chi phí nhân sự (Khối lượng tháng, Giờ tuần, Tổng kết tháng)"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] tabular-nums"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              Tải &amp; Chi phí
              {workload.totals.over > 0 && <span className="rounded-full bg-[var(--danger)]/15 px-1.5 text-2xs text-[var(--danger)]">{workload.totals.over} vượt</span>}
            </button>
            <button
              type="button"
              aria-pressed={chatOpen}
              onClick={() => setChatOpen((v) => !v)}
              title="Mở Trợ lý lịch (chỉ đọc và đề xuất)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold ${chatOpen ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]" : "border-[var(--border)] bg-[var(--surface-base)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
            >
              <Bot className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              Trợ lý
            </button>
            {/* Nút Công bố có bộ chọn phạm vi riêng ngay cạnh (tách khỏi Tự xếp & Khối lượng). */}
            <div className="inline-flex items-stretch rounded-xl border border-[var(--accent)]/60 overflow-hidden">
              <select
                aria-label="Phạm vi công bố"
                value={publishScope}
                onChange={(e) => setPublishScope(e.target.value as "week" | "half" | "half2" | "full")}
                className="bg-[var(--surface-base)] px-2 py-2 text-xs font-bold text-[var(--text)] outline-none border-r border-[var(--border)]"
              >
                <option value="week">Tuần này</option>
                <option value="half">Đợt 1 (1–15)</option>
                <option value="half2">Đợt 2 (16–cuối)</option>
                <option value="full">Cả tháng</option>
              </select>
              <button
                type="button"
                disabled={readOnly || busy || pubCount === 0}
                onClick={runPublish}
                title={pubCount === 0 ? `Chưa có ca nháp có host trong ${pubScopeLabel}` : `Công bố ${pubCount} ca nháp (${pubScopeLabel})`}
                className="flex items-center gap-1.5 px-3 py-2 bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-black disabled:opacity-40 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" /> {pubCount > 0 ? `Công bố · ${pubCount} ca` : "Chưa có nháp"}
              </button>
            </div>
            <details ref={moreRef} className="relative">
              <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text)]">
                Thêm <ChevronDown className="w-3.5 h-3.5" />
              </summary>
              <div className="absolute right-0 z-30 mt-1 w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-2xl space-y-1">
                {MORE_GROUPS.map((g, gi) => (
                  <div key={g.title} className={gi > 0 ? "border-t border-[var(--border)] pt-1" : ""}>
                    <p className="px-2.5 py-1 text-2xs font-bold text-[var(--text-faint)]">{g.title}</p>
                    {g.items.map((m) => (
                      <button key={m.id} type="button" onClick={() => openSection(m.id)} className={`flex w-full items-center justify-between gap-2 text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--surface-hover)] ${section === m.id ? "font-bold text-[var(--text)] bg-[var(--surface-elevated)]" : "text-[var(--text-muted)]"}`}>
                        <span>{m.label}</span>
                        {m.id === "checks" && issueCount > 0 && <span className={`text-2xs font-bold tabular-nums ${blocks.length > 0 ? "text-[var(--danger)]" : "text-[var(--warning)]"}`}>{blocks.length}·{warns.length}</span>}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="border-t border-[var(--border)] pt-1 space-y-0.5">
                  <button type="button" onClick={() => { if (moreRef.current) moreRef.current.open = false; setExportOpen(true); }} title="Tải lịch cả tháng ra Excel để gửi brand xác nhận" className="block w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:bg-[var(--surface-hover)]">
                    Xuất lịch gửi brand (Excel)
                  </button>
                  {p.onOpenVacancies && (
                    <button type="button" onClick={() => { if (moreRef.current) moreRef.current.open = false; p.onOpenVacancies?.(viewMonth); }} className="flex w-full items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:bg-[var(--surface-hover)]">
                      <span>Ca thiếu người (gửi Zalo) ↗</span>
                      {shortCount > 0 && <span className="font-bold text-[var(--warning)] tabular-nums">{shortCount}</span>}
                    </button>
                  )}
                </div>
              </div>
            </details>
          </>
        }
      >
        {backendMissing && <FeatureOffNote tone="band" what="đặt hạn, xếp nháp và công bố lịch (chỉ xem được lịch đã có)" />}
        {loadError && <p className="text-xs rounded-lg border border-[var(--danger)]/35 bg-[var(--danger)]/10 text-[var(--danger)] px-3 py-2">Không tải được dữ liệu Điều Phối Lịch Live: {loadError}</p>}
        {desk.commitError && <p className="text-xs text-[var(--warning)]">Không đọc được cam kết hợp đồng — giờ cam kết để trống.</p>}
      </PageHeader>

      {isSignupPhase && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-muted)] tabular-nums">
            <b className="text-[var(--text)]">{viewCard.status.signedPeople}</b> người đã đăng ký ·{" "}
            <b className={viewCard.status.noHost > 0 ? "text-[var(--warning)]" : "text-[var(--success)]"}>{viewCard.status.noHost} ca chưa có host</b>
            {viewCard.status.deadline ? ` · hạn ${fmtWhen(viewCard.status.deadline)}` : ""}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => nudge(viewMonth)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] hover:border-[var(--accent)]">
              <Copy className="w-3 h-3" /> Copy tin nhắc
            </button>
            <button type="button" onClick={() => onMonthAction("next", viewMonth)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text-muted)] hover:text-[var(--text)]">
              <CalendarClock className="w-3 h-3" /> {viewCard.status.deadline ? "Sửa hạn" : "Đặt hạn"}
            </button>
          </div>
        </div>
      )}

      {showMonthBanner && (
        <MonthStrip
          hideCards
          current={viewCard}
          cards={monthCards}
          viewMonth={viewMonth}
          today={today}
          onAction={onMonthAction}
          onPick={(m) => {
            const [y1, m1] = viewMonth.split("-").map(Number);
            const [y2, m2] = m.split("-").map(Number);
            if (m !== viewMonth) goMonth((y2 - y1) * 12 + (m2 - m1));
          }}
        />
      )}

      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2 sm:p-3 min-w-0">
        {/* Thanh điều khiển hợp nhất ngay trên lưới: Hàng 1 = Tuần + Brand + Tóm tắt tuần; Hàng 2 = Lọc trạng thái + Lọc người + Tự xếp + Mật độ lưới. */}
        <div className="mb-2.5 space-y-2 text-xs" aria-label="Bộ lọc và công cụ lịch tuần">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Tuần trong tháng">
              <span className="font-black text-[var(--text)]">Tuần</span>
              <div className="flex flex-wrap items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group">
                {monthWeeks.map((w) => (
                  <button key={w.start} type="button" aria-pressed={weekStart === w.start} onClick={() => goWeekOf(w.start < `${viewMonth}-01` ? `${viewMonth}-01` : w.start)} className={`px-2 py-1 rounded-lg tabular-nums ${weekStart === w.start ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                    {w.label}
                    {weekCounts && <span className={weekStart === w.start ? "" : (weekCounts.get(w.start) ?? 0) > 0 ? "text-[var(--accent-text)]" : "text-[var(--text-faint)]"}> · {weekCounts.get(w.start) ?? 0}</span>}
                  </button>
                ))}
              </div>
            </div>
            {gridBrands.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Brand">
                <div className="flex flex-wrap items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group">
                  {[{ id: "all", name: "Tất cả" }, ...gridBrands].map((b) => (
                    <button key={b.id} type="button" aria-pressed={brandView === b.id} onClick={() => setBrandView(b.id)} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg ${brandView === b.id ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                      {b.id !== "all" && <i className="inline-block h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: getBrandTheme(b.name).accent }} aria-hidden="true" />}
                      {b.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              aria-expanded={moreStats}
              onClick={() => setMoreStats((v) => !v)}
              title="Bấm để xem thêm giờ tháng, GMV ước tính và tập trung giờ"
              className="ml-auto inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 font-bold text-[var(--text)] hover:border-[var(--accent)] tabular-nums"
            >
              <span>{brandStats.filled}/{brandStats.shifts} ca đủ</span>
              {showCost && (
                <span className="text-[var(--text-muted)]">
                  · <b className="text-[var(--text)]">{fmtVndShort(brandStats.cost)}</b>
                  {brandStats.missing > 0 && <span className="text-[var(--warning)]"> ({brandStats.missing} thiếu giá)</span>}
                </span>
              )}
              <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${moreStats ? "rotate-180" : ""}`} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(statusCounts.short > 0 || statusCounts.issues > 0 || statusCounts.draft > 0 || statusFilter !== "all") && (
              <div className="flex flex-wrap items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold tabular-nums" role="group" aria-label="Lọc theo trạng thái ca tuần này">
                {(
                  [
                    ["all", "Tất cả", statusCounts.all, ""],
                    ...(statusCounts.short > 0 || statusFilter === "short" ? ([["short", "Thiếu người", statusCounts.short, "text-[var(--warning)]"]] as const) : []),
                    ...(statusCounts.issues > 0 || statusFilter === "issues" ? ([["issues", "Có lỗi", statusCounts.issues, blocks.length > 0 ? "text-[var(--danger)]" : "text-[var(--warning)]"]] as const) : []),
                    ...(statusCounts.draft > 0 || statusFilter === "draft" ? ([["draft", "Nháp", statusCounts.draft, "text-[var(--accent-text)]"]] as const) : [])
                  ] as const
                ).map(([k, l, n, tone]) => (
                  <button key={k} type="button" aria-pressed={statusFilter === k} onClick={() => setStatusFilter(k)} className={`px-2 py-1 rounded-lg ${statusFilter === k ? "seg-on" : `${tone || "text-[var(--text-muted)]"} hover:text-[var(--text)]`}`}>
                    {l} · {n}
                  </button>
                ))}
              </div>
            )}
            <PersonBar
              people={personPeople}
              personId={personId}
              mode={personMode}
              onMode={(m) => { setPersonMode(m); setSelectedKey(null); setQuick(null); }}
              role={roleNow}
              onPerson={(id) => {
                setPersonId(id);
                setViewMode("channel");
                setSelectedKey(null);
                setQuick(null);
              }}
              onRole={setPersonRole}
              hours={personHours}
              bulkCount={personBulk?.placed.length ?? 0}
              readOnly={readOnly}
              busy={busy}
              onBulk={() => void bulkPerson()}
              onClose={() => { setPersonId(""); setSelectedKey(null); }}
            />
            {viewMode === "channel" && emptyChannelCount > 0 && !filterPid && statusFilter === "all" && (
              <button type="button" aria-pressed={showEmptyChannels} onClick={() => setShowEmptyChannels((v) => !v)} className="px-2 py-1.5 rounded-lg border border-[var(--border)] font-bold text-[var(--text-muted)] hover:text-[var(--text)]">
                {showEmptyChannels ? "Ẩn kênh trống" : `+${emptyChannelCount} kênh trống`}
              </button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {hasOpenSlotsInMonth && (
                <button
                  type="button"
                  aria-expanded={autoFillOpen}
                  onClick={() => setAutoFillOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold ${autoFillOpen ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Tự xếp
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${autoFillOpen ? "rotate-180" : ""}`} />
                </button>
              )}
              <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Cách xem lưới">
                <button type="button" aria-pressed={viewMode === "channel"} onClick={() => setViewMode("channel")} className={`px-2 py-1 rounded-lg ${viewMode === "channel" ? "seg-on" : "text-[var(--text-muted)]"}`}>
                  Lưới kênh
                </button>
                <button type="button" aria-pressed={viewMode === "person"} onClick={() => { setViewMode("person"); setPersonId(""); }} className={`px-2 py-1 rounded-lg ${viewMode === "person" ? "seg-on" : "text-[var(--text-muted)]"}`}>
                  Lưới nhân sự
                </button>
              </div>
            </div>
            {!monthWeeks.some((w) => w.start === weekStart) && <span className="text-[var(--warning)]">Tuần {dayLabel(weekStart)} – {dayLabel(weekEnd)} không thuộc tháng này — chọn một tuần.</span>}
          </div>
        </div>

        {moreStats && (
          <div className="mb-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs tabular-nums" aria-label="Chi tiết chỉ số tuần">
            {brandStats.hasMonth && (
              <span title="Giờ cả tháng: đã live + còn trong lịch / giờ cam kết">
                Giờ tháng <b className="text-[var(--text)]">{Math.round(brandStats.done)} + {Math.round(brandStats.planned)}{brandStats.committed > 0 ? ` / ${Math.round(brandStats.committed)}` : ""}</b>
              </span>
            )}
            {(["TikTok", "Shopee"] as const).filter((pl) => brandStats.gmv[pl] > 0).map((pl) => (
              <span key={pl} title="Ước tính theo GMV/giờ của kênh 28 ngày gần nhất × giờ đã xếp, sai số ~20%.">
                GMV ước tính {pl} <b className="text-[var(--text)]">{fmtVndShort(brandStats.gmv[pl] * 0.8)}–{fmtVndShort(brandStats.gmv[pl] * 1.2)}</b>
              </span>
            ))}
            {brandStats.noRate > 0 && <span className="text-[var(--warning)]">{brandStats.noRate} ca chưa có lịch sử để ước tính</span>}
            <span title="Tỷ lệ giờ tuần dồn vào 1 / 3 người nhiều giờ nhất">
              Tập trung giờ: top 1 <b className="text-[var(--text)]">{brandStats.top1}%</b> · top 3 <b className="text-[var(--text)]">{brandStats.top3}%</b> ({brandStats.people} người)
            </span>
          </div>
        )}

        {/* Tự xếp nháp mở tại chỗ bất cứ khi nào tháng còn ca mở (kể cả tháng đang live còn ca Đợt 2). */}
        {hasOpenSlotsInMonth && autoFillOpen && (
          <div className="mb-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--surface-base)] px-3 py-2" aria-label="Tự xếp nháp theo mục tiêu">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
              <span className="font-black text-[var(--text)]">
                Tự xếp nháp
                <InfoDot label="Tự xếp nháp">Chọn phạm vi và mục tiêu rồi bấm Chạy tự xếp để ghi NHÁP (talent chưa thấy). Chỉ lấy người đã đăng ký đúng ca, giữ giờ tối thiểu/tối đa và luật lịch. Ô bạn tự xếp không bị ghi đè.</InfoDot>
              </span>
              <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 font-bold" role="group" aria-label="Phạm vi tự xếp">
                {(
                  [
                    ["half", "Ngày 1–15"],
                    ["half2", "Ngày 16–cuối"],
                    ["full", "Cả tháng"]
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)} className={`px-2.5 py-1 rounded-lg ${scope === k ? "seg-on" : "text-[var(--text-muted)]"}`}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 font-bold" role="group" aria-label="Mục tiêu">
                {GOALS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={goal === g}
                    title={GOAL_HINT[g]}
                    onClick={() => {
                      setGoal(g);
                      try { localStorage.setItem("roster.goal", g); } catch { /* bỏ qua */ }
                    }}
                    className={`px-2.5 py-1 rounded-lg ${goal === g ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                  >
                    {GOAL_LABEL[g]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={readOnly || busy}
                onClick={() => void pickGoal(goal)}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] font-black disabled:opacity-40"
              >
                Chạy tự xếp ({GOAL_LABEL[goal]})
              </button>
              <button type="button" onClick={() => openSection("plan")} className="text-[var(--accent-text)] font-bold hover:underline">
                So sánh 3 mục tiêu →
              </button>
              <button type="button" disabled={readOnly || busy || Object.keys(auto).length === 0} onClick={() => void clearAuto()} title="Gỡ các ô tự xếp đã ghi trong phạm vi này; ô bạn tự xếp được giữ" className="ml-auto px-2.5 py-1.5 rounded-lg border border-[var(--border)] font-bold text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40">
                Gỡ tự xếp
              </button>
            </div>
            {planNote && <p className="mt-1.5 text-2xs text-[var(--text-muted)]">{planNote}</p>}
          </div>
        )}

        {viewMode === "person" ? (
          <PersonWeekGrid
            weekStart={weekStart}
            month={viewMonth}
            shifts={wkGrid}
            talents={monthPeople}
            analysis={analysis}
            rules={rules}
            selectedKey={selectedKey}
            compact
            onSelect={(k) => { setQuick(null); setSelectedKey(k); }}
          />
        ) : (
          <div className={(statusFilter === "short" || statusFilter === "issues") && gridChannels.length > 0 ? "flex flex-col lg:flex-row gap-3 items-start" : ""}>
            {(statusFilter === "short" || statusFilter === "issues") && gridChannels.length > 0 && (
              <TriageQueue
                mode={statusFilter}
                shifts={wkGrid}
                analysis={analysis}
                selectedKey={selectedKey}
                readOnly={readOnly}
                onSelect={(k) => { setQuick(null); setSelectedKey(k); }}
                onQuickPick={readOnly ? undefined : (k, role, el) => { setSelectedKey(null); setQuick({ key: k, role, rect: el.getBoundingClientRect() }); }}
              />
            )}
            <div className="min-w-0 flex-1 w-full">
              {(filterPid || statusFilter !== "all") && gridChannels.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-xs text-[var(--text-muted)] space-y-2">
                  <p>
                    {filterPid
                      ? `${nameOf(filterPid)} ${personMode === "xep" ? "không đăng ký hay giữ ca nào" : "không giữ ca nào"}${(weekCounts?.size ?? 0) > 0 ? " tuần này — chọn tuần có số liệu ở hàng Tuần." : " trong tháng này."}`
                      : statusFilter === "short"
                        ? "Tuần này mọi ca đều đã đủ host và trợ."
                        : statusFilter === "issues"
                          ? "Tuần này không có ca nào phạm luật hay cảnh báo."
                          : "Tuần này không có ca nháp nào chờ công bố."}
                  </p>
                  {statusFilter !== "all" && (
                    <button type="button" onClick={() => setStatusFilter("all")} className="px-3 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] hover:border-[var(--accent)]">
                      Xem lại tất cả ca
                    </button>
                  )}
                </div>
              ) : (
                <WeekGrid
                  compact
                  pastOf={pastOf}
                  weekStart={weekStart}
                  month={viewMonth}
                  channels={gridChannels}
                  shifts={wkGrid}
                  cancelled={cancelledGrid}
                  onSelectCancelled={readOnly ? undefined : (k) => setSelectedKey(k)}
                  analysis={analysis}
                  nameOf={nameOf}
                  roleOf={(id) => talentById.get(id)?.role}
                  colorOf={(id) => personColors.get(id)}
                  selectedKey={selectedKey}
                  canAdd={!readOnly}
                  onSelect={(k) => { setQuick(null); void onGridSelect(k); }}
                  onAdd={addShift}
                  channelMeta={channelMeta}
                  focus={personTalent ? { talentId: personTalent.id, name: nameOf(personTalent.id) } : null}
                  onPickRole={readOnly ? undefined : (k, role, el) => { setSelectedKey(null); setQuick({ key: k, role, rect: el.getBoundingClientRect() }); }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {section && (
        <>
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px]"
          onClick={() => {
            if (section === "next") setMonthsNonce((n) => n + 1);
            openSection(null);
          }}
          aria-hidden="true"
        />
        <aside ref={sectionRef} className={`fixed inset-y-0 right-0 z-40 w-full ${section === "people" ? "sm:w-[min(1380px,96vw)]" : "sm:w-[min(880px,94vw)]"} bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl flex flex-col`} aria-label={SECTION_TITLE[section]}>
          <div className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5 border-b border-[var(--border)]">
            <h2 className="text-sm font-black text-[var(--text)]">{SECTION_TITLE[section]}</h2>
            <button
              type="button"
              onClick={() => {
                if (section === "next") setMonthsNonce((n) => n + 1);
                openSection(null);
              }}
              className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4">
            {section === "plan" && (
              <MonthPlanPanel
                month={viewMonth}
                goal={goal}
                onGoal={pickGoal}
                range={planRange}
                minScale={planMinScale}
                bounds={bounds}
                onBounds={changeBounds}
                tuning={tuning}
                hoursCount={monthRules.rules.filter((r) => r.maxHours !== null).length}
                autoCaps={autoCaps}
                ruleCount={monthRules.rules.filter(hasContent).length}
                onOpenRules={() => openSection("people")}
                auto={auto}
                scopeLabel={planScopeLabel}
                today={today}
                sessions={p.sessions}
                shiftSlots={p.shiftSlots}
                registrations={p.shiftRegistrations}
                drafts={drafts}
                talents={p.talents}
                history={p.talentRateHistory}
                rules={rules}
                brandRules={brandRules}
                nameOf={nameOf}
                showCost={showCost}
              />
            )}
            {section === "people" && <PersonRulesGrid month={viewMonth} onMonth={setViewMonth} today={getTodayDate()} talents={monthPeople} brands={ruleBrands} nameOf={nameOf} rules={monthRules} autoCaps={autoCaps} sessions={p.sessions} roleKind={brandRules?.roleKind} readOnly={readOnly} />}
            {section === "next" && <NextDesk {...deskProps} registrations={p.shiftRegistrations} drafts={drafts} weeks={weeks} />}
            {section === "checks" && <ChecksPanel analysis={analysis} shifts={wk} onSelect={setSelectedKey} />}
            {section === "absence" && <AbsencePanel key={weekStart} weekStart={weekStart} shifts={shifts} analysis={analysis} ctx={ctx} talents={p.talents} showCost={showCost} readOnly={readOnly} busy={busy} onAssign={assign} />}
            {section === "matrix" && <MatrixPanel channels={channels} fam={fam} talents={monthPeople} />}
            {section === "hours" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Chế độ xem Tải và Chi phí">
                    {(
                      [
                        ["month", "Khối lượng tháng"],
                        ["week", "Giờ & chi phí tuần"],
                        ["review", "Tổng kết tháng"]
                      ] as const
                    ).map(([k, l]) => (
                      <button key={k} type="button" aria-pressed={hoursTab === k} onClick={() => setHoursTab(k)} className={`px-3 py-1.5 rounded-lg ${hoursTab === k ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                {hoursTab === "month" && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Vai khối lượng">
                        {(["host", "assistant"] as const).map((r) => {
                          const count = workload.load.filter((l) => (r === "host" ? l.role === "host" : l.role !== "host")).length;
                          return (
                            <button key={r} type="button" aria-pressed={workloadRole === r} onClick={() => setWorkloadRole(r)} className={`px-3 py-1 rounded-lg ${workloadRole === r ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                              {r === "host" ? "Host" : "Trợ"} · {count}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Phạm vi khối lượng">
                        {([["half", "Ngày 1–15"], ["half2", "Ngày 16–cuối"], ["full", "Cả tháng"]] as const).map(([k, l]) => (
                          <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)} className={`px-2.5 py-1 rounded-lg ${scope === k ? "seg-on" : "text-[var(--text-muted)]"}`}>
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-2xs text-[var(--text-muted)]">
                      {workload.totals.below} dưới tối thiểu · {workload.totals.over} vượt tối đa · Đậm nhất = đã live · vừa = sắp tới · nhạt = nháp
                      <InfoDot label="Chú giải thanh giờ">Vạch đứng là giờ tối thiểu (đảm bảo thu nhập), cuối thanh là giờ tối đa theo Luật giờ từng người.</InfoDot>
                    </p>
                    {(() => {
                      const rows = workload.load
                        .filter((l) => (workloadRole === "host" ? l.role === "host" : l.role !== "host"))
                        .map((l) => ({ ...l, registered: regLoad.get(l.talentId)?.shifts ?? 0, registeredHours: regLoad.get(l.talentId)?.hours ?? 0 }));
                      return <WorkloadTable load={rows} nameOf={nameOf} showCost={showCost} hideRole maxHeightClass="max-h-[65vh]" emptyText={`Chưa có ca hay đăng ký ${workloadRole === "host" ? "host" : "trợ"} trong tháng này.`} />;
                    })()}
                  </div>
                )}
                {hoursTab === "week" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[var(--text-muted)]">Khi gợi ý người:</span>
                      <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1 font-bold" role="group" aria-label="Ưu tiên khi gợi ý người">
                        {(
                          [
                            ["balance", "Cân bằng"],
                            ["cost", "Tiết kiệm chi phí"],
                            ["gmv", "Tối ưu GMV"]
                          ] as const
                        ).map(([k, l]) => (
                          <button key={k} type="button" aria-pressed={mode === k} onClick={() => changeMode(k)} className={`px-3 py-1.5 rounded-lg ${mode === k ? "seg-on" : "text-[var(--text-muted)]"}`}>
                            {l}
                          </button>
                        ))}
                      </div>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        Chi phí người tuần này: {showCost && weekCost > 0 ? fmtVndShort(weekCost) : "chưa tính được"}
                        {showCost && costMissing > 0 ? ` (${costMissing} ca thiếu rate)` : ""}
                        {!showCost && " — nhập rate ở Talent Pool"}
                      </span>
                    </div>
                    <HoursCostPanel
                      weekStart={weekStart}
                      channels={channels}
                      shifts={shifts}
                      analysis={analysis}
                      rules={rules}
                      talents={p.talents}
                      history={p.talentRateHistory}
                      showCost={showCost}
                      readOnly={readOnly}
                      busy={busy}
                      costLimit={costLimit}
                      onCostLimit={(n) => {
                        setCostLimit(n);
                        setCostPlan(null);
                      }}
                      costPlan={costPlan}
                      onFindCost={() => setCostPlan(planCostCut(ctx, costLimit))}
                      onApplyCost={applyCost}
                      onDropCost={() => setCostPlan(null)}
                      nameOf={nameOf}
                    />
                  </div>
                )}
                {hoursTab === "review" && <MonthReviewPanel month={viewMonth} sessions={p.sessions} talents={p.talents} history={p.talentRateHistory} nameOf={nameOf} showCost={showCost} />}
              </div>
            )}
            {section === "rules" && (
              <div className="space-y-5">
                <RulesPanel key={JSON.stringify(rules)} rules={rules} readOnly={readOnly} busy={busy} onSave={saveRules} />
                <ChangeLogPanel
                  changes={changes}
                  sessions={p.sessions}
                  nameOf={nameOf}
                  colorOf={(id) => personColors.get(id)}
                  editorOf={(id) => editors.get(id)}
                  onOpenShift={(s) => {
                    goWeekOf(s.date);
                    setSelectedKey(`s:${s.id}`);
                  }}
                />
              </div>
            )}
          </div>
        </aside>
        </>
      )}

      {exportOpen && <BrandScheduleExportDialog month={viewMonth} sessions={p.sessions} shiftSlots={p.shiftSlots} planSlotIds={p.planSlotIds} onClose={() => setExportOpen(false)} />}
      {addFor && (
        <OpenSlotModal
          fixedBrand={{ id: addFor.ch.brandId, name: addFor.ch.brandName }}
          channels={p.brandChannels}
          initialPlatform={addFor.ch.platform}
          studios={p.studios}
          brandStudios={p.brandStudios}
          sessions={p.sessions}
          shiftSlots={p.shiftSlots}
          initialDate={addFor.date}
          currentUserId={p.currentUserId}
          onClose={() => setAddFor(null)}
          onCreateSlot={createExtraSlot}
        />
      )}

      {wizardOpen && (
        <OpenMonthWizard
          month={m1}
          today={today}
          channels={wizardChannels}
          sessions={p.sessions}
          shiftSlots={p.shiftSlots}
          saved={months.find((m) => m.month === m1)}
          onClose={() => setWizardOpen(false)}
          onDone={async () => {
            await Promise.all([p.onScheduleChanged(), reloadRoster()]);
            setMonthsNonce((n) => n + 1);
          }}
        />
      )}

      {undo && (
        <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs shadow-2xl">
          <span className="text-[var(--text)] tabular-nums">{undo.text}</span>
          <button type="button" disabled={busy || readOnly} onClick={() => void undoLast()} className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] font-black disabled:opacity-40">
            Hoàn tác
          </button>
          <button type="button" onClick={() => setUndo(null)} aria-label="Đóng hoàn tác" className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {quickShift && quick && (
        <QuickAssign
          key={`${quickShift.key}|${quick.role}`}
          log={historyOf(quickShift)}
          shift={quickShift}
          role={quick.role}
          anchor={quick.rect}
          ctx={ctx}
          analysis={analysis}
          talents={p.talents}
          busy={busy}
          onRole={(role) => setQuick({ ...quick, role })}
          onAssign={(talentId, reason) => {
            setQuick(null);
            void assign(quickShift, quick.role, talentId, reason);
          }}
          onReleaseHost={quickShift.date < today ? undefined : (reason) => {
            setQuick(null);
            void releaseRole(quickShift, "host", reason);
          }}
          onNoAssistant={(value, reason) => {
            setQuick(null);
            void setNoAssistant(quickShift, value, reason);
          }}
          onMore={() => {
            setQuick(null);
            setSelectedKey(quickShift.key);
          }}
          onClose={closeQuick}
        />
      )}
      {selected && (
        <ShiftPanel
          key={`${selected.key}|${selected.date}|${selected.startTime}|${selected.endTime}`}
          log={historyOf(selected)}
          shift={selected}
          analysis={analysis}
          ctx={ctx}
          talents={p.talents}
          history={p.talentRateHistory}
          showCost={showCost}
          revPerGmv={accountRevPerGmv(p.termPeriods ?? [], p.brandPlatformRates ?? [], selected.brandId, selected.platform, selected.date)}
          companyPerHour={companyPerHourOf(selected.date.slice(0, 7), `${selected.brandId}|${platformOf(selected)}`)}
          readOnly={readOnly}
          busy={busy}
          onClose={() => { setSelectedKey(null); setSegFor(null); }}
          onAssign={(s, r, t, reason) => void assign(s, r, t, reason)}
          onNoAssistant={(s, v) => void setNoAssistant(s, v)}
          onRelease={readOnly ? undefined : (s, r) => void releaseRole(s, r)}
          onReopenSignup={(s, d) => void reopenSignup(s, d)}
          onMove={(s, v) => void move(s, v)}
          onRemove={(s) => void remove(s)}
          onFinalizeNow={readOnly ? undefined : (s, thenSegment) => void finalizeNow(s, thenSegment)}
          openSegments={!!selected.sessionId && selected.sessionId === segFor}
          onMode={changeMode}
          sessions={p.sessions}
          onSaveSegments={readOnly ? undefined : saveSegments}
        />
      )}
      {selectedCancelled && (
        <CancelledShiftPanel
          key={selectedCancelled.key}
          shift={selectedCancelled}
          analysis={analysis}
          ctx={ctx}
          talents={p.talents}
          readOnly={readOnly}
          busy={busy}
          onClose={() => setSelectedKey(null)}
          onRestore={(s, h, c) => void reopenCancelled(s, h, c)}
          onReopenOpen={(s) => void reopenCancelled(s)}
        />
      )}
      <RosterChat hideFab open={chatOpen} onOpenChange={setChatOpen} getData={chatData} onOpenShift={openChatShift} onApply={readOnly ? undefined : applyChatProposal} onApplyRules={readOnly ? undefined : applyChatRules} />
    </div>
  );
};
