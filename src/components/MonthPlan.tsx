import { platformText } from "../lib/metricGlossary";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { defaultPlanMonth } from "../lib/defaultMonth";
import { BoostSlot, Brand, BrandChannel, BrandContract, BrandMonthPlan, BrandMonthPlanSlot, BrandMonthlyCommitment, BrandStudio, CalendarEventRow, LiveSession, PlanCampRanges, PlanGroupTargets, PromoScheme, ShiftSlot, Studio, Talent } from "../types";
import { AlertTriangle, CalendarRange, Lock, Save, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { commitmentsRead, contractsRead, upsertMonthlyCommitment } from "../lib/db/brandContracts";
import type { TabPrefetchCtx } from "../lib/db/prefetch";
import { loadRememberedBrandId } from "../lib/defaultBrand";
import { errorMessage } from "../lib/errorMessage";
import { PlanSettings, calendarEventsRead, deleteMonthPlan, fetchBoostSlots, fetchBrandLockedPlanSlots, fetchMonthPlan, fetchPlanStatuses, fetchRetargetHistory, countRegistrationsBySlot, lockMonthPlan, lockedPlanSlotsRead, monthPlanRead, openExtraPlanSlots, planStatusesRead, replacePlanSlots, rebaseMonthPlan, setBoostTargets, upsertMonthPlan } from "../lib/db/monthPlans";
import { INTAKE_ADD_MAX, INTAKE_ALLOCATE_MAX, pickExtraSlots, targetIntake } from "../lib/scheduling/targetIntake";
import { channelHourCost } from "../lib/scheduling/extraHoursCost";
import { addDays } from "../lib/dateUtils";
import { hasLeft } from "../lib/talentStatus";
import { buildCalibration, evaluatePlan } from "../lib/scheduling/planEvaluation";
import { computeCommitmentProgress, monthCommitmentOf, todayVn } from "../lib/performance/brandCommitment";
import { useDefaultBrand } from "../hooks/useDefaultBrand";
import { resolveCampBucketType, campNames } from "../lib/campaignDays";
import { allocatorWeights, applyCampFloor, buildAccountAllocator } from "../lib/performance/allocationModel";
import {
  PlanDraftSlot,
  GROUP_BUCKETS,
  GROUP_LABEL,
  allocateDraftTargets,
  crossBrandCheck,
  daysOfMonth,
  draftKeyOf,
  draftsFromSaved,
  draftsFromSessions,
  groupBreakdown,
  sumGroupTargets,
  draftsFromSuggestion,
  nextSlotForDay,
  settingsFromHistory,
  widenWindow,
  windowBounds,
  slotHours,
  totalsOf,
  validateDrafts
} from "../lib/scheduling/monthPlanGrid";
import { RetargetBatch } from "../lib/scheduling/retarget";
import { boostFillItems, boostLacksTarget, summarizeBoost } from "../lib/scheduling/boost";
import { RebasePlan, RebaseSet, activeDrafts, buildRebase, collectRebase, mergeAllocated } from "../lib/scheduling/rebase";
import { PlanGroupTargetsBlock } from "./PlanGroupTargets";
import { PlanMonthGrid, type GridExtra } from "./monthplan/PlanMonthGrid";
import type { SlotOutcome } from "../lib/scheduling/planWeeks";
import { HistorySummary, RELIABLE_BLOCK_MIN_CA, STRATEGY_LABEL, SuggestResult, SuggestStrategy, buildBorrowedHistory, buildHistory, estimateSlots, suggestMonthPlan } from "../lib/scheduling/suggestEngine";
import { RELIABILITY_LABEL, buildMonthForecaster, forecastReliability, planOutlook, slotForecasts, targetForChance } from "../lib/performance/monthForecast";
import { recordForecastSnapshots, type ForecastSnapshotInput } from "../lib/db/forecastSnapshots";
import { EngineParams } from "../lib/scheduling/engineParams";
import { findBrandStudioId } from "../lib/db/brandStudios";
import { useConfirm, usePrompt } from "../hooks/useConfirm";
import { SessionActionsContext } from "../lib/sessionActionsContext";
import { planScheduledChange } from "../lib/scheduling/scheduledChange";
import { PageHeader } from "./common/PageHeader";

import { fmtMonth, fmtFixed, fmtVndShort, fmtVndFull } from "../lib/format";
import { MonthPicker } from "./common/MonthPicker";
import { channelTitle, platformOf, brandPlatformKey, type ReportPlatform } from "../lib/reportPlatform";
import { platformsOfBrand } from "../lib/channels";
import { planRunRate } from "../lib/performance/planRunRate";
import { InfoDot } from "./common/InfoDot";
import { changeReasonChoices } from "../lib/scheduling/changeReasons";
interface MonthPlanProps {
  /** Sàn của workspace agency (07/10): kế hoạch, target, cam kết của sàn này — không còn nút chuyển sàn trong màn. */
  platform: ReportPlatform;
  /** Brand CÓ KÊNH ở sàn này (App lọc theo brand_channels, 0149). */
  brands: Brand[];
  channels: BrandChannel[];
  studios: Studio[];
  // Lịch sử ca (engine chỉ ăn ca Completed + tiktok_reconciled của đúng brand).
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  promoSchemes: PromoScheme[];
  // Chốt xong → App nạp lại shift_slots để Đăng Ký & Chốt Lịch / lịch thấy ca mới.
  onPlanLocked: () => Promise<void>;
  /** Ghi sửa ca thật (App.handleUpdateSession) — dùng để dời giờ ca đã chốt người từ lưới. */
  onUpdateSession?: (session: LiveSession, base?: LiveSession) => Promise<boolean>;
  engineParams: EngineParams; // admin vặn ở AI Training Center (0095)
  // Phòng live mặc định của brand (0098) — chốt ghi vào ca sinh ra. Cấu hình của brand: CHỈ ĐỌC ở đây, đổi ở CRM →
  // "Hợp đồng & giá" (gộp cấu hình 06/10; trước đó ô chọn phòng nằm ở màn này).
  brandStudios: BrandStudio[];
  /** Sang CRM, bung sẵn "Hợp đồng & giá" của brand × sàn. */
  onOpenCrm?: (brandId: string, platform: "TikTok" | "Shopee") => void;
  // Chỉ để so số ca chạy song song toàn agency với số người (audit workflow #12).
  talents: Talent[];
  /** Sang Điều Phối Lịch Live ("Mở lịch tháng sau" — lối tạo ca cho talent đăng ký từ 25/10). */
  onOpenRoster?: () => void;
  /** Role người đang dùng: sau chốt, đổi target ca có sẵn / chia lại cả tháng chỉ ceo/admin (DB chặn bằng guard 0185 + RPC 0164). */
  role: string;
}

const fmtH = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
const DEFAULT_SETTINGS: PlanSettings = { defaultSlotHours: 3, liveWindowStart: "09:00", liveWindowEnd: "23:00", maxSlotsPerDay: 3, notes: "", blackoutDates: [], targetGmv: 0, campRanges: {}, groupTargets: {}, shopTargetGmv: 0, adsBudget: 0, reserveSlots: [] };
const CAMP_RANGE_LABEL: Record<keyof PlanCampRanges, string> = { dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" };

const nextMonthOf = (month: string, delta: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}`;
};

// Kế Hoạch Tháng — giai đoạn A (0090): lập lưới ngày × ca cho brand, nạp nhanh từ quy tắc lặp,
// chia target theo khung camp của tab 05, chốt → sinh shift_slots. Gợi ý từ lịch sử là giai đoạn B.
// Lượt đọc lúc mở màn — nạp trước trong lúc chờ đợt nạp chung (lib/db/prefetch.ts). Brand mặc định là brand
// đã nhớ (useDefaultBrand ưu tiên nó); chưa nhớ brand nào thì phần theo brand đợi màn mount như cũ.
export function prefetchMonthPlan(_ctx: TabPrefetchCtx): void {
  const next = nextMonthOf(todayVn().slice(0, 7), 1);
  commitmentsRead.prefetch();
  contractsRead.prefetch();
  calendarEventsRead.prefetch();
  planStatusesRead.prefetch(next);
  planStatusesRead.prefetch(todayVn().slice(0, 7));
  const remembered = loadRememberedBrandId();
  if (remembered) {
    monthPlanRead.prefetch(remembered, next, "TikTok");
    lockedPlanSlotsRead.prefetch(remembered, "TikTok");
  }
}

export default function MonthPlan({
  platform: platformProp,
  brands,
  channels,
  studios,
  sessions,
  shiftSlots,
  promoSchemes,
  onPlanLocked,
  onUpdateSession,
  engineParams,
  brandStudios,
  onOpenCrm,
  talents,
  onOpenRoster,
  role
}: MonthPlanProps) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  const sessionActions = useContext(SessionActionsContext);
  const canRetarget = role === "ceo" || role === "admin";
  // Độ tin dự báo từng kênh: CHỈ admin (06/11, user: các role khác đỡ rối chữ).
  const isAdmin = role === "admin";
  const today = todayVn();
  const [brandId, setBrandId] = useDefaultBrand(brands, sessions, today);
  // Kế hoạch theo sàn (0140): mỗi brand × tháng × sàn một kế hoạch, target riêng (user chốt 06/10). Đổi brand mà sàn đã
  // chọn không có ở brand mới thì về sàn đầu của brand đó.
  const platforms = useMemo(() => (brandId ? platformsOfBrand(channels, brandId) : []), [brandId, channels]);
  // Sàn mở sẵn: sàn đã nhớ cùng brand (nút "Lập kế hoạch VERA Shopee" ở Dashboard/Toàn Cảnh/Việc cần làm — rememberBrandId).
  const platform: ReportPlatform = platformProp;
  const brandLabel = (name: string | undefined) => channelTitle(name ?? "", platform, platforms.length > 1).replace(" · ", " ");
  // Lịch sử cho engine/dự báo: chỉ ca CÙNG SÀN (năng suất hai sàn khác nhau — VERA Shopee ~1,6x GMV/giờ TikTok).
  // Kiểm trùng phòng/người (crossBrandCheck) vẫn dùng mọi ca: người và phòng là vật lý, không theo sàn.
  const platformSessions = useMemo(() => sessions.filter((s) => platformOf(s) === platform), [sessions, platform]);
  const [month, setMonth] = useState(nextMonthOf(today.slice(0, 7), 1));
  const [plan, setPlan] = useState<BrandMonthPlan | null>(null);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [drafts, setDrafts] = useState<PlanDraftSlot[]>([]);
  const [dirty, setDirty] = useState(false);
  // Hiện ca dự phòng trên lưới ca (0194) — nhớ lựa chọn theo trình duyệt, mặc định bật.
  // Cam kết tháng đang gõ dở (chuỗi = đang gõ; null = theo số đã lưu / hợp đồng). Khai báo trước để `leaveDirty` tính cả nó.
  const [commitHoursDraft, setCommitHoursDraft] = useState<string | null>(null);
  const [commitGmvDraft, setCommitGmvDraft] = useState<string | null>(null);
  const commitDirty = commitHoursDraft !== null || commitGmvDraft !== null;
  // Đổi brand/tháng (hoặc tải lại trang) khi lưới có sửa chưa lưu thì mất sạch, trước đây không một câu hỏi. Giờ/GMV cam kết gõ dở
  // cũng vậy (audit 27/10: đổi brand là mất số đang gõ, không hỏi).
  const leaveDirty = async () =>
    (!dirty && !commitDirty) ||
    (await confirm(`${dirty ? "Lưới" : "Cam kết tháng"} đang có sửa CHƯA LƯU. Đổi sang kế hoạch khác thì các sửa đó mất. Bỏ các sửa đó?`, { danger: true }));
  useEffect(() => {
    if (!dirty && !commitDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, commitDirty]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Khung sửa tham số lịch + số tham chiếu (một dòng tóm tắt thay thẻ "Tham số lập kế hoạch", đề xuất 27/10). Kế hoạch mới thì mở sẵn.
  const [paramsOpen, setParamsOpen] = useState(false);
  // Ô target của thẻ "Bước tiếp: đặt target tháng" (kế hoạch đã chốt với target 0).
  const [firstTarget, setFirstTarget] = useState("");
  // Chia lại target CẢ LƯỚI sau chốt (0162). `retargetKey` = brand|tháng|sàn đang mở panel — đổi brand/tháng thì panel tự đóng
  // (so khoá lúc vẽ, không dùng effect để reset).
  const [retargetKey, setRetargetKey] = useState<string | null>(null);
  const [retargetTotal, setRetargetTotal] = useState("");
  const [retargetGroups, setRetargetGroups] = useState<PlanGroupTargets>({});
  const [retargetNote, setRetargetNote] = useState("");
  const [retargetPreview, setRetargetPreview] = useState<{ set: RebaseSet; plan: RebasePlan; after: PlanDraftSlot[]; basis: "v2" | "engine" } | null>(null);
  const [retargetBusy, setRetargetBusy] = useState(false);
  const [retargetHistory, setRetargetHistory] = useState<RetargetBatch[]>([]);
  // Ca bổ sung (0200): bỏ chọn theo khoá ngày|giờ; hạn đăng ký mặc định 48 giờ sau lúc mở bảng.
  const [extraOff, setExtraOff] = useState<Set<string>>(new Set());
  const [extraDeadline, setExtraDeadline] = useState("");
  const [extraBusy, setExtraBusy] = useState(false);
  const [commitments, setCommitments] = useState<BrandMonthlyCommitment[]>([]);
  const [contracts, setContracts] = useState<BrandContract[]>([]);
  const [suggestion, setSuggestion] = useState<{ history: HistorySummary; result: SuggestResult } | null>(null);
  // Cam kết CỦA THÁNG NÀY (gộp cấu hình 06/10): chỗ nhập duy nhất. Mặc định = điều khoản hợp đồng ở CRM; sửa ở đây là
  // lưu thật vào dòng cam kết của tháng (trước đó là ô "giờ cần xếp" không lưu + module Cam Kết Hợp Đồng riêng).
  const [commitSaving, setCommitSaving] = useState(false);
  const [events, setEvents] = useState<CalendarEventRow[]>([]);
  const [strategy, setStrategy] = useState<SuggestStrategy>("max");
  const [compare, setCompare] = useState<Record<SuggestStrategy, SuggestResult> | null>(null);
  // Nhắc việc: brand chưa chốt kế hoạch cho THÁNG SAU (theo hôm nay), bất kể đang xem tháng nào.
  const [nextMonthMissing, setNextMonthMissing] = useState<string[]>([]);
  // Kế hoạch THÁNG NÀY còn nháp (đã tạo, chưa chốt) — việc đang treo. Mở màn thì nhảy về đó thay vì tháng sau
  // (lib/defaultMonth.ts, audit người mới 2026-10-04: 04/10 kế hoạch T10 CROCS còn nháp mà màn mở T11 trống).
  const [curMonthDrafts, setCurMonthDrafts] = useState<Brand[]>([]);
  const userPicked = useRef(false);
  // Giai đoạn D: mọi ca kế hoạch đã chốt của brand (mọi tháng) → đối chiếu thực tế + hiệu chỉnh.
  const [lockedSlots, setLockedSlots] = useState<BrandMonthPlanSlot[]>([]);
  const [lockedSlotsTick, setLockedSlotsTick] = useState(0);
  const [boostSlots, setBoostSlots] = useState<BoostSlot[]>([]);
  const boostFilling = useRef(false);

  const brand = brands.find((b) => b.id === brandId);
  const brandStudioId = findBrandStudioId(brandStudios, brandId, platform);
  const brandStudio = studios.find((s) => s.id === brandStudioId);

  useEffect(() => {
    commitmentsRead.take().then(setCommitments).catch(() => setCommitments([]));
    contractsRead.take().then(setContracts).catch(() => setContracts([]));
    calendarEventsRead.take().then(setEvents).catch(() => setEvents([]));
  }, []);
  const nextMonth = nextMonthOf(today.slice(0, 7), 1);
  // `initial` = lượt mount (lấy bản nạp trước nếu có); sau khi chốt/xoá kế hoạch thì luôn đọc mới.
  const refreshMissing = (initial = false) => {
    // Banner "tháng này còn nháp" cũng đọc lại sau chốt/xoá — trước đây chỉ tính lúc mở màn nên chốt xong vẫn nhắc (audit 27/10).
    if (!initial)
      fetchPlanStatuses(today.slice(0, 7))
        .then((m) => setCurMonthDrafts(brands.filter((b) => m.get(brandPlatformKey(b.id, platformProp))?.status === "draft")))
        .catch(() => undefined);
    (initial ? planStatusesRead.take(nextMonth) : fetchPlanStatuses(nextMonth))
      .then((m) =>
        setNextMonthMissing(
          // Chỉ sàn của workspace (07/10): kế hoạch sàn khác thuộc workspace của sàn đó.
          brands.filter((b) => m.get(brandPlatformKey(b.id, platformProp))?.status !== "locked").map((b) => b.name)
        )
      )
      .catch(() => setNextMonthMissing([]));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => refreshMissing(true), [brands, nextMonth, platformProp]);
  useEffect(() => {
    const cur = today.slice(0, 7);
    let alive = true;
    planStatusesRead.take(cur).then((m) => {
      if (!alive) return;
      const drafts = brands.filter((b) => m.get(brandPlatformKey(b.id, platformProp))?.status === "draft");
      setCurMonthDrafts(drafts);
      // Chỉ nhảy tháng khi chính brand đang mở có nháp tháng này (đến từ nút "Chốt kế hoạch" của brand khác thì
      // giữ đúng brand đó); brand khác còn nháp thì banner bên dưới nhắc.
      if (userPicked.current || !drafts.some((b) => b.id === brandId)) return;
      setMonth(defaultPlanMonth(today, new Set([cur])));
    }).catch(() => {});
    return () => { alive = false; };
    // Chỉ lúc mount: sau khi người dùng tự chọn brand/tháng thì không nhảy nữa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!brandId) return;
    let alive = true;
    (lockedSlotsTick === 0 ? lockedPlanSlotsRead.take(brandId, platform) : fetchBrandLockedPlanSlots(brandId, platform)).then((r) => alive && setLockedSlots(r)).catch(() => alive && setLockedSlots([]));
    return () => { alive = false; };
  }, [brandId, platform, lockedSlotsTick]);
  // Hiệu chỉnh cho engine: từ mọi tháng KHÁC tháng đang lập (tránh tự soi vào chính nó).
  const calibration = useMemo(() => {
    const others = lockedSlots.filter((ps) => !ps.date.startsWith(month));
    if (others.length === 0) return null;
    const byMonth = new Map<string, BrandMonthPlanSlot[]>();
    for (const ps of others) { const l = byMonth.get(ps.date.slice(0, 7)) ?? []; l.push(ps); byMonth.set(ps.date.slice(0, 7), l); }
    const cal = buildCalibration([...byMonth.values()].map((l) => evaluatePlan(l, shiftSlots, sessions)), engineParams);
    return cal.observations > 0 ? cal : null;
  }, [lockedSlots, month, shiftSlots, sessions, engineParams]);

  const recentRef = useRef({ list: platformSessions, today });
  // Chạy TRƯỚC effect nạp kế hoạch bên dưới (cùng lượt commit, theo thứ tự khai báo).
  useEffect(() => {
    recentRef.current = { list: platformSessions, today };
  }, [platformSessions, today]);
  useEffect(() => {
    if (!brandId) return;
    let alive = true;
    setLoading(true);
    setMsg(null);
    monthPlanRead.take(brandId, month, platform)
      .then((r) => {
        if (!alive) return;
        if (r) {
          setPlan(r.plan);
          setSettings({ defaultSlotHours: r.plan.defaultSlotHours, liveWindowStart: r.plan.liveWindowStart, liveWindowEnd: r.plan.liveWindowEnd, maxSlotsPerDay: r.plan.maxSlotsPerDay, notes: r.plan.notes, blackoutDates: r.plan.blackoutDates, targetGmv: r.plan.targetGmv, campRanges: r.plan.campRanges, groupTargets: r.plan.groupTargets, shopTargetGmv: r.plan.shopTargetGmv, adsBudget: r.plan.adsBudget, reserveSlots: r.plan.reserveSlots ?? [] });
          setDrafts(draftsFromSaved(r.slots));
        } else {
          setPlan(null);
          // Tháng chưa có kế hoạch: khung giờ / ca mỗi ngày / độ dài ca lấy theo lịch thật 60 ngày gần nhất của kênh (06/11).
          // Đọc qua ref: ca nạp lại (sessions đổi) KHÔNG được chạy lại effect này — nó xoá lưới nháp đang sửa.
          const { list, today: t } = recentRef.current;
          const from = addDays(t, -60);
          setSettings(settingsFromHistory(DEFAULT_SETTINGS, list.filter((x) => x.brandId === brandId && x.status !== "Cancelled" && x.date >= from && x.date <= t)));
          setDrafts([]);
        }
        setDirty(false);
        setSuggestion(null);
        setCompare(null);
        setCommitHoursDraft(null); // số đang gõ là của brand × sàn × tháng cũ — không mang sang
        setCommitGmvDraft(null);
      })
      .catch((e) => alive && setMsg(`Không tải được kế hoạch: ${errorMessage(e)}`))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [brandId, month, platform]);

  const monthCommit = useMemo(
    () => monthCommitmentOf(commitments, contracts, brandId, platform, `${month}-01`),
    [commitments, contracts, brandId, platform, month]
  );
  const commitHoursText = commitHoursDraft ?? (monthCommit.source === "none" ? "" : String(monthCommit.hours));
  const commitGmvText = commitGmvDraft ?? (monthCommit.gmv === undefined ? "" : String(monthCommit.gmv));
  // Engine xếp đúng số giờ cam kết của tháng (đang gõ cũng tính — để "Gợi ý phân bổ" thử ngay số mới).
  const planHours = Number(commitHoursText) > 0 ? Number(commitHoursText) : 0;
  // GMV cam kết (audit workflow 2026-10-04 #7): so với Target GMV tháng của kế hoạch.
  const committedGmv = Number(commitGmvText) > 0 ? Number(commitGmvText) : 0;
  // Tiến độ giao giờ của tháng đang xem — cùng hàm với Toàn Cảnh Brand / Nhân sự ca / tab Hợp Đồng của brand.
  const commitProgress = useMemo(
    () =>
      planHours > 0
        ? computeCommitmentProgress(
            { id: "cur", brandId, platform, periodMonth: `${month}-01`, committedHours: planHours, committedGmv: committedGmv || undefined, isOverride: monthCommit.source === "month" },
            brands.find((b) => b.id === brandId)?.name ?? "",
            sessions,
            today
          )
        : null,
    [planHours, committedGmv, brandId, platform, month, monthCommit.source, brands, sessions, today]
  );

  /** Ghi cam kết tháng đang xem (nếu có sửa). Trả false khi lỗi — nơi gọi dừng lại. */
  const saveCommitment = async (): Promise<boolean> => {
    if (!commitDirty || !brandId) return true;
    const hoursRaw = commitHoursText.trim();
    const hours = hoursRaw === "" ? 0 : Number(hoursRaw);
    const gmvRaw = commitGmvText.trim();
    const gmv = gmvRaw === "" ? undefined : Number(gmvRaw);
    if (!Number.isFinite(hours) || hours < 0 || (gmv !== undefined && (!Number.isFinite(gmv) || gmv < 0))) {
      setMsg(`Giờ / ${platformText("GMV", platform)} cam kết phải là số không âm (để trống ${platformText("GMV", platform)} nếu không cam kết).`);
      return false;
    }
    // 10/10: VERA TikTok T10 lưu giờ cam kết = 550.000.000 (target GMV gõ nhầm vào ô giờ) ⇒ "thiếu 549.999.787,7h". Một kênh một tháng
    // không thể quá ~2.000 giờ (744h/phòng × vài phòng) — số lớn hơn gần như chắc là tiền.
    if (hours > 2000) {
      setMsg(`Giờ cam kết ${hours.toLocaleString("vi-VN")} giờ quá lớn — có phải số tiền? ${platformText("Target GMV", platform)} nhập ở ô "${platformText("Target GMV", platform)} tháng".`);
      return false;
    }
    // 05/12: FUJIWA T12 lưu GMV cam kết = 450 (gõ thiếu số 0) ⇒ thưởng GMV tính sai. GMV cam kết một kênh một tháng dưới 1 triệu
    // gần như chắc là gõ thiếu.
    if (gmv !== undefined && gmv > 0 && gmv < 1_000_000) {
      setMsg(`${platformText("GMV", platform)} cam kết ${gmv.toLocaleString("vi-VN")} quá nhỏ — thiếu số 0?`);
      return false;
    }
    setCommitSaving(true);
    try {
      const row = await upsertMonthlyCommitment({
        brandId,
        periodMonth: `${month}-01`,
        platform,
        committedHours: hours,
        committedGmv: gmv,
        // 05/12: cam kết là số của tháng (hợp đồng không còn mang giờ / GMV) — mọi dòng nhập ở đây là số thật của tháng.
        isOverride: true
      });
      setCommitments((prev) => [...prev.filter((c) => !(c.brandId === row.brandId && platformOf(c) === platformOf(row) && c.periodMonth === row.periodMonth)), row]);
      setCommitHoursDraft(null);
      setCommitGmvDraft(null);
      return true;
    } catch (e) {
      setMsg(`Không lưu được cam kết tháng: ${errorMessage(e)}`);
      return false;
    } finally {
      setCommitSaving(false);
    }
  };
  // Target và khoảng camp là của riêng kế hoạch (0094) — không đọc Report Tháng.
  const targetTotal = settings.targetGmv > 0 ? settings.targetGmv : 0;
  const campRanges = settings.campRanges;
  const locked = plan?.status === "locked";
  // Run-rate của THÁNG ĐANG XEM từ kế hoạch đã chốt — một phép nối ca kế hoạch → ca thật cho cả lưới (thực đạt từng ca, % ngày/tuần) và
  // danh sách ca ngoài kế hoạch, cùng hàm Dashboard dùng nên số khớp (cùng bỏ ca "loại khỏi báo cáo").
  const monthRR = useMemo(() => {
    if (!locked) return null;
    const planSlots = lockedSlots.filter((ps) => ps.date.startsWith(month));
    if (planSlots.length === 0) return null;
    return planRunRate(month, planSlots, shiftSlots, platformSessions.filter((s) => s.brandId === brandId), today, platform, campRanges);
  }, [locked, lockedSlots, month, shiftSlots, platformSessions, brandId, today, platform, campRanges]);
  const outcomeById = useMemo(() => {
    const m = new Map<string, SlotOutcome>();
    for (const x of monthRR?.slots ?? []) m.set(x.planSlot.id, { state: x.state, actual: x.actual });
    return m;
  }, [monthRR]);
  const outcomeOf = (d: PlanDraftSlot) => (d.id ? outcomeById.get(d.id) : undefined);
  // Ca kế hoạch đã huỷ (ca chờ/ca thật huỷ sau chốt) vẫn nằm trong kế hoạch — brand thấy gạch ngang; huỷ trước ngày thì target đã dồn
  // sang ca sắp tới (0236), huỷ trong ngày/đã qua thì giữ target (ca hụt) — nhưng KHÔNG
  // còn là giờ live. 30/11: CROCS T12 lưới 103 ca/306,5h trong khi lịch thật 91 ca/269,5h, vì 12 ca huỷ vẫn cộng giờ ⇒ "vượt 46,5h" sai.
  // Giờ/số ca/dự báo/kiểm lỗi của lưới chỉ tính ca còn chạy; Σ target vẫn tính cả ca huỷ (luật run-rate).
  const liveDrafts = useMemo(() => (locked ? drafts.filter((d) => !(d.id && outcomeById.get(d.id)?.state === "cancelled")) : drafts), [locked, drafts, outcomeById]);
  const totals = useMemo(() => ({ ...totalsOf(liveDrafts), target: totalsOf(drafts).target }), [drafts, liveDrafts]);
  const errors = useMemo(() => validateDrafts(liveDrafts, settings), [liveDrafts, settings]);
  // #12: kế hoạch từng brand không thấy brand khác — trùng phòng mặc định + số ca chạy song song toàn agency.
  const crossBrand = useMemo(
    () => crossBrandCheck(liveDrafts, { brandId, platform, studioId: brandStudioId || undefined, sessions, shiftSlots, today }),
    [liveDrafts, brandId, platform, brandStudioId, sessions, shiftSlots, today]
  );
  const hostCapacity = talents.filter((t) => t.role !== "Assistant" && !hasLeft(t, `${month}-01`)).length;
  const overCapacity = crossBrand.peak && (crossBrand.peak.concurrent > studios.length || crossBrand.peak.concurrent > hostCapacity) ? crossBrand.peak : null;
  // 0091: kế hoạch đã chốt vẫn sửa được; "Chốt lại" đồng bộ ca (thêm mới / huỷ ca mở bị bỏ).
  const editable = true;
  const unsynced = locked ? drafts.filter((d) => !d.slotId).length : 0;
  // Kế hoạch ĐÃ CHỐT (audit workflow 2026-10-04 #3/#4; DB chặn bằng trigger 0133): ca đã chốt người không dời/bỏ
  // trong lưới được — "Chốt lại" chỉ huỷ ca CÒN MỞ, nên ca cũ sẽ giữ nguyên giờ cũ kèm host và một ca mới mở thêm
  // ở giờ mới. Muốn dời giờ thì sửa CA THẬT (moveStaffed); ô nháp của ca đó không sửa giờ trực tiếp. Ca ngày đã qua giữ nguyên giờ + target như lúc chốt (mẫu số run-rate).
  const finalizedSlotIds = useMemo(() => new Set(shiftSlots.filter((sl) => sl.status === "finalized").map((sl) => sl.id)), [shiftSlots]);
  const isPastFrozen = (d: PlanDraftSlot) => locked && !!d.id && d.date < today;
  const isStaffed = (d: PlanDraftSlot) => locked && !!d.slotId && finalizedSlotIds.has(d.slotId);
  const timeLocked = (d: PlanDraftSlot) => isPastFrozen(d) || isStaffed(d);
  const eventByDate = useMemo(() => new Map(events.map((e) => [e.date, e])), [events]);
  const brandSchemes = useMemo(() => promoSchemes.filter((sc) => sc.brandId === brandId).map((sc) => ({ start: sc.startDate, end: sc.endDate, label: sc.title })), [promoSchemes, brandId]);
  const history = useMemo(() => buildHistory(platformSessions, brandId, today, { events, schemes: brandSchemes, params: engineParams }), [platformSessions, brandId, today, events, brandSchemes, engineParams]);
  // ---- Đ12: brand chưa có ca đối soát nào ----------------------------------------------------
  // `buildHistory` lọc theo brandId, rỗng ⇒ brandGmvPerHour = 0 ⇒ suggestMonthPlan trả mảng rỗng.
  // Lối ra: mượn HÌNH DẠNG của toàn agency, MỨC thì lấy từ chính cam kết của brand (không bịa).
  const coldStart = history.brandGmvPerHour <= 0;
  // Mức mặc định suy từ chính con số brand đã cam kết: target tháng ÷ giờ cần xếp. Đây là kỳ vọng
  // của brand chứ không phải phỏng đoán của engine, nên dùng làm mặc định là trung thực.
  const autoLevel = useMemo(
    () => (targetTotal > 0 && planHours > 0 ? targetTotal / planHours : 0),
    [targetTotal, planHours]
  );
  const [levelOverride, setLevelOverride] = useState(0); // 0 = dùng autoLevel
  const borrowLevel = levelOverride > 0 ? levelOverride : autoLevel;
  const borrowLevelSource = levelOverride > 0 ? "(bạn nhập tay)" : `(suy từ ${platformText("Target GMV", platform)} tháng ÷ giờ cần xếp)`;
  const borrowedHistory = useMemo(
    () =>
      coldStart && borrowLevel > 0
        ? buildBorrowedHistory(platformSessions, today, { events, schemes: brandSchemes, params: engineParams }, borrowLevel, borrowLevelSource)
        : null,
    [coldStart, borrowLevel, borrowLevelSource, platformSessions, today, events, brandSchemes, engineParams]
  );
  // Lịch sử engine THỰC SỰ dùng. Có lịch sử thật thì luôn ưu tiên lịch sử thật — không bao giờ mượn
  // đè lên dữ liệu của chính brand.
  const engineHistory = coldStart && borrowedHistory ? borrowedHistory : history;

  const estimateCtx = useMemo(() => ({ camp: campRanges, events, schemes: brandSchemes, calibration: calibration?.blockFactors }), [campRanges, events, brandSchemes, calibration]);
  // Chia target ca bằng engine v2 (2026-10-09, lib/performance/allocationModel.ts): giờ × loại ngày × khung giờ bắt đầu × vị trí ngày
  // trong đợt, fit đồng thời, trộn với cách cũ (user chốt 2026-09-28: ca 11–13h lịch sử chỉ ~0,8 lần mặt bằng mà nhận target ngang ca
  // 19–20h thì % Target đỏ vì KHUNG, không vì host). Tham số + bảng backtest ở AI Training Center.
  // null khi brand chưa đủ lịch sử cho cả hai cách ⇒ vẫn chia theo dự báo engine như trước.
  const allocator = useMemo(
    // Lịch sử xếp loại ngày theo lịch cố định, KHÔNG theo khung camp tháng đang lập: khung nhập tay là ngày của THÁNG NÀY,
    // áp lên T6–T9 nó xoá D-Day/Mid-Month/Pay Day cũ khỏi lịch sử (07/10: nhập D-Day 8–11 ⇒ GMV/giờ D-Day = ngày thường ⇒ target ca
    // D-Day bằng ca thường, thấp hơn dự báo cả chục triệu). Khung nhập tay chỉ dùng để xếp loại cho CA CỦA THÁNG (allocationWeights).
    () => buildAccountAllocator(platformSessions.filter((s) => s.brandId === brandId), month, engineParams),
    [platformSessions, brandId, month, engineParams]
  );
  // Kênh chưa đủ lịch sử cho v2 chia theo dự báo engine — sàn ngày Campaign vẫn phải áp, nếu không FUJIWA/Franklin Shopee
  // lại in ra ngày Campaign thấp hơn ngày thường (đo 15/11: FUJIWA Mid-Month ×0,94, Franklin Shopee Pay Day ×0,65).
  const campFloors = {
    dday: engineParams.allocFloorDday,
    midmonth: engineParams.allocFloorMidmonth,
    payday: engineParams.allocFloorPayday
  };
  const allocationWeights = (next: PlanDraftSlot[], forecasts: number[], camp = campRanges) => {
    const bucketOf = (d: string) => resolveCampBucketType(d, platform, camp);
    return allocator ? allocatorWeights(allocator, next, bucketOf).blended : applyCampFloor(forecasts, next, bucketOf, campFloors);
  };
  // Dự báo GMV từng ca = engine target v3 (lib/performance/monthForecast.ts, 10/10): cùng mô hình hình dạng với bộ chia target, mức
  // = trung bình nhân (28 ngày gần nhất, 3 tháng gần nhất), ngày giờ vượt vùng lịch sử bị giảm. Thay `estimateSlots` (đếm uplift camp
  // hai lần — sai số tổng tháng lúc lập 31% so với 13%). Brand chưa đủ 15 ca lịch sử (cold start mượn hình dạng) vẫn rơi về engine cũ.
  const forecaster = useMemo(
    () => buildMonthForecaster(platformSessions.filter((s) => s.brandId === brandId), month, engineParams),
    [platformSessions, brandId, month, engineParams]
  );
  const forecastsFor = (next: { date: string; startTime: string; endTime: string }[], ctx: typeof estimateCtx = estimateCtx): number[] =>
    forecaster ? slotForecasts(forecaster, next, (d) => resolveCampBucketType(d, platform, ctx.camp ?? campRanges)) : estimateSlots(engineHistory, next, ctx);
  const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  // Ca tăng cường (0165): ca OP mở thêm sau khi chốt tự có dòng ở DB (trigger) nhưng chưa có target — điền target đề xuất = dự báo engine của
  // CHÍNH ca đó. Không cộng vào target tháng / run-rate (bảng riêng plan_boost_slots), các ca kế hoạch khác không đổi. Engine chạy ở client
  // nên DB không tự điền được; mở Kế Hoạch Tháng của kênh là đủ để điền. Lỗi điền không chặn việc xem danh sách.
  useEffect(() => {
    if (!plan || !locked) return;
    let alive = true;
    (async () => {
      try {
        let rows = await fetchBoostSlots(plan.id);
        const pending = rows.filter((x) => x.targetPending);
        if (pending.length > 0 && !boostFilling.current) {
          boostFilling.current = true;
          try {
            // Engine không dự báo được (kênh ít lịch sử) ⇒ target/giờ của chính kế hoạch × giờ ca.
            const t = totalsOf(drafts);
            const perHour = t.hours > 0 ? t.target / t.hours : 0;
            const items = boostFillItems(pending, forecastsFor(pending), pending.map((b) => perHour * slotHours(b)));
            if (items.length > 0 && (await setBoostTargets(plan.id, items)) > 0) rows = await fetchBoostSlots(plan.id);
          } catch (e) {
            console.warn("Điền target ca tăng cường không được:", e);
          } finally {
            boostFilling.current = false;
          }
        }
        if (alive) setBoostSlots(rows);
      } catch {
        if (alive) setBoostSlots([]);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id, locked, shiftSlots.length, lockedSlotsTick, forecaster, engineHistory]);
  // Target theo nhóm ngày (0161): nhóm nào ops đã nhập thì ca nhóm đó chia đúng số ấy, nhóm trống chia phần còn lại của target tháng.
  const groupSpec = (targets = settings.groupTargets, camp = campRanges) => ({ bucketOf: (d: string) => resolveCampBucketType(d, platform, camp), targets, floors: campFloors });
  // Target đi theo lưới (user chốt 2026-09-21): ở giai đoạn NHÁP, mọi thay đổi cấu trúc (thêm/bỏ/dời
  // ca, đổi giờ, cấm ngày, nạp quy tắc) → chia lại target tháng theo dự báo mới của cả lưới, không
  // chờ bấm "Chia target theo dự báo". Sau khi CHỐT, target/ca là số cam kết với brand/host — không
  // chia lại; ca thêm sau chốt mang target = dự báo riêng của nó, phần bù/run-rate là việc của module
  // hỗ trợ vận hành (sau). Sửa target/ca bằng tay không kích hoạt chia lại (thanh "Tổng target" báo lệch).
  const withForecast = (next: PlanDraftSlot[], target = targetTotal, ctx = estimateCtx, groupTargets = settings.groupTargets): PlanDraftSlot[] => {
    if (next.length === 0) return next;
    const w = forecastsFor(next, ctx);
    const camp = ctx.camp ?? campRanges;
    // Ngày Campaign có sàn target nên dùng ngưỡng riêng, nếu không gần như ca camp nào cũng bị cờ (15/11).
    const flag = (d: PlanDraftSlot) => ({
      ...d,
      highExpectation: d.expectedGmv
        ? d.targetGmv > d.expectedGmv * (resolveCampBucketType(d.date, platform, camp) === "daily" ? engineParams.highExpectationRatio : engineParams.highExpectationRatioCamp)
        : d.highExpectation
    });
    const total = Math.max(target, sumGroupTargets(groupTargets));
    if (!locked && total > 0) return allocateDraftTargets(next, total, allocationWeights(next, w, camp), w, groupSpec(groupTargets, camp)).map(flag);
    return next.map((d, i) => flag({
      ...d,
      expectedGmv: w[i] > 0 ? Math.round(w[i]) : d.expectedGmv,
      targetGmv: locked && !d.id && d.targetGmv === 0 && w[i] > 0 ? Math.round(w[i]) : d.targetGmv
    }));
  };
  const toggleBlackout = async (day: string) => {
    // Kế hoạch đã chốt: cấm live bỏ ca của ngày đó khỏi kế hoạch = trừ target của chúng khỏi target tháng — hỏi như nút bỏ từng ca
    // (audit 27/10: trước đây bỏ âm thầm). Ca không chạy được nhưng vẫn tính mẫu số run-rate thì huỷ ở Bảng Vận Hành.
    if (locked && !settings.blackoutDates.includes(day)) {
      const gone = drafts.filter((d) => d.date === day && d.id && !timeLocked(d));
      const lost = totalsOf(gone).target;
      if (gone.length > 0 && !(await confirm(
        `Cấm live ${day.slice(8)}/${day.slice(5, 7)} sẽ BỎ ${gone.length} ca khỏi kế hoạch đã chốt${lost > 0 ? ` — target ${fmtVndShort(lost)} bị trừ khỏi target tháng` : ""}.`,
        { danger: true }
      ))) return;
    }
    setSettings((st) => ({ ...st, blackoutDates: st.blackoutDates.includes(day) ? st.blackoutDates.filter((d) => d !== day) : [...st.blackoutDates, day].sort() }));
    // Ca đã chốt người của ngày đó giữ lại — DB không cho bỏ (0133), huỷ ở Cửa sổ Ca Live trước.
    setDrafts((prev) => withForecast(prev.filter((d) => d.date !== day || settings.blackoutDates.includes(day) || timeLocked(d))));
    setDirty(true);
  };

  const days = useMemo(() => daysOfMonth(month), [month]);
  const leading = (new Date(`${days[0]}T00:00:00`).getDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(leading).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  const draftsByDay = useMemo(() => {
    const m = new Map<string, PlanDraftSlot[]>();
    for (const d of drafts) {
      const l = m.get(d.date) ?? [];
      l.push(d);
      m.set(d.date, l);
    }
    for (const l of m.values()) l.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return m;
  }, [drafts]);

  const update = (key: string, patch: Partial<PlanDraftSlot>) => {
    const structural = patch.startTime !== undefined || patch.endTime !== undefined || patch.date !== undefined;
    setDrafts((prev) => {
      const next = prev.map((d) => (d.key === key ? { ...d, ...patch } : d));
      return structural ? withForecast(next) : next;
    });
    setDirty(true);
  };
  const remove = async (key: string) => {
    const d = drafts.find((x) => x.key === key);
    // Bỏ ca khỏi kế hoạch đã chốt = bỏ luôn target của nó khỏi target tháng. Còn HUỶ ca (0236, 01/12): huỷ trước ngày live thì target
    // tự dồn sang ca sắp tới, tổng tháng giữ nguyên — muốn vậy thì huỷ ca, đừng bỏ khỏi lưới. Nói rõ trước khi bỏ.
    if (locked && d?.id && d.targetGmv > 0 && !(await confirm(
      `Bỏ ca ${d.date.slice(8)}/${d.date.slice(5, 7)} ${d.startTime}–${d.endTime} khỏi kế hoạch đã chốt?\n\nTarget ${fmtVndShort(d.targetGmv)} của ca này sẽ bị trừ khỏi target tháng. Ca không live được thì huỷ ở Bảng Vận Hành — target tự dồn sang ca sau.`,
      { danger: true }
    ))) return;
    setDrafts((prev) => withForecast(prev.filter((x) => x.key !== key)));
    setDirty(true);
  };
  // Dời giờ ca đã chốt người: sửa CA THẬT (đúng đường Cửa sổ Ca Live — kiểm tra quyền, tháng đã đóng, ca đã có số), rồi trigger
  // sync_session_plan_time (0185) kéo ca chờ + ca kế hoạch theo; ở đây chỉ cập nhật ô nháp tương ứng, giữ nguyên các sửa chưa lưu khác.
  const moveStaffed = async (key: string, startTime: string, endTime: string): Promise<boolean> => {
    const d = drafts.find((x) => x.key === key);
    const sessionId = d?.slotId ? shiftSlots.find((sl) => sl.id === d.slotId)?.sessionId : undefined;
    const session = sessionId ? sessions.find((x) => x.id === sessionId) : undefined;
    if (!d || !session || !onUpdateSession) {
      setMsg("Không tìm thấy ca thật của ca này — đổi giờ ở Cửa sổ Ca Live.");
      return false;
    }
    const errors = validateDrafts(liveDrafts.map((x) => (x.key === key ? { ...x, startTime, endTime } : x)), settings);
    if (errors.length > 0) {
      setMsg(errors[0]);
      return false;
    }
    // Cùng luật đổi lịch với Cửa sổ ca / Điều Phối (21/11): ca chưa diễn ra ⇒ ghi lý do, vào sổ đổi lịch chung (roster_changes).
    const next = { date: session.date, startTime, endTime, studioId: session.studioId, hostId: session.hostId, coHostId: session.coHostId };
    let ok: boolean;
    if (planScheduledChange(session, next, todayVn()).viaRoster && sessionActions.reschedule) {
      const reason = await prompt(`Lý do dời ca ${d.date.slice(8)}/${d.date.slice(5, 7)} ${session.startTime}–${session.endTime} sang ${startTime}–${endTime} (host/trợ được báo)`, { choices: changeReasonChoices(false, true), placeholder: "Hoặc nhập lý do khác" });
      if (!reason?.trim()) return false;
      ok = await sessionActions.reschedule(session, next, reason);
    } else ok = await onUpdateSession({ ...session, startTime, endTime }, session);
    if (!ok) return false;
    setDrafts((prev) => withForecast(prev.map((x) => (x.key === key ? { ...x, startTime, endTime } : x))));
    setMsg(`Đã dời ca ${d.date.slice(8)}/${d.date.slice(5, 7)} sang ${startTime}–${endTime}; host/trợ giữ nguyên.`);
    await onPlanLocked();
    setLockedSlotsTick((t) => t + 1);
    return true;
  };
  const addForDay = (day: string) => {
    const s = nextSlotForDay(day, drafts, settings);
    if (!s) {
      setMsg(`Ngày ${day}: đã đủ ${settings.maxSlotsPerDay} ca hoặc hết chỗ trong khung ${settings.liveWindowStart}-${settings.liveWindowEnd}.`);
      return;
    }
    setDrafts((prev) => withForecast([...prev, s]));
    setDirty(true);
  };
  // Ca đã nhập sẵn (file lịch / tạo tay) của brand × sàn × tháng đang xem — nguồn của "Dựng lưới từ ca đã nhập" và của số ca
  // Chốt sẽ GẮN thay vì mở ca chờ đăng ký (0151).
  const monthSessions = useMemo(
    () => platformSessions.filter((s) => s.brandId === brandId && s.date.slice(0, 7) === month && s.status !== "Cancelled"),
    [platformSessions, brandId, month]
  );
  // Lịch tháng đã nhập bằng file thì kế hoạch phải dựng theo ĐÚNG lịch đó: lưới nháp tự sinh gần như không khớp ca thật (đo 07/10:
  // CROCS T10 26/75 ca khớp giờ) nên chốt nó sẽ mở hàng chục ca chờ đăng ký trùng và để 60+ ca thật "ngoài kế hoạch, target 0".
  const loadFromSessions = async () => {
    if (monthSessions.length === 0) {
      setMsg(`${brandLabel(brand?.name)} chưa có ca nào đã nhập trong tháng ${fmtMonth(month)}.`);
      return;
    }
    if (!locked && drafts.length > 0 && !(await confirm(`Dựng lại lưới theo ${monthSessions.length} ca đã nhập? ${drafts.length} ca nháp đang có sẽ bị thay.`))) return;
    // Kế hoạch đã chốt: DB chặn thêm ca vào ngày đã qua (guard_locked_plan_slot, 0133) — đưa ca đã qua vào lưới thì "Chốt lại" báo P0001
    // và không lưu được gì (10/10: VERA Shopee T10 có ca 02–04/10 chưa nằm trong kế hoạch). Ca đó ở lại ngoài kế hoạch, target 0.
    const usable = locked ? monthSessions.filter((x) => x.date >= today) : monthSessions;
    const skippedPast = monthSessions.length - usable.length;
    const { next, added, duplicates } = draftsFromSessions(usable, locked ? drafts : []);
    const perDay = new Map<string, number>();
    for (const d of next) perDay.set(d.date, (perDay.get(d.date) ?? 0) + 1);
    setSettings((st) => ({
      ...st,
      maxSlotsPerDay: Math.min(8, Math.max(st.maxSlotsPerDay, ...perDay.values())),
      ...widenWindow(st, next)
    }));
    const fileTarget = totalsOf(next).target;
    let result: PlanDraftSlot[];
    if (fileTarget > 0) {
      // Target đã ghi trên ca thật: giữ nguyên từng ca, KHÔNG chia lại; target tháng = tổng.
      if (!locked) setSettings((st) => ({ ...st, targetGmv: Math.round(fileTarget) }));
      // Kế hoạch đã chốt: ca vừa thêm (chưa có id, target 0) nhận target = dự báo riêng của ca — withForecast không đụng ca cũ
      // (10/10: bấm "Dựng lưới" ở VERA Shopee thêm 17 ca nhưng cả 17 ca target 0 vì nhánh này bỏ qua withForecast).
      result = locked ? withForecast(next) : next;
    } else {
      result = withForecast(next);
    }
    setDrafts(result);
    setDirty(true);
    const noTarget = result.filter((d) => d.targetGmv <= 0).length;
    setMsg(
      `${locked ? `Thêm ${added} ca đã nhập chưa có trong kế hoạch` : `Đã dựng lưới ${next.length} ca theo lịch đã nhập`}${duplicates > 0 ? ` (bỏ ${duplicates} ca trùng hệt giờ)` : ""}${skippedPast > 0 ? ` (không thêm ca ngày đã qua — kế hoạch đã chốt không nhận)` : ""}. ` +
        (fileTarget > 0
          ? `Target lấy từ ca đã nhập: tổng ${fmtVndShort(totalsOf(result).target)}${locked && added > 0 ? " (ca thêm mới nhận target = dự báo của ca)" : ""}${noTarget > 0 ? `, ${noTarget} ca chưa có target` : ""}. `
          : targetTotal > 0
            ? `Đã chia ${fmtVndShort(targetTotal)} xuống ca. `
            : `Chưa có target — nhập ${platformText("Target GMV", platform)} tháng rồi bấm Chia lại target. `) +
        "Kiểm tra rồi bấm Chốt: ca đã nhập được GẮN vào kế hoạch, không mở ca chờ đăng ký."
    );
  };
  // Chia target tổng xuống ca theo DỰ BÁO từng ca (cùng công thức engine gợi ý); brand chưa có lịch
  // sử thì chia theo giờ.
  const allocate = () => {
    const total = Math.max(targetTotal, sumGroupTargets(settings.groupTargets));
    if (total <= 0) {
      setMsg(`Nhập ${platformText("Target GMV", platform)} tháng ở Tham số lập kế hoạch trước.`);
      return;
    }
    if (drafts.length === 0) {
      setMsg("Lưới đang trống — vẽ ca hoặc bấm Gợi ý phân bổ trước.");
      return;
    }
    const weights = forecastsFor(drafts);
    const byForecast = weights.some((w) => w > 0);
    const grouped = sumGroupTargets(settings.groupTargets) > 0;
    setDrafts(allocateDraftTargets(drafts, total, allocationWeights(drafts, weights), weights, groupSpec()));
    setDirty(true);
    setMsg(
      (grouped ? "Đã chia theo target từng nhóm ngày bạn nhập (nhóm trống chia phần còn lại). " : "") +
      (allocator
        ? `Đã chia ${fmtVndShort(total)} theo giờ × loại ngày${allocator.glm?.useBand ? " × khung giờ" : ""}${allocator.glm?.useCampPos ? " × vị trí ngày trong đợt Mid-Month/Pay Day" : ""} (lịch sử các tháng trước; ${allocator.glm && allocator.old ? `trộn ${Math.round(allocator.share * 100)}% cách học hệ số + ${Math.round((1 - allocator.share) * 100)}% cách đơn giản` : allocator.glm ? "cách học hệ số" : "cách đơn giản — chưa đủ lịch sử để học hệ số"}).`
        : byForecast
          ? `Đã chia ${fmtVndShort(total)} theo dự báo từng ca (${history.sessions} ca lịch sử).`
          : `Brand chưa có lịch sử đối soát — đã chia ${fmtVndShort(total)} đều theo giờ.`)
    );
  };
  // Đổ gợi ý vào lưới. Ngày camp có thể nhiều ca hơn trần ops đặt (engine nới theo giờ/ngày lịch sử) —
  // nâng trần kế hoạch theo, không thì validateDrafts chặn lưu chính cái gợi ý vừa áp.
  const applySuggestion = (base: PlanDraftSlot[], result: SuggestResult) => {
    const next = draftsFromSuggestion(base, result.slots);
    const perDay = new Map<string, number>();
    for (const d of next) perDay.set(d.date, (perDay.get(d.date) ?? 0) + 1);
    const maxDay = Math.max(0, ...perDay.values());
    if (maxDay > settings.maxSlotsPerDay) setSettings((st) => ({ ...st, maxSlotsPerDay: maxDay }));
    // Bộ xếp lịch chọn GIỜ; dự báo + target từng ca tính lại bằng engine v3 để mọi con số trên lưới đi từ một mô hình.
    setDrafts(withForecast(next));
    setDirty(true);
  };
  // Bộ xếp lịch (suggestMonthPlan) dừng khi DỰ BÁO CỦA NÓ chạm target. Dự báo đó khác v3 ⇒ quy target về thang của bộ xếp lịch bằng
  // tỷ lệ hai dự báo trên cùng lưới, để lịch xếp ra có dự báo v3 ≈ target.
  const schedulerTarget = (target: number, sample: { date: string; startTime: string; endTime: string }[]) => {
    if (!forecaster || sample.length === 0) return target;
    const mine = sumOf(forecastsFor(sample));
    const theirs = sumOf(estimateSlots(engineHistory, sample, estimateCtx));
    return mine > 0 && theirs > 0 ? target * (theirs / mine) : target;
  };
  // Dự báo cả lưới (P50 + dải ~80% + khả năng đạt target) — cùng phân phối với Dashboard. MỌI số dự báo của màn (ô Dự báo lưới,
  // Nhận target, cảnh báo thiếu target) đi qua con số này. 15/11: bỏ Kịch bản brand (hệ số % CEO nhập tay) — target thật từ brand
  // thay chỗ dự báo, nên dự báo chỉ còn một nguồn là engine v3.
  const gridOutlook = useMemo(
    () => (forecaster && liveDrafts.length > 0 ? planOutlook(forecaster, liveDrafts, (d) => resolveCampBucketType(d, platform, campRanges), targetTotal) : null),
    [forecaster, liveDrafts, campRanges, targetTotal, platform]
  );
  // Lưu ý chỉ nói về CÁCH TÍNH dự báo (không phải việc phải làm) — nằm trong ngăn "Dự báo của lịch" (15/11).
  const forecastNotes: React.ReactNode[] = [];
  if (gridOutlook && gridOutlook.excessHours > 0.05)
    forecastNotes.push(
      <p key="excess" className="text-amber-300">
        {fmtH(gridOutlook.excessHours)}h ở những ngày nhiều giờ hơn mức thông thường — dự báo chỉ tính {Math.round(engineParams.fcOutOfRangeFactor * 100)}% {platformText("GMV/giờ", platform)} cho phần giờ đó
        <InfoDot label="Mức thông thường là gì">Vượt phân vị 90 số giờ/ngày của chính kênh này trong lịch sử.</InfoDot>
      </p>
    );
  if (forecaster?.mostlyManual) forecastNotes.push(<p key="manual" className="text-amber-300">Lịch sử kênh chủ yếu là số nhập tay nên dự báo có độ tin cậy thấp — tải lên file đối soát.</p>);
  const baseConstraints = useMemo(() => ({
    month,
    today,
    params: engineParams,
    committedHours: planHours,
    targetGmv: targetTotal,
    camp: campRanges,
    liveWindowStart: settings.liveWindowStart,
    liveWindowEnd: settings.liveWindowEnd,
    defaultSlotHours: settings.defaultSlotHours,
    maxSlotsPerDay: settings.maxSlotsPerDay,
    blackoutDates: settings.blackoutDates,
    fixedSlots: drafts.map((d) => ({ date: d.date, startTime: d.startTime, endTime: d.endTime })),
    events,
    schemes: brandSchemes,
    calibration: calibration?.blockFactors
  }), [month, today, engineParams, planHours, targetTotal, campRanges, settings, drafts, events, brandSchemes, calibration]);
  // Lưới nháp vs target: dự báo cả lưới hụt quá ngưỡng → cảnh báo kèm phương án bù giờ (engine chạy
  // chế độ target với lưới hiện tại là ca cố định → phần xếp thêm chính là ca cần bù). Chỉ ở nháp.
  const targetGap = useMemo(() => {
    // engineHistory, KHÔNG phải history: cold start có mượn hình dạng thì vẫn dự báo được, nên vẫn
    // phải cảnh báo hụt target. Bỏ sót chỗ này khi vá Đ12 (2026-09-24), `exhaustive-deps` bắt được.
    if (locked || targetTotal <= 0 || drafts.length === 0 || (!forecaster && engineHistory.brandGmvPerHour <= 0)) return null;
    const forecast = gridOutlook ? gridOutlook.p50 : sumOf(estimateSlots(engineHistory, drafts, estimateCtx));
    const gap = targetTotal - forecast;
    const pct = gap / targetTotal;
    if (pct <= engineParams.targetGapWarnPct || engineHistory.brandGmvPerHour <= 0) return { forecast, gap, pct, fill: null as SuggestResult | null, extraHours: 0, extraSlots: [] as SuggestResult["slots"] };
    const fill = suggestMonthPlan(engineHistory, { ...baseConstraints, targetGmv: schedulerTarget(targetTotal, drafts), mode: "target", strategy });
    const fixed = new Set(drafts.map((d) => `${d.date}|${d.startTime}|${d.endTime}`));
    const extraSlots = fill.slots.filter((sl) => !fixed.has(`${sl.date}|${sl.startTime}|${sl.endTime}`));
    const extraHours = extraSlots.reduce((a, sl) => a + sl.hours, 0);
    return { forecast, gap, pct, fill: fill.hoursToHitTarget !== null && extraSlots.length > 0 ? fill : null, extraHours, extraSlots };
  }, [locked, targetTotal, drafts, engineHistory, estimateCtx, engineParams.targetGapWarnPct, baseConstraints, strategy, gridOutlook, forecaster]); // eslint-disable-line react-hooks/exhaustive-deps
  // Giai đoạn B — engine gợi ý: ca đang có trong lưới được giữ làm ca cố định, engine xếp thêm cho đủ
  // giờ cam kết và chia target theo dự báo từng ca.
  const suggest = (mode: "hours" | "target" = "hours") => {
    if (mode === "hours" && planHours <= 0) {
      setMsg(`Nhập giờ cam kết tháng này (ô bên phải — mặc định lấy từ hợp đồng ở CRM) để engine biết phải xếp bao nhiêu giờ — hoặc nhập ${platformText("Target GMV", platform)} rồi bấm Xếp theo target.`);
      return;
    }
    if (mode === "target" && targetTotal <= 0) {
      setMsg(`Nhập ${platformText("Target GMV", platform)} tháng ở Tham số lập kế hoạch trước.`);
      return;
    }
    // Target quy về thang dự báo của bộ xếp lịch (lưới đang có làm mẫu; lưới trống thì chạy thử một lượt) — cả hai chế độ, để "cần ~Xh"
    // của bộ xếp lịch nói cùng một target với ô dự báo chính.
    const pilot = drafts.length === 0 && targetTotal > 0 ? suggestMonthPlan(engineHistory, { ...baseConstraints, mode, strategy }).slots : drafts;
    const base = { ...baseConstraints, mode, targetGmv: targetTotal > 0 ? schedulerTarget(targetTotal, pilot) : 0 };
    // MỘT con số (06/11): mọi số tiền của gợi ý đi qua engine v3 — backtest 14 tháng-kênh T8–T10 lúc lập: tổng tháng v3 28,4% vs bộ xếp
    // lịch 27,3% (v3 đúng hơn 8/14), theo ca v3 29,1% vs 30,6%, và chỉ v3 có dải + xác suất. Bộ xếp lịch chỉ còn chọn GIỜ; đường cong
    // biên của nó nhân cùng tỷ lệ v3/xếp-lịch của lưới kết quả; câu target của nó thay bằng câu tính trên số v3.
    const v3 = (r: SuggestResult): SuggestResult => {
      if (!forecaster || r.slots.length === 0) return r;
      const fc = sumOf(forecastsFor(r.slots));
      const k = r.forecastGmv > 0 ? fc / r.forecastGmv : 1;
      const gap = targetTotal - fc;
      const notes = r.notes.filter((n) => !/^(Dự báo thiếu|Dự báo vượt target|Xếp theo target:)/.test(n));
      if (targetTotal > 0)
        notes.push(
          gap > 0
            ? `Dự báo ${fmtVndShort(fc)} thiếu ${fmtVndShort(gap)} so với target ${fmtVndShort(targetTotal)}${r.hoursToHitTarget !== null ? ` — cần ~${Math.ceil(r.hoursToHitTarget)}h theo cùng cách xếp.` : " — xếp thêm trong khung giờ / số ca mỗi ngày hiện có cũng không đạt."}`
            : `Dự báo ${fmtVndShort(fc)} đạt target ${fmtVndShort(targetTotal)} (dư ${fmtVndShort(-gap)}).`
        );
      return { ...r, forecastGmv: fc, targetGapGmv: gap, marginal: r.marginal.map((p) => ({ hours: p.hours, gmv: p.gmv * k })), notes };
    };
    // Chạy cả 3 phương án để so sánh; áp phương án đang chọn vào lưới.
    const all: Record<SuggestStrategy, SuggestResult> = {
      max: v3(suggestMonthPlan(engineHistory, { ...base, strategy: "max" })),
      balanced: v3(suggestMonthPlan(engineHistory, { ...base, strategy: "balanced" })),
      lean: v3(suggestMonthPlan(engineHistory, { ...base, strategy: "lean" }))
    };
    setCompare(all);
    const result = all[strategy];
    setSuggestion({ history: engineHistory, result });
    if (result.slots.length === 0) {
      setMsg(result.notes[0] ?? "Không có gợi ý.");
      return;
    }
    applySuggestion(drafts, result);
    setMsg(`${mode === "target" ? "Xếp theo target" : "Gợi ý"} ${result.slots.length} ca · ${fmtH(result.totalHours)}h · dự báo ${fmtVndShort(result.forecastGmv)}${targetTotal > 0 ? ` / target ${fmtVndShort(targetTotal)}` : ""}${drafts.length > 0 ? ` (giữ ${drafts.length} ca đang có)` : ""}.`);
  };

  // ---- Chia lại THEO LỊCH HIỆN CÓ (0164) -----------------------------------------------------------------------------------
  // Một bước: gom MỌI ca đang có trên lịch của kênh × tháng (ca đã trong kế hoạch + ca OP thêm ngoài kế hoạch, kể cả ngày đã qua),
  // bỏ ca đã huỷ, chia target tháng mới xuống các ca còn chạy bằng đúng bộ chia của lưới nháp (allocationWeights + groupSpec), rồi ghi
  // một transaction qua RPC rebase_month_plan (chỉ ceo/admin, có nhật ký): đổi target ca có sẵn, đưa ca OP thêm vào kế hoạch, ca huỷ về 0.
  // Xem trước tính phía client, chưa ghi gì. Chỉ ca ĐÃ LƯU của kế hoạch được tính — sửa chưa lưu trên lưới không ảnh hưởng.
  const curKey = `${brandId}|${month}|${platform}`;
  const retargetOpen = locked && retargetKey === curKey;
  const rebaseSet = useMemo(
    () => (retargetOpen ? collectRebase({ planDrafts: drafts, sessions, shiftSlots, brandId, platform, month, today }) : null),
    [retargetOpen, drafts, sessions, shiftSlots, brandId, platform, month, today]
  );
  const openRetarget = (total?: number) => {
    setRetargetKey(curKey);
    setRetargetTotal(String(Math.round(total ?? totals.target)));
    setRetargetGroups({});
    setRetargetNote("");
    setRetargetPreview(null);
    setRetargetHistory([]);
    setExtraOff(new Set());
    const dl = new Date(Date.now() + 48 * 3600 * 1000);
    setExtraDeadline(`${dl.getFullYear()}-${String(dl.getMonth() + 1).padStart(2, "0")}-${String(dl.getDate()).padStart(2, "0")}T${String(dl.getHours()).padStart(2, "0")}:00`);
    if (plan) fetchRetargetHistory(plan.id, today).then(setRetargetHistory).catch(() => setRetargetHistory([]));
  };
  // ---- Nhận target brand (06/11, user chốt): so target với DỰ BÁO của lịch đã chốt → 3 mức (lib/scheduling/targetIntake.ts) ----
  const intake = useMemo(() => {
    if (!retargetOpen || !rebaseSet) return null;
    const total = Math.max(Number(retargetTotal) || 0, sumGroupTargets(retargetGroups));
    const act = activeDrafts(rebaseSet);
    if (total <= 0 || act.length === 0) return null;
    const bucket = (d: string) => resolveCampBucketType(d, platform, campRanges);
    const outlook = forecaster ? planOutlook(forecaster, act, bucket, total) : null;
    const forecast = outlook ? outlook.p50 : sumOf(estimateSlots(engineHistory, act, estimateCtx));
    const hours = act.reduce((a, d) => a + slotHours(d), 0);
    const r = targetIntake(total, forecast, hours);
    let extras: SuggestResult["slots"] = [];
    if (r.tier === "add" && engineHistory.brandGmvPerHour > 0) {
      // Bộ xếp lịch chạy chế độ target với lịch đã chốt là ca cố định ⇒ phần xếp thêm là ứng viên; xếp theo dự báo GMV/giờ giảm dần.
      const fixed = act.map((d) => ({ date: d.date, startTime: d.startTime, endTime: d.endTime }));
      const fill = suggestMonthPlan(engineHistory, { ...baseConstraints, fixedSlots: fixed, targetGmv: schedulerTarget(total, act), mode: "target", strategy });
      const seen = new Set(fixed.map((f) => `${f.date}|${f.startTime}|${f.endTime}`));
      const cands = fill.slots.filter((sl) => !seen.has(`${sl.date}|${sl.startTime}|${sl.endTime}`));
      const fc = forecastsFor(cands);
      const ranked = cands.map((c, i) => ({ ...c, expectedGmv: fc[i] ?? c.expectedGmv })).sort((a, b) => b.expectedGmv / Math.max(0.5, b.hours) - a.expectedGmv / Math.max(0.5, a.hours));
      extras = pickExtraSlots(ranked, r.hoursNeeded, r.hoursCap, today).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    }
    return { ...r, total, forecast, hours, slots: act.length, outlook, extras };
  }, [retargetOpen, rebaseSet, retargetTotal, retargetGroups, campRanges, forecaster, engineHistory, estimateCtx, baseConstraints, strategy, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const extraKey = (sl: { date: string; startTime: string; endTime: string }) => `${sl.date}|${sl.startTime}|${sl.endTime}`;
  const pickedExtras = intake ? intake.extras.filter((sl) => !extraOff.has(extraKey(sl))) : [];
  const openExtras = async () => {
    if (!plan || pickedExtras.length === 0) return;
    const dl = extraDeadline ? new Date(extraDeadline) : null;
    if (!dl || Number.isNaN(dl.getTime()) || dl <= new Date()) {
      setMsg("Hạn đăng ký ca bổ sung phải ở tương lai.");
      return;
    }
    const h = pickedExtras.reduce((a, x) => a + x.hours, 0);
    if (!(await confirm(
      `Mở ${pickedExtras.length} ca bổ sung (${fmtH(h)}h) cho ${brandLabel(brand?.name)} tháng ${fmtMonth(month)}?\n\n` +
        "• Tính giờ và chia target như ca kế hoạch.\n" +
        `• Talent đăng ký tới ${String(dl.getHours()).padStart(2, "0")}:${String(dl.getMinutes()).padStart(2, "0")} ${dl.getDate()}/${dl.getMonth() + 1}; người từng live kênh này 90 ngày qua nhận một tin.\n` +
        ""
    ))) return;
    setExtraBusy(true);
    try {
      const r = await openExtraPlanSlots(plan.id, pickedExtras.map((x) => ({ date: x.date, startTime: x.startTime, endTime: x.endTime, expectedGmv: x.expectedGmv })), dl.toISOString());
      await onPlanLocked();
      const fresh = await fetchMonthPlan(brandId, month, platform);
      if (fresh) {
        setPlan(fresh.plan);
        setDrafts(draftsFromSaved(fresh.slots));
        setDirty(false);
      }
      setLockedSlotsTick((t) => t + 1);
      setRetargetPreview(null);
      setMsg(`Đã mở ${r.opened} ca bổ sung chờ đăng ký${r.skipped ? ` (bỏ ${r.skipped} ca trùng giờ/ngày đã qua)` : ""}, báo ${r.notified} host/trợ.`);
    } catch (e) {
      setMsg(`Không mở được ca bổ sung: ${errorMessage(e)}`);
    } finally {
      setExtraBusy(false);
    }
  };
  const previewRetarget = () => {
    const total = Math.max(Number(retargetTotal) || 0, sumGroupTargets(retargetGroups));
    if (total <= 0) {
      setMsg(`Nhập ${platformText("Target GMV", platform)} tháng mới (lớn hơn 0) để xem trước.`);
      return;
    }
    if (!rebaseSet) return;
    const act = activeDrafts(rebaseSet);
    if (act.length === 0) {
      setMsg("Lịch không còn ca nào để chia target.");
      return;
    }
    const w = forecastsFor(act);
    const afterActive = allocateDraftTargets(act, total, allocationWeights(act, w, campRanges), w, groupSpec(retargetGroups, campRanges));
    const after = mergeAllocated(rebaseSet, afterActive);
    setRetargetPreview({ set: rebaseSet, after, plan: buildRebase(rebaseSet, after, today), basis: allocator ? "v2" : "engine" });
  };
  const applyRetarget = async () => {
    if (!plan || !retargetPreview) return;
    const pv = retargetPreview.plan;
    if (pv.items.length === 0) {
      setMsg("Kết quả chia trùng target hiện tại và không có ca nào cần thêm — không có gì để ghi.");
      return;
    }
    if (!(await confirm(
      `Chia lại target ${brandLabel(brand?.name)} tháng ${fmtMonth(month)} theo lịch hiện có: ${pv.activeSlots} ca còn hiệu lực, tổng ${fmtVndShort(pv.oldTotal)} → ${fmtVndShort(pv.newTotal)}.\n\n` +
        `• ${pv.changed} ca trong kế hoạch đổi target (${pv.pastChanged} ca ĐÃ QUA)\n` +
        `• ${pv.added} ca trên lịch chưa có trong kế hoạch được THÊM vào kế hoạch (${pv.addedPast} ca đã qua)\n` +
        `• ${pv.zeroed} ca huỷ / không có ca thật về target 0\n\n` +
        "Ghi ngay: run-rate và Dashboard đổi theo, giờ ca giữ nguyên." +
        (dirty ? "\n\nSửa chưa lưu trên lưới sẽ bị bỏ." : "")
    ))) return;
    // Ghi kèm bộ tham số engine lúc chia để so các vòng thử với nhau (AI Training Center → nhóm Target).
    const ep = engineParams;
    const grp = GROUP_BUCKETS.filter((b) => (retargetGroups[b] ?? 0) > 0).map((b) => `${b}=${retargetGroups[b]}`).join(",");
    const note = [retargetNote.trim(), `${retargetPreview.basis === "v2" ? "v2" : "engine"} share=${ep.allocEnsembleShare} ridge=${ep.allocRidge} minM=${ep.allocMinMonths} band=${ep.allocUseBand ? 1 : 0} pos=${ep.allocUseCampPos ? 1 : 0}`, grp ? `nhóm ${grp}` : ""].filter(Boolean).join(" | ");
    setRetargetBusy(true);
    try {
      const r = await rebaseMonthPlan(plan.id, pv.items, note);
      await onPlanLocked();
      const fresh = await fetchMonthPlan(brandId, month, platform);
      if (fresh) {
        setPlan(fresh.plan);
        setDrafts(draftsFromSaved(fresh.slots));
        setDirty(false);
      }
      setLockedSlotsTick((t) => t + 1);
      setRetargetPreview(null);
      fetchRetargetHistory(plan.id, today).then(setRetargetHistory).catch(() => undefined);
      setMsg(`Đã chia lại target: ${r.changed} ca đổi (${r.past_changed} ca đã qua), thêm ${r.added} ca từ lịch, ${r.zeroed} ca huỷ về 0; tổng ${fmtVndShort(r.old_total)} → ${fmtVndShort(r.new_total)}. Đã ghi nhật ký.`);
    } catch (e) {
      setMsg(`Không chia lại được: ${errorMessage(e)}`);
    } finally {
      setRetargetBusy(false);
    }
  };

  const clearAll = async () => {
    if (!(await confirm("Xoá toàn bộ ca trong lưới nháp?", { danger: true }))) return;
    setDrafts([]);
    setDirty(true);
  };

  // Audit 2026-09-28 mục 2: kế hoạch ĐÃ CHỐT (hoặc đang chốt) thì "Target GMV tháng" = Σ target các ca. Ô này là
  // cái Toàn Cảnh Brand, Kế Hoạch Tháng Sau (brand) và Report Tháng phần 7 đọc; Dashboard/run-rate/Bản Tin CEO
  // cộng target từng ca. Sửa tay target một ca hay thêm ca sau chốt mà không đồng bộ ô này ⇒ hai số cho một tháng.
  // Giai đoạn nháp giữ nguyên: ô tháng là con số ops nhập để chia xuống lưới.
  const save = async (opts?: { committing?: boolean }): Promise<BrandMonthPlan | null> => {
    if (errors.length > 0) {
      setMsg(`Sửa lỗi trước khi lưu: ${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1})` : ""}`);
      return null;
    }
    if (!(await saveCommitment())) return null;
    setSaving(true);
    try {
      const toSave = locked || opts?.committing ? { ...settings, targetGmv: Math.round(totals.target) } : settings;
      if (toSave !== settings) setSettings(toSave);
      const p = await upsertMonthPlan(brandId, month, toSave, platform);
      const saved = await replacePlanSlots(p.id, drafts.map((d) => ({ id: d.id, date: d.date, startTime: d.startTime, endTime: d.endTime, targetGmv: d.targetGmv, expectedGmv: d.expectedGmv, note: d.note })));
      setPlan(p);
      setDrafts(draftsFromSaved(saved));
      setDirty(false);
      setMsg(`Đã lưu nháp: ${saved.length} ca.`);
      return p;
    } catch (e) {
      setMsg(`Không lưu được: ${errorMessage(e)}`);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const lock = async () => {
    if (drafts.length === 0 && !locked) {
      setMsg("Lưới trống — chưa có gì để chốt.");
      return;
    }
    if (drafts.length === 0 && locked && !(await confirm(`Lưới trống — chốt lại sẽ HUỶ toàn bộ ca đang mở của kế hoạch ${brandLabel(brand?.name)} tháng ${fmtMonth(month)}. Ca đã có người đăng ký cũng huỷ. Tiếp tục?`, { danger: true }))) return;
    const gap = planHours - totals.hours;
    const warn = planHours > 0 && Math.abs(gap) > 0.01 ? `\n\nGiờ kế hoạch ${fmtH(totals.hours)}h ${gap > 0 ? "THIẾU" : "VƯỢT"} ${fmtH(Math.abs(gap))}h so với ${fmtH(planHours)}h cam kết tháng này.` : "";
    const relockNote = locked ? "\n\nChốt lại sẽ mở thêm ca mới và HUỶ ca đang mở đã bị bỏ khỏi kế hoạch. Ca đã có người đăng ký cũng huỷ." : "";
    const targetWarn = targetGap && targetGap.pct > engineParams.targetGapWarnPct ? `\n\nDự báo lưới ${fmtVndShort(targetGap.forecast)} THIẾU ${fmtVndShort(targetGap.gap)} (${Math.round(targetGap.pct * 100)}%) so với target ${fmtVndShort(targetTotal)}${targetGap.fill ? ` — cần bù ~${fmtH(targetGap.extraHours)}h.` : "."} Chốt xong target/ca không chia lại.` : "";
    const sumDelta = Math.round(totals.target) - targetTotal;
    const sumNote = Math.abs(sumDelta) >= 1
      ? `\n\nTarget các ca cộng lại ${fmtVndShort(totals.target)}, ${sumDelta > 0 ? "VƯỢT" : "THIẾU"} ${fmtVndShort(Math.abs(sumDelta))} so với ô Target tháng. Chốt xong lấy tổng các ca.`
      : "";
    // 0151: ca kế hoạch trùng giờ với ca đã nhập thì được GẮN vào ca đó (không mở ca chờ đăng ký), kể cả ngày đã qua.
    const enteredKeys = new Set(monthSessions.map(draftKeyOf));
    const matchedCount = drafts.filter((d) => !d.slotId && enteredKeys.has(draftKeyOf(d))).length;
    // Ca đã gắn ca thật (kể cả ca đã huỷ — 0185 giữ huỷ, không mở lại) không thuộc nhóm "ngày đã qua chưa có ca".
    const pastCount = drafts.filter((d) => !d.slotId && d.date < today && !enteredKeys.has(draftKeyOf(d))).length;
    const matchedNote = matchedCount > 0 ? `\n\n${matchedCount} ca trùng giờ với ca đã nhập sẽ được GẮN vào ca đó (nhận target, không mở đăng ký).` : "";
    const pastNote =
      pastCount > 0
        ? `\n\n${pastCount} ca ở ngày đã qua không mở chờ đăng ký, chỉ giữ target.`
        : "";
    const studioNote = brandStudio ? `\n\nCa sinh ra gắn phòng ${brandStudio.name} (${brandStudio.roomNumber}).` : "\n\nBrand chưa có phòng live mặc định — ca sinh ra sẽ không có phòng.";
    const clashNote = crossBrand.clashes.length > 0
      ? `\n\n⚠ ${crossBrand.clashes.length} ca TRÙNG PHÒNG với brand khác (vd ${crossBrand.clashes[0].date.slice(8)}/${crossBrand.clashes[0].date.slice(5, 7)} ${crossBrand.clashes[0].startTime}: ${crossBrand.clashes[0].roomTakenBy}). Chốt vẫn gắn phòng này.`
      : "";
    const capNote = overCapacity ? `\n\n⚠ Ngày ${overCapacity.date.slice(8)}/${overCapacity.date.slice(5, 7)} ${overCapacity.startTime} có ${overCapacity.concurrent} ca live cùng lúc toàn agency — có ${studios.length} phòng, ${hostCapacity} người host.` : "";
    // 09/11 (audit mở lịch): chốt kế hoạch THÁNG SAU lần đầu ⇒ mỗi talent nhận một tin "đã mở đăng ký" cho TỪNG kênh chốt lẻ. Mở nhiều kênh
    // cùng lúc nên dùng "Mở lịch tháng sau" (Điều Phối Lịch Live): chốt một giao dịch, một tin. Hạn đăng ký không bắt buộc — chỉ nhắc, không chặn.
    const signupNote = !locked && month > today.slice(0, 7) ? "\n\nTalent nhận tin đã mở đăng ký cho kênh này." : "";
    // 0220: ca MỞ bị bỏ khỏi lưới mà đã có người báo rảnh — trước đây bị giữ lại, không có nút bỏ. Nay nói rõ rồi huỷ + báo từng người.
    let dropRegistered = false;
    let regNote = "";
    if (locked && plan) {
      const keep = new Set(drafts.map((d) => d.slotId).filter(Boolean) as string[]);
      const orphanIds = shiftSlots.filter((sl) => sl.planId === plan.id && sl.status === "open" && !keep.has(sl.id)).map((sl) => sl.id);
      if (orphanIds.length > 0) {
        try {
          const regs = await countRegistrationsBySlot(orphanIds);
          const slotsWithRegs = [...regs.keys()].length;
          const totalRegs = [...regs.values()].reduce((a, b) => a + b, 0);
          if (slotsWithRegs > 0) {
            dropRegistered = true;
            regNote = `\n\n⚠ ${slotsWithRegs} ca bị bỏ đã có ${totalRegs} lượt đăng ký. Chốt lại sẽ HUỶ các ca này, gỡ lượt đăng ký và báo từng người liên quan. Ca đã chốt người giữ nguyên.`;
          }
        } catch (e) {
          setMsg(`Không kiểm tra được lượt đăng ký của ca bị bỏ: ${errorMessage(e)}`);
          return;
        }
      }
    }
    if (!(await confirm(`${locked ? "Chốt lại" : "Chốt"} kế hoạch ${brandLabel(brand?.name)} tháng ${fmtMonth(month)}: ${drafts.length} ca${matchedCount > 0 ? ` (${matchedCount} gắn ca đã nhập, ${drafts.length - matchedCount} chờ đăng ký)` : " chờ đăng ký"}?${warn}${targetWarn}${sumNote}${relockNote}${regNote}${studioNote}${clashNote}${capNote}${matchedNote}${pastNote}${signupNote}`))) return;
    const p = await save({ committing: true });
    if (!p) return;
    setSaving(true);
    try {
      const r = await lockMonthPlan(p.id, dropRegistered);
      // Sổ độ chính xác (0163): dự báo LÚC CHỐT của lưới vừa chốt — để cuối tháng so với GMV thật. Lỗi ghi không chặn việc chốt.
      if (gridOutlook) {
        // 0201 (07/11): ghi cả engine v3 và bộ xếp ca — cuối tháng chấm mô hình nào đúng hơn. Dòng 'v3_kb' (v3 × Kịch bản brand) bỏ
        // 15/11 cùng khối Kịch bản brand; các dòng v3_kb đã ghi trước đó vẫn nằm trong sổ nhưng không ai đọc nữa.
        const tgt = Math.round(totals.target);
        const rows: ForecastSnapshotInput[] = [{ brandId, platform, month, asOf: today, kind: "plan", model: "v3", p50: gridOutlook.p50, lo: gridOutlook.lo, hi: gridOutlook.hi, target: tgt }];
        const sched = sumOf(estimateSlots(engineHistory, drafts, estimateCtx));
        if (sched > 0) rows.push({ brandId, platform, month, asOf: today, kind: "plan", model: "sched", p50: sched, target: tgt });
        recordForecastSnapshots(rows).catch((e) => console.warn("Ghi sổ dự báo lúc chốt không được:", e));
      }
      await onPlanLocked();
      const fresh = await fetchMonthPlan(brandId, month, platform);
      if (fresh) {
        setPlan(fresh.plan);
        setDrafts(draftsFromSaved(fresh.slots));
      }
      refreshMissing();
      setLockedSlotsTick((t) => t + 1);
      setMsg(
        `Đã chốt: mở ${r.created} ca mới${(r.linked_sessions ?? 0) > 0 ? `, gắn ${r.linked_sessions} ca đã nhập` : ""}${r.linked > 0 ? `, gắn ${r.linked} ca đã có sẵn` : ""}${r.cancelled > 0 ? `, huỷ ${r.cancelled} ca bị bỏ` : ""}${(r.dropped_registrations ?? 0) > 0 ? ` (${r.dropped_registered_slots} ca đã có ${r.dropped_registrations} lượt đăng ký, đã gỡ và báo người liên quan)` : ""}` +
          `${r.kept_registered > 0 ? `, GIỮ ${r.kept_registered} ca bị bỏ nhưng đã có người đăng ký (không xử lý được tự động)` : ""}${(r.kept_cancelled ?? 0) > 0 ? `, giữ huỷ ${r.kept_cancelled} ca đã huỷ (không mở lại)` : ""}${(r.skipped_past ?? 0) > 0 ? `, bỏ qua ${r.skipped_past} ca ngày đã qua (ca nào đã live: mở ca đúng giờ ở Lịch & Studio rồi bấm Chốt lại để gắn target)` : ""} — ${r.total_slots} ca kế hoạch đã có ca thật/ca chờ${r.created > 0 ? ` (${r.created} ca đang chờ đăng ký)` : ""}.`
      );
    } catch (e) {
      setMsg(`Không chốt được: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  // Xoá cả dòng kế hoạch (0115). Khác hẳn "Xoá hết" bên trên — cái đó chỉ dọn lưới nháp trong
  // state, dòng `brand_month_plans` vẫn còn và Toàn Cảnh Brand vẫn đọc nó là "đã lập". Trước 0115
  // không có đường nào xoá dòng đó, kể cả khi lập nhầm brand/nhầm tháng.
  const removePlan = async () => {
    if (!plan) return;
    const openFromPlan = shiftSlots.filter((sl) => sl.status === "open" && sl.brandId === brandId && platformOf(sl) === platform && sl.date.slice(0, 7) === month).length;
    if (
      !(await confirm(
        `XOÁ HẲN kế hoạch ${brandLabel(brand?.name)} tháng ${fmtMonth(month)}?

` +
          `• ${drafts.length} ca trong lưới kế hoạch bị xoá theo.
` +
          `• Ca chờ đăng ký đã sinh ra từ kế hoạch này (khoảng ${openFromPlan} ca đang mở) sẽ bị HUỶ.
` +
          `• Ca đã chốt người thì KHÔNG xoá được — xử lý từng ca ở Bảng Vận Hành trước.

` +
          `Không hoàn tác được.`,
        { danger: true }
      ))
    )
      return;
    setSaving(true);
    try {
      const r = await deleteMonthPlan(plan.id);
      setPlan(null);
      setDrafts([]);
      setDirty(false);
      await onPlanLocked(); // nạp lại target/ca đã chốt ở App — kế hoạch vừa mất thì target phải mất theo
      refreshMissing();
      setLockedSlotsTick((t) => t + 1);
      setMsg(
        `Đã xoá kế hoạch: ${r.plan_slots_deleted} ca kế hoạch, huỷ ${r.slots_cancelled} ca chờ đăng ký` +
          `${r.slots_had_registrations > 0 ? ` (trong đó ${r.slots_had_registrations} ca đã có người đăng ký — cần báo lại)` : ""}.`
      );
    } catch (e: unknown) {
      setMsg(`Không xoá được kế hoạch: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  // Ca đã live NGOÀI kế hoạch đã chốt (target 0) — GMV vẫn cộng vào thực đạt nên % cao hơn thực. Đo 28/10: CROCS T10 1 ca (24/10, ca tăng
  // cường, 37,6M); VERA TikTok 15 ca ngoài kế hoạch nhưng 14 đã loại. Đưa vào kế hoạch là việc của "Chia lại theo lịch hiện có" (ceo/admin).
  // Từ 27/10 hiện thành dòng viền đứt trong ô ngày cùng ca tăng cường, thay cảnh báo + khối riêng trên lưới.
  const offPlan = useMemo(() => {
    const xs = monthRR?.offPlan.map((x) => x.session) ?? [];
    if (xs.length === 0) return null;
    const boostIds = new Set(boostSlots.map((b) => b.shiftSlotId));
    const boost = xs.filter((s) => shiftSlots.some((sl) => sl.sessionId === s.id && boostIds.has(sl.id))).length;
    return { count: xs.length, boost, gmv: monthRR!.offPlanActual, first: xs.map((s) => s.date).sort()[0], sessions: xs };
  }, [monthRR, shiftSlots, boostSlots]);
  const extrasByDay = useMemo(() => {
    const m = new Map<string, GridExtra[]>();
    const push = (x: GridExtra) => { const l = m.get(x.date) ?? []; l.push(x); m.set(x.date, l); };
    const liveBySlot = new Map<string, LiveSession>();
    for (const s of offPlan?.sessions ?? []) {
      const sl = shiftSlots.find((x) => x.sessionId === s.id);
      if (sl) liveBySlot.set(sl.id, s);
    }
    const used = new Set<string>();
    if (locked && boostSlots.length > 0 && boostSlots[0].planId === plan?.id) {
      for (const b of boostSlots) {
        const s = b.shiftSlotId ? liveBySlot.get(b.shiftSlotId) : undefined;
        if (s) used.add(s.id);
        push({ key: `b-${b.id}`, date: b.date, startTime: b.startTime, endTime: b.endTime, kind: "boost", target: boostLacksTarget(b) ? null : b.targetGmv, actual: s ? s.actualGmv ?? 0 : null, pending: boostLacksTarget(b), provisional: b.targetPending && b.targetGmv > 0 });
      }
    }
    for (const s of offPlan?.sessions ?? []) {
      if (used.has(s.id)) continue;
      push({ key: `o-${s.id}`, date: s.date, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5), kind: "offplan", target: null, actual: s.actualGmv ?? 0 });
    }
    for (const l of m.values()) l.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return m;
  }, [offPlan, boostSlots, shiftSlots, locked, plan?.id]);

  const hoursDelta = planHours > 0 ? totals.hours - planHours : null;
  const targetDelta = targetTotal > 0 ? totals.target - targetTotal : null;

  const groupRows = groupBreakdown(drafts, (d) => resolveCampBucketType(d, platform, campRanges), settings.groupTargets);
  // Nhập đủ 4 nhóm thì target tháng = tổng 4 nhóm (ô Target tháng khoá); nhập một phần mà tổng vượt target tháng thì nâng target tháng lên
  // bằng tổng, để phần còn lại không âm.
  const allGroupsSet = GROUP_BUCKETS.every((b) => (settings.groupTargets[b] ?? 0) > 0);
  const setGroupTargets = (next: PlanGroupTargets) => {
    const sum = sumGroupTargets(next);
    const total = GROUP_BUCKETS.every((b) => (next[b] ?? 0) > 0) ? sum : Math.max(settings.targetGmv, sum);
    setSettings((s) => ({ ...s, groupTargets: next, targetGmv: total }));
    if (!locked) setDrafts((prev) => withForecast(prev, total, estimateCtx, next));
    setDirty(true);
  };


  // ---- Đầu trang (đề xuất 27/10, user duyệt): dải 4 bước + hàng 5 số + một dòng tham số thay 3 thẻ cao 704px, để lưới lên màn đầu ----
  const curMonth = today.slice(0, 7);
  const monthTarget = locked ? totals.target : targetTotal;
  // Kế hoạch đã chốt mà chưa có target: lối "Mở lịch tháng sau" ở Điều Phối (25/10) chốt lưới với target 0 — trước 27/10 không có
  // chỗ nào nói phải làm gì tiếp (ô Target khoá khi đã chốt, wizard trỏ tới nút chỉ có ở nháp).
  const needsTarget = locked && drafts.length > 0 && totals.target <= 0;
  const rrTotal = monthRR && month <= curMonth && monthRR.total.targetToDate > 0 ? monthRR.total : null;
  const rrPct = rrTotal ? rrTotal.actual / rrTotal.targetToDate : null;
  const steps: { label: string; value: string; done: boolean }[] = [
    {
      label: "Giờ & target",
      value: `${planHours > 0 ? `${fmtH(planHours)}h` : "chưa có giờ"} · ${monthTarget > 0 ? fmtVndShort(monthTarget) : "chưa có target"}`,
      done: planHours > 0 && monthTarget > 0
    },
    {
      label: "Lưới ca",
      value: `${totals.slots} ca · ${fmtH(totals.hours)}h${hoursDelta !== null && Math.abs(hoursDelta) >= 0.01 ? ` (${hoursDelta < 0 ? "thiếu" : "vượt"} ${fmtH(Math.abs(hoursDelta))}h)` : ""}`,
      done: totals.slots > 0 && errors.length === 0
    },
    {
      label: "Chốt",
      value: locked ? (unsynced > 0 || dirty ? "có sửa chưa đồng bộ" : `đã chốt${plan?.lockedAt ? ` ${new Date(plan.lockedAt).toLocaleDateString("vi-VN")}` : ""}`) : plan ? "nháp đã lưu" : "chưa lưu",
      done: locked && unsynced === 0 && !dirty
    },
    needsTarget
      ? { label: "Target tháng", value: "chưa đặt", done: false }
      : { label: "Theo dõi", value: rrPct !== null ? `${Math.round(rrPct * 100)}% target tới nay` : locked ? "chờ tới tháng" : "sau khi chốt", done: false }
  ];
  const stepNow = steps.findIndex((x) => !x.done);
  const boostInfo = locked && boostSlots.length > 0 && boostSlots[0].planId === plan?.id ? summarizeBoost(boostSlots, today) : null;
  // Chi phí giờ thêm (06/11): lương host + trợ / giờ theo người đã live kênh 60 ngày qua; null khi không đọc được rate.
  const hourCost = useMemo(() => (brandId ? channelHourCost(platformSessions, talents, brandId, platform, today) : null), [platformSessions, talents, brandId, platform, today]);
  const costLine = (hours: number, gain?: number) =>
    hourCost?.perHour != null && hours > 0
      ? ` Chi phí host + trợ ~${fmtVndShort(hours * hourCost.perHour)} (≈ ${fmtVndShort(hourCost.perHour)}/giờ)${gain && gain > 0 ? ` · mỗi 1 đồng cast ≈ ${fmtFixed(gain / (hours * hourCost.perHour), 0)} đồng GMV dự báo` : ""}.`
      : "";
  const reliability = forecaster ? forecastReliability(forecaster.pastErrors) : null;
  const reliabilityText = reliability && reliability.level !== "unknown"
    ? `Độ tin cậy dự báo kênh: ${RELIABILITY_LABEL[reliability.level]} · lệch trung bình ${Math.round(reliability.meanAbs! * 100)}% (${reliability.months} tháng)${reliability.bias !== null ? ` · thường ${reliability.bias > 0 ? "cao" : "thấp"} hơn thực tế ~${Math.round(Math.abs(reliability.bias) * 100)}%` : ""}`
    : reliability ? "Độ tin cậy dự báo kênh: chưa đủ tháng để đánh giá" : null;
  const reliabilityTone = reliability?.level === "high" ? "text-emerald-400" : reliability?.level === "mid" ? "text-sky-400" : reliability?.level === "low" ? "text-amber-300" : "text-[var(--text-faint)]";
  const pastErrorsText = forecaster && forecaster.pastErrors.length > 0
    ? ` Dự báo lúc lập các tháng trước lệch: ${forecaster.pastErrors.map((e) => `T${Number(e.month.slice(5))} ${e.error > 0 ? "+" : ""}${Math.round(e.error * 100)}%`).join(" · ")}${forecaster.biasFactor !== 1 ? ` — đã tự hiệu chỉnh ×${fmtFixed(forecaster.biasFactor, 2)}` : ""}.`
    : "";
  const campRangeName = campNames(CAMP_RANGE_LABEL, month, platform);
  const campSummary = (Object.keys(CAMP_RANGE_LABEL) as (keyof PlanCampRanges)[])
    .filter((k) => campRanges[k])
    .map((k) => `${campRangeName[k]} ${Number(campRanges[k]!.start.slice(8))}–${Number(campRanges[k]!.end.slice(8))}/${Number(campRanges[k]!.end.slice(5, 7))}`)
    .join(" · ");
  const showParams = paramsOpen || (!plan && drafts.length === 0 && !loading);
  const TILE = "rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 min-w-0 flex flex-col gap-1";
  const TILE_LABEL = "text-xs font-medium text-[var(--text-muted)] flex items-center gap-1";
  const NUM_INPUT = "w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1 text-lg font-black tabular-nums text-[var(--text)] disabled:opacity-60";

  return (
    <div className="space-y-4">
      <PageHeader
        icon={CalendarRange}
        title="Kế Hoạch Tháng"
        description="Giờ cam kết + target của tháng → lưới ca → chốt (ca tự tạo ở Bảng Vận Hành) → theo dõi ca đạt/hụt ngay trên lưới."
        actions={
          <>
            <select value={brandId} onChange={async (e) => { const v = e.target.value; if (!(await leaveDirty())) return; userPicked.current = true; setBrandId(v); }} className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl px-3 py-2 text-[var(--text)] text-sm font-bold">
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <MonthPicker value={month} onChange={async (m) => { if (!(await leaveDirty())) return; userPicked.current = true; setMonth(m); }} />
          </>
        }
      />

      {curMonthDrafts.length > 0 && !(month === curMonth && curMonthDrafts.some((b) => b.id === brandId)) && (
        <div className="bg-amber-950/40 border border-amber-900 rounded-xl px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Kế hoạch <b>tháng này</b> ({fmtMonth(curMonth)}) còn nháp: <b>{curMonthDrafts.map((b) => b.name).join(", ")}</b> — chưa chốt thì chưa có ca để talent đăng ký và Dashboard chưa có target.</span>
          <button
            onClick={async () => { if (!(await leaveDirty())) return; userPicked.current = true; setBrandId(curMonthDrafts[0].id); setMonth(curMonth); }}
            className="ml-auto px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 font-bold text-amber-100 hover:bg-amber-500/30"
          >
            Mở kế hoạch {curMonthDrafts[0].name} tháng {fmtMonth(curMonth)}
          </button>
        </div>
      )}

      {nextMonthMissing.length > 0 && (
        <div className="bg-amber-950/40 border border-amber-900 rounded-xl px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {/* Từ 25/10 lịch tháng sau mở ở Điều Phối Lịch Live ("Mở lịch tháng sau": giờ + lưới + chốt + hạn đăng ký); target đặt ở đây sau đó. */}
          <span>Tháng {fmtMonth(nextMonth)} chưa có lịch: <b>{nextMonthMissing.join(", ")}</b></span>
          {onOpenRoster && (
            <button onClick={async () => { if (!(await leaveDirty())) return; onOpenRoster(); }} className="ml-auto px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 font-bold text-amber-100 hover:bg-amber-500/30">
              Mở lịch tháng {Number(nextMonth.slice(5))} ở Điều Phối →
            </button>
          )}
        </div>
      )}

      {/* Dải 4 bước: mỗi bước một số + dấu xong; bước đang cần làm viền vàng. */}
      <ol className="grid grid-cols-2 lg:grid-cols-4 gap-2" aria-label="Các bước kế hoạch tháng">
        {steps.map((x, i) => (
          <li key={x.label} className={`rounded-xl border px-3 py-2 min-w-0 ${i === stepNow ? "border-[var(--accent)]/60 bg-[var(--accent)]/10" : x.done ? "border-emerald-900 bg-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
            <div className="text-2xs font-medium text-[var(--text-faint)] flex items-center gap-1">{i + 1} · {x.label}{x.done && <span className="text-emerald-400 font-bold">✓</span>}</div>
            <div className={`text-sm font-bold truncate ${i === stepNow ? "text-[var(--text)]" : "text-[var(--text-muted)]"}`} title={x.value}>{x.value}</div>
          </li>
        ))}
      </ol>

      {/* Hàng 5 số. Giải thích dài của từng ô nằm trong ⓘ. */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <div className={TILE}>
          <span className={TILE_LABEL}>{platformText("Target GMV", platform)} tháng <Info of={`${platformText("Target GMV", platform)} tháng`} text={locked ? "Kế hoạch đã chốt: target tháng = tổng target các ca. Đổi cả tháng: \"Chia lại theo lịch hiện có…\" (ceo/admin)." : `${platformText("LIVE GMV", platform)} cần đạt; chia xuống từng ca, run-rate và % Target tính từ đây.`} /></span>
          {locked ? (
            <b className={`text-xl font-black tabular-nums ${needsTarget ? "text-amber-400" : "text-[var(--text)]"}`}>{needsTarget ? "chưa đặt" : fmtVndShort(totals.target)}</b>
          ) : (
            <input type="number" min="0" step="1000000" aria-label={`${platformText("Target GMV", platform)} tháng`} disabled={!editable || allGroupsSet} title={allGroupsSet ? "Đã nhập đủ 4 nhóm ngày: target tháng = tổng 4 nhóm" : undefined} value={settings.targetGmv || ""} placeholder="0 = chưa đặt" onChange={(e) => { const t = Number(e.target.value) || 0; setSettings((s) => ({ ...s, targetGmv: t })); if (t > 0) setDrafts((prev) => withForecast(prev, t)); setDirty(true); }} className={NUM_INPUT} />
          )}
          <span className="text-2xs text-[var(--text-faint)] tabular-nums">
            {locked ? `Σ target ${totals.slots} ca` : targetTotal > 0 ? `= ${fmtVndShort(targetTotal)}` : "chưa đặt"}
            {!locked && targetDelta !== null && Math.abs(targetDelta) >= 1 && <span className="text-amber-400"> · lưới {targetDelta < 0 ? "thiếu" : "vượt"} {fmtVndShort(Math.abs(targetDelta))}</span>}
          </span>
        </div>

        <div className={TILE}>
          <span className={TILE_LABEL}>
            Giờ cam kết
            <Info of="Giờ cam kết" text={`Giờ + ${platformText("GMV", platform)} brand cam kết cho riêng tháng này (mỗi tháng một số, không nằm trong hợp đồng). Thưởng theo % cam kết ở hợp đồng so với ${platformText("GMV", platform)} cam kết này — không so target.`} />
          </span>
          <input id="mp-commit-hours" type="number" min="0" step="1" aria-label="Giờ cam kết" value={commitHoursText} placeholder="chưa có" onChange={(e) => setCommitHoursDraft(e.target.value)} className={NUM_INPUT} />
          <span className="text-2xs text-[var(--text-faint)] tabular-nums">
            lưới <b className={hoursDelta === null ? "text-[var(--text-muted)]" : Math.abs(hoursDelta) < 0.01 ? "text-emerald-400" : hoursDelta < 0 ? "text-rose-400" : "text-amber-400"}>{fmtH(totals.hours)}h{hoursDelta !== null && Math.abs(hoursDelta) >= 0.01 ? ` (${hoursDelta < 0 ? "thiếu" : "vượt"} ${fmtH(Math.abs(hoursDelta))}h)` : ""}</b>
            {commitProgress && month <= curMonth && (
              <>
                {" · "}đã live {fmtH(commitProgress.deliveredHours)}h
                {commitProgress.unconfirmedSessions > 0 && <span className="text-amber-300" title="Ca đã qua giờ mà không có số liệu/report/giờ live — chưa tính là đã giao"> · chờ xác nhận {fmtH(commitProgress.unconfirmedHours)}h</span>}
                {" · "}<span className={commitProgress.gapHours > 0 ? "text-rose-400" : "text-emerald-400"}>{commitProgress.gapHours > 0 ? `còn xếp ${fmtH(commitProgress.gapHours)}h` : "đủ giờ"}</span>
              </>
            )}
          </span>
          {commitDirty && (
            <button onClick={() => void saveCommitment()} disabled={commitSaving} className="text-2xs font-bold px-2 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white disabled:opacity-50">
              {commitSaving ? "Đang lưu…" : "Lưu cam kết tháng này"}
            </button>
          )}
        </div>

        {rrTotal ? (
          <div className={TILE}>
            <span className={TILE_LABEL}>Thực đạt tới nay <Info of="Thực đạt tới nay" text={`Cùng phép tính run-rate của Dashboard: Σ ${platformText("GMV", platform)} ca kế hoạch đã có số liệu ÷ Σ target ca đã tới hạn (ca huỷ / qua giờ chưa có số liệu vẫn giữ target). Ca ngoài kế hoạch không có trong số này.`} /></span>
            <b className="text-xl font-black tabular-nums text-[var(--text)]">{fmtVndShort(rrTotal.actual)}</b>
            <span className="text-2xs text-[var(--text-faint)] tabular-nums"><b className={rrPct! >= 1 ? "text-emerald-400" : rrPct! >= 0.85 ? "text-amber-400" : "text-rose-400"}>{Math.round(rrPct! * 100)}%</b> của {fmtVndShort(rrTotal.targetToDate)} tới nay</span>
          </div>
        ) : (
          <div className={TILE} data-testid="grid-forecast">
            <span className={TILE_LABEL}>Dự báo lưới <Info of="Dự báo lưới" text={`Engine target: giờ × loại ngày × khung giờ × vị trí ngày, mức = trung bình nhân 28 ngày gần nhất và 3 tháng gần nhất. Lúc lập kế hoạch mọi cách tính đều lệch ~20–23% (thử 8 cách, 07/11) vì GMV/giờ của kênh tự trôi theo nhu cầu brand — Dải: kênh lớn ±22%, kênh nhỏ ±45%, kênh sai nhiều hơn thì nới theo sai số thật của kênh.${isAdmin ? pastErrorsText : ""}${calibration ? ` Đã hiệu chỉnh từ ${calibration.observations} ca kế hoạch có thực tế ở các tháng khác.` : ""}`} /></span>
            <b className="text-xl font-black tabular-nums text-[var(--text)]">{gridOutlook ? fmtVndShort(gridOutlook.p50) : "—"}</b>
            <span className="text-2xs text-[var(--text-faint)] tabular-nums">
              {gridOutlook ? <>dải {fmtVndShort(gridOutlook.lo)} – {fmtVndShort(gridOutlook.hi)}</> : forecaster ? "lưới trống" : "kênh chưa đủ lịch sử"}
              {gridOutlook?.pHit != null && <> · đạt target <b className={gridOutlook.pHit >= 0.8 ? "text-emerald-400" : gridOutlook.pHit >= 0.5 ? "text-sky-400" : gridOutlook.pHit >= 0.2 ? "text-amber-400" : "text-rose-400"}>{Math.round(gridOutlook.pHit * 100)}%</b></>}
            </span>
            {gridOutlook && canRetarget && <span className="text-2xs text-[var(--text-faint)] tabular-nums">target khả thi: 80% ≈ {fmtVndShort(targetForChance(gridOutlook, 0.8))} · 50% ≈ {fmtVndShort(gridOutlook.p50)}</span>}
            {isAdmin && reliabilityText && <span className={`text-2xs tabular-nums ${reliabilityTone}`}>{reliabilityText}</span>}
          </div>
        )}

        <div className={TILE}>
          {locked ? (
            <>
              <span className={TILE_LABEL}>Ngoài kế hoạch <Info of="Ngoài kế hoạch" text={`Ca đã live nhưng không thuộc kế hoạch (target 0) — ${platformText("GMV", platform)} vẫn cộng vào thực đạt nên run-rate cao hơn thực. Ca tăng cường: OPS mở thêm sau chốt, target đề xuất riêng, không cộng vào target tháng. Cả hai hiện viền đứt trong lưới.`} /></span>
              <b className={`text-xl font-black tabular-nums ${offPlan ? "text-sky-300" : "text-[var(--text)]"}`}>{offPlan ? `${offPlan.count} ca` : "0 ca"}</b>
              <span className="text-2xs text-[var(--text-faint)] tabular-nums">
                {offPlan ? `${platformText("GMV", platform)} ${fmtVndShort(offPlan.gmv)}` : "không có"}
                {boostInfo ? ` · ${boostInfo.count} ca tăng cường${boostInfo.targetSum > 0 ? ` (đề xuất ${fmtVndShort(boostInfo.targetSum)})` : ""}` : ""}
              </span>
            </>
          ) : (
            <>
              <span className={TILE_LABEL}>Ca / ngày có ca</span>
              <b className="text-xl font-black tabular-nums text-[var(--text)]">{totals.slots} / {totals.days}</b>
              <span className={`text-2xs ${errors.length > 0 ? "text-rose-300" : "text-[var(--text-faint)]"}`}>{errors.length > 0 ? `${errors[0]}${errors.length > 1 ? ` · +${errors.length - 1} lỗi` : ""}` : dirty ? "có sửa chưa lưu" : "lưới hợp lệ"}</span>
            </>
          )}
          {locked && errors.length > 0 && <span className="text-2xs text-rose-300">{errors[0]}{errors.length > 1 ? ` · +${errors.length - 1} lỗi` : ""}</span>}
        </div>

        <div className={TILE}>
          <span className={TILE_LABEL}>{platformText("KPI Total GMV", platform)} <Info of={platformText("KPI Total GMV", platform)} text={`Mục tiêu brand giao cho ${platformText("Total GMV", platform)} (mọi kênh, gồm phần agency không live); Report Tháng đem so với ${platformText("Total GMV", platform)} của tháng. Không đổi target ca.`} /></span>
          <input type="number" min="0" step="1000000" aria-label={`${platformText("KPI Total GMV", platform)}`} disabled={!editable} value={settings.shopTargetGmv || ""} placeholder="brand chưa giao" onChange={(e) => { setSettings((s) => ({ ...s, shopTargetGmv: Number(e.target.value) || 0 })); setDirty(true); }} className={NUM_INPUT} />
          <span className="text-2xs text-[var(--text-faint)] tabular-nums">{settings.shopTargetGmv > 0 ? `= ${fmtVndShort(settings.shopTargetGmv)}${monthTarget > 0 ? ` · target live ${Math.round((monthTarget / settings.shopTargetGmv) * 100)}%` : ""}` : "không bắt buộc"}</span>
        </div>
      </div>

      {/* Việc phải làm — luôn hiện. */}
      {(committedGmv > 0 && monthTarget > 0 && monthTarget < committedGmv) || (!locked && committedGmv > 0 && targetTotal <= 0) ? (
        <div className="space-y-1 text-2xs px-1">
          {committedGmv > 0 && monthTarget > 0 && monthTarget < committedGmv && <p className="text-amber-300">Target thấp hơn {platformText("GMV", platform)} hợp đồng {fmtVndShort(committedGmv - monthTarget)} — run-rate đạt 100% vẫn hụt cam kết với brand.</p>}
          {!locked && committedGmv > 0 && targetTotal <= 0 && (
            <button onClick={() => { setSettings((st) => ({ ...st, targetGmv: committedGmv })); setDrafts((prev) => withForecast(prev, committedGmv)); setDirty(true); }} className="font-bold px-2 py-1 rounded-lg border border-[var(--accent)]/50 text-[var(--accent-text)]">
              Đặt target = {platformText("GMV", platform)} hợp đồng ({fmtVndShort(committedGmv)})
            </button>
          )}
        </div>
      ) : null}

      {/* Dự báo (engine + Kịch bản brand + lưu ý cách tính) gom vào MỘT ngăn đóng sẵn — 15/11, user: màn chỉ cần
          nhập target rồi chia ra lưới ca; dự báo chỉ để đối chiếu lúc target về nên không chiếm chỗ của bước đó. */}
      {forecastNotes.length > 0 && (
        <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs" data-testid="forecast-drawer">
          <summary className="cursor-pointer px-3 py-2 min-h-9 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--text-muted)]">
            <span className="font-bold text-[var(--text)]">Dự báo của lịch</span>
            {gridOutlook && <b className="tabular-nums text-[var(--text)]">{fmtVndShort(gridOutlook.p50)}</b>}
            <span className="text-amber-300">· {forecastNotes.length} lưu ý</span>
          </summary>
          <div className="px-3 pb-3 space-y-1 text-2xs border-t border-[var(--border)]/60 pt-2">{forecastNotes}</div>
        </details>
      )}

      {/* Một dòng tham số; "sửa" mở khung đầy đủ (kế hoạch mới thì mở sẵn). */}
      <div className="rounded-xl border border-dashed border-[var(--border)] px-3 py-2 text-xs space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-muted)]">
          <span>Ca <b className="text-[var(--text)]">{fmtH(settings.defaultSlotHours)}h</b> · tối đa <b className="text-[var(--text)]">{settings.maxSlotsPerDay}</b>/ngày · live <b className="text-[var(--text)]">{settings.liveWindowStart}–{settings.liveWindowEnd}{windowBounds(settings).end > 24 * 60 ? " hôm sau" : ""}</b></span>
          <span>Phòng {brandStudio ? <b className="text-[var(--text)]">{brandStudio.name} ({brandStudio.roomNumber})</b> : <b className="text-amber-300">chưa chọn</b>}</span>
          <span>Campaign: <b className="text-[var(--text)]">{campSummary || "lịch cố định"}</b></span>
          {settings.adsBudget > 0 && <span>Ads <b className="text-[var(--text)]">{fmtVndShort(settings.adsBudget)}</b></span>}
          {committedGmv > 0 && <span>{platformText("GMV", platform)} hợp đồng <b className="text-[var(--text)]">{fmtVndShort(committedGmv)}</b></span>}
          {sumGroupTargets(settings.groupTargets) > 0 && <span>Target nhóm ngày <b className="text-[var(--text)]">{fmtVndShort(sumGroupTargets(settings.groupTargets))}</b></span>}
          <button onClick={() => setParamsOpen((v) => !v)} aria-expanded={showParams} className="ml-auto font-bold text-[var(--accent-text)] hover:underline">{showParams ? "đóng" : "sửa"}</button>
        </div>
        {showParams && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-[var(--border)]/60">
            <div className="space-y-2">
              <div className="grid grid-cols-4 gap-2">
                <label className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">Ca (giờ)</span>
                  <input type="number" step="0.5" min="0.5" max="12" disabled={!editable} value={settings.defaultSlotHours} onChange={(e) => { setSettings((s) => ({ ...s, defaultSlotHours: Number(e.target.value) })); setDirty(true); }} className={FIELD} />
                </label>
                <label className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">Tối đa/ngày</span>
                  <input type="number" min="1" max="8" disabled={!editable} value={settings.maxSlotsPerDay} onChange={(e) => { setSettings((s) => ({ ...s, maxSlotsPerDay: Number(e.target.value) })); setDirty(true); }} className={FIELD} />
                </label>
                <label className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">Live từ</span>
                  <input type="time" disabled={!editable} value={settings.liveWindowStart} onChange={(e) => { setSettings((s) => ({ ...s, liveWindowStart: e.target.value })); setDirty(true); }} className={FIELD} />
                </label>
                <label className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">đến{windowBounds(settings).end > 24 * 60 ? " (rạng sáng hôm sau)" : ""}</span>
                  <input type="time" title="Ca main campaign live qua 0h: nhập giờ rạng sáng (vd 01:00) — engine hiểu là hôm sau và gợi ý được ca vắt qua 0h" disabled={!editable} value={settings.liveWindowEnd} onChange={(e) => { setSettings((s) => ({ ...s, liveWindowEnd: e.target.value })); setDirty(true); }} className={FIELD} />
                </label>
              </div>
              <p className="text-[var(--text-muted)]">
                Phòng live ({platform}): {brandStudio ? <span className="text-[var(--text)]">{brandStudio.name} ({brandStudio.roomNumber})</span> : <span className="text-amber-300">chưa chọn</span>} — ca chốt ra gắn phòng này.
                {onOpenCrm && brandId && <button onClick={() => onOpenCrm(brandId, platform)} className="ml-1 font-bold text-[var(--accent-text)] hover:underline">{brandStudio ? "Đổi ở CRM" : "Chọn ở CRM"} →</button>}
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-medium text-[var(--text-muted)] block">Khoảng ngày Campaign <span className="text-[var(--text-faint)]">(trống = lịch cố định)</span></span>
              {(Object.keys(CAMP_RANGE_LABEL) as (keyof PlanCampRanges)[]).map((k) => {
                const r = campRanges[k];
                const setRange = (start: string, end: string) => {
                  const next = { ...campRanges };
                  if (start && end) next[k] = { start, end };
                  else delete next[k];
                  setSettings((s) => ({ ...s, campRanges: next }));
                  if (!locked) setDrafts((prev) => withForecast(prev, targetTotal, { ...estimateCtx, camp: next }));
                  setDirty(true);
                };
                return (
                  // Điện thoại: nhãn lên dòng riêng + ô ngày được co (min-w-0) — 2 ô date giữ bề rộng tự nhiên làm trang tràn ngang ở 375px (audit UX 2026-09-29).
                  <div key={k} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                    <span className="w-full sm:w-20 text-[var(--text)]">{campRangeName[k]}</span>
                    <input type="date" aria-label={`${campRangeName[k]} từ`} disabled={!editable} value={r?.start ?? ""} onChange={(e) => setRange(e.target.value, r?.end ?? e.target.value)} className="flex-1 min-w-0 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-1.5 py-1 text-2xs text-[var(--text)] font-mono disabled:opacity-60" />
                    <span className="text-[var(--text-faint)]">→</span>
                    <input type="date" aria-label={`${campRangeName[k]} đến`} disabled={!editable} value={r?.end ?? ""} onChange={(e) => setRange(r?.start ?? e.target.value, e.target.value)} className="flex-1 min-w-0 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-1.5 py-1 text-2xs text-[var(--text)] font-mono disabled:opacity-60" />
                    {r && editable && <button onClick={() => setRange("", "")} className="-m-1.5 p-1.5 text-[var(--text-faint)] hover:text-rose-400" title="Bỏ, dùng lịch cố định"><X className="w-3 h-3" /></button>}
                  </div>
                );
              })}
            </div>
            <div className="space-y-2">
              {/* Số chỉ để THAM CHIẾU/báo cáo — không đổi target ca (user 10/10: "GMV nào cũng GMV"). */}
              <div className="grid grid-cols-2 gap-2">
                <label htmlFor="mp-commit-gmv" className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">{platformText("GMV", platform)} hợp đồng <span className="text-[var(--text-faint)]">(tuỳ chọn)</span></span>
                  <input id="mp-commit-gmv" type="number" min="0" step="1000000" value={commitGmvText} placeholder="không cam kết" onChange={(e) => setCommitGmvDraft(e.target.value)} className={FIELD} title={`Mức ${platformText("GMV", platform)} đã hứa với brand trong hợp đồng; cảnh báo nếu Target thấp hơn.`} />
                </label>
                <label className="block">
                  <span className="font-medium text-[var(--text-muted)] block mb-1">Ngân sách Ads</span>
                  <input type="number" min="0" step="1000000" disabled={!editable} value={settings.adsBudget || ""} placeholder="0 = chưa đặt" onChange={(e) => { setSettings((s) => ({ ...s, adsBudget: Number(e.target.value) || 0 })); setDirty(true); }} className={FIELD} title="Cả tháng — Report Tháng tính % đã dùng." />
                </label>
              </div>
              {onOpenCrm && brandId && <button onClick={() => onOpenCrm(brandId, platform)} className="font-bold text-[var(--accent-text)] hover:underline">Hợp đồng ở CRM →</button>}
              <PlanGroupTargetsBlock month={month} platform={platform} rows={groupRows} targets={settings.groupTargets} targetTotal={targetTotal} historyRate={allocator?.old?.bucketRate ?? null} editable={editable} locked={locked} onChange={setGroupTargets} />
            </div>
          </div>
        )}
      </div>

      {needsTarget && !retargetOpen && (
        <div className="rounded-2xl border border-[var(--accent)]/60 bg-[var(--accent)]/10 p-3 flex flex-wrap items-center gap-3 text-xs" data-testid="needs-target">
          <p className="flex-1 min-w-[240px] text-[var(--text)]">
            <b>Chờ target tháng {fmtMonth(month)}.</b> Lịch {totals.slots} ca · {fmtH(totals.hours)}h{gridOutlook ? <> · dự báo {fmtVndShort(gridOutlook.p50)}</> : ""}.
            <InfoDot label="Nhập target vào đây thì app làm gì">
              App so target với dự báo của lịch: lệch ≤ {Math.round(INTAKE_ALLOCATE_MAX * 100)}% chỉ chia target xuống ca,
              {" "}{Math.round(INTAKE_ALLOCATE_MAX * 100)}–{Math.round(INTAKE_ADD_MAX * 100)}% gợi ý thêm ca bổ sung,
              trên {Math.round(INTAKE_ADD_MAX * 100)}% báo cần thống nhất lại với brand.
            </InfoDot>
          </p>
          {canRetarget ? (
            <>
              <input type="number" min="0" step="1000000" aria-label="Target tháng cần đặt" value={firstTarget} placeholder={committedGmv > 0 ? String(committedGmv) : "vd 5000000000"} onChange={(e) => setFirstTarget(e.target.value)} className="w-44 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1.5 font-mono text-[var(--text)]" />
              <span className="text-[var(--text-faint)] tabular-nums">{Number(firstTarget) > 0 ? `= ${fmtVndShort(Number(firstTarget))}` : ""}</span>
              <button onClick={() => openRetarget(Number(firstTarget) || 0)} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold">Nhận target brand…</button>
            </>
          ) : (
            <span className="text-amber-300 font-bold">Chỉ ceo/admin đặt được — báo ceo/admin.</span>
          )}
        </div>
      )}

      {/* Thanh công cụ: nhóm trái (dựng/gợi ý/chia) và nhóm phải (lưu/chốt/xoá). Quy tắc lặp + Nạp từ quy tắc + ô chọn phương án đã bỏ 27/10
          (0 quy tắc trong DB; chọn phương án nằm ở bảng so 3 phương án của panel "Vì sao gợi ý như vậy"). */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {editable && !locked && (
              <>
                <button onClick={() => suggest("hours")} title="Xếp đủ giờ cam kết theo lịch sử của kênh" className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--accent)]/60 text-xs font-bold text-[var(--accent-text)] flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Gợi ý phân bổ</button>
                <button onClick={() => suggest("target")} disabled={targetTotal <= 0} title={targetTotal <= 0 ? `Nhập ${platformText("Target GMV", platform)} tháng trước` : "Xếp tới khi dự báo đạt target"} className="px-3 py-1.5 rounded-lg border border-[var(--accent)]/40 text-xs font-bold text-[var(--accent-text)] disabled:opacity-40 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Xếp theo target</button>
              </>
            )}
            {editable && !locked && monthSessions.length > 0 && (
              <button onClick={() => void loadFromSessions()} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--accent)]/60 text-xs font-bold text-[var(--accent-text)] flex items-center gap-1.5" title="Lịch tháng đã nhập bằng file/tạo tay: dựng kế hoạch theo đúng các ca đó rồi Chốt để đồng bộ">
                <CalendarRange className="w-3.5 h-3.5" /> Dựng lưới từ {monthSessions.length} ca đã nhập
              </button>
            )}
            {/* Sau khi chốt: không chia lại từng ca / xoá hết — target từng ca là số đã cam kết (luật run-rate). Chia lại CẢ LƯỚI đi qua RPC riêng có nhật ký (0164). */}
            {editable && !locked && (
              <>
                <button onClick={allocate} className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] flex items-center gap-1.5"><Wand2 className="w-3.5 h-3.5" /> Chia lại target</button>
                <button onClick={clearAll} disabled={drafts.length === 0} className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-bold text-rose-400 disabled:opacity-40">Xoá hết</button>
              </>
            )}
            {editable && locked && !needsTarget && (
              <button onClick={() => openRetarget()} disabled={!canRetarget} className="px-3 py-1.5 rounded-lg border border-[var(--accent)]/60 text-xs font-bold text-[var(--accent-text)] hover:bg-[var(--surface-elevated)] disabled:opacity-40 flex items-center gap-1.5" title="Chỉ ceo/admin. Lấy mọi ca đang có trên lịch (kể cả ca OPS thêm và ca đã qua), bỏ ca huỷ, chia lại target tháng, có nhật ký"><Wand2 className="w-3.5 h-3.5" /> Chia lại theo lịch hiện có…</button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Phải khoá cả khi `loading` như nút Chốt/Xoá bên cạnh, không chỉ theo `dirty`: effect nạp brand/tháng mới chỉ `setDirty(false)`
                TRONG .then(), nên suốt 1–2s chờ fetch thì `drafts` vẫn là lưới brand cũ — bấm kịp lúc đó là ghi lưới brand A vào kế hoạch
                brand B, mà `replacePlanSlots` còn XOÁ các ca của B không khớp. Lỗi E2E 28/09 #7. */}
            {/* Kế hoạch đã chốt KHÔNG có lớp nháp — lưu là ghi thẳng vào số đã chốt. Chỉ còn "Chốt lại" (lưu + đồng bộ ca). */}
            {editable && !locked && (
              <button onClick={() => save()} disabled={saving || loading || !dirty} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] text-xs font-bold text-[var(--text)] disabled:opacity-40 flex items-center gap-1.5"><Save className="w-3.5 h-3.5" /> Lưu nháp</button>
            )}
            <button onClick={lock} disabled={saving || loading || errors.length > 0} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold disabled:opacity-40 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> {locked ? `Chốt lại (đồng bộ ca)` : `Chốt kế hoạch`}</button>
            {editable && plan && (
              <button onClick={removePlan} disabled={saving || loading} className="px-3 py-1.5 rounded-lg border border-rose-900 text-xs font-bold text-rose-400 hover:bg-rose-950/40 disabled:opacity-40 flex items-center gap-1.5" title="Xoá cả dòng kế hoạch tháng này (khác 'Xoá hết' — cái đó chỉ dọn lưới nháp)"><Trash2 className="w-3.5 h-3.5" /> Xoá kế hoạch</button>
            )}
          </div>
        </div>
        {(loading || msg) && (
          <p className="text-2xs text-[var(--text-muted)] border-t border-[var(--border)]/60 pt-2">{loading ? "Đang tải…" : msg}</p>
        )}
      </div>

      {/* Chia lại target CẢ LƯỚI sau chốt (0162): xem trước tính phía client, bấm Áp dụng mới ghi (RPC, chỉ ceo/admin, có nhật ký). */}
      {retargetOpen && (
        <div className="bg-[var(--surface)] border border-[var(--accent)]/50 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text)]">{totals.target <= 0 ? `Nhận target brand tháng ${fmtMonth(month)}` : "Chia lại target theo lịch hiện có"}</h3>
              <p className="text-2xs text-[var(--text-muted)] max-w-3xl">
                Nhập target tháng, chọn target từng đợt campaign nếu muốn, rồi Xem trước → Áp dụng là chia xuống lưới ca.
                <InfoDot label="Chia xuống những ca nào">
                  Mọi ca của kênh trong tháng (ca trong kế hoạch + ca OPS thêm ngoài kế hoạch, kể cả ngày đã qua); ca huỷ về target 0; giờ ca không đổi.
                  Ca OPS thêm được đưa vào kế hoạch ngay. Ghi xong thì % Target ca đã xong, run-rate và Dashboard đổi theo; mỗi lần có nhật ký target cũ → mới. Chỉ ceo/admin ghi được.
                </InfoDot>
              </p>
            </div>
            <button onClick={() => { setRetargetKey(null); setRetargetPreview(null); }} className="px-2.5 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text-muted)] hover:text-[var(--text)]">Đóng</button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3">
            <div className="space-y-2">
              <label className="block">
                <span className="font-bold text-[var(--text-muted)] block mb-1">{platformText("Target GMV", platform)} tháng mới</span>
                <input type="number" min="0" step="1000000" value={retargetTotal} onChange={(e) => { setRetargetTotal(e.target.value); setRetargetPreview(null); }} className={FIELD} />
                <span className="text-2xs text-[var(--text-faint)] block mt-0.5">Hiện tại {fmtVndShort(totals.target)}{Number(retargetTotal) > 0 ? ` → ${fmtVndShort(Number(retargetTotal))}` : ""}.</span>
              </label>
              <label className="block">
                <span className="font-bold text-[var(--text-muted)] block mb-1">Ghi chú vòng thử <span className="font-normal text-[var(--text-faint)]">(tuỳ chọn — tham số engine tự được ghi kèm)</span></span>
                <input type="text" value={retargetNote} onChange={(e) => setRetargetNote(e.target.value)} placeholder="vd: vòng 3, share 0.7" className="w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg p-2 text-[var(--text)]" />
              </label>
            </div>
            <PlanGroupTargetsBlock month={month} platform={platform} rows={groupBreakdown(rebaseSet ? activeDrafts(rebaseSet) : drafts, (d) => resolveCampBucketType(d, platform, campRanges), retargetGroups)} targets={retargetGroups} targetTotal={Number(retargetTotal) || 0} historyRate={allocator?.old?.bucketRate ?? null} editable locked={false} onChange={(g) => { setRetargetGroups(g); setRetargetPreview(null); }} />
          </div>
          {intake && (() => {
            const pct = intake.gapPct === null ? null : Math.round(intake.gapPct * 100);
            const pickedH = pickedExtras.reduce((a, x) => a + x.hours, 0);
            const perSlot = Math.max(1, settings.defaultSlotHours);
            const tone = intake.tier === "renegotiate" ? "border-rose-500/40 bg-rose-500/10" : intake.tier === "add" ? "border-amber-500/40 bg-amber-500/10" : "border-[var(--border)] bg-[var(--surface-base)]";
            return (
              <div className={`rounded-xl border p-3 space-y-2 ${tone}`} data-testid="target-intake">
                <p className="text-[var(--text)] tabular-nums">
                  Target <b>{fmtVndShort(intake.total)}</b> · dự báo của lịch <b>{fmtVndShort(intake.forecast)}</b>
                  {intake.outlook ? <span className="text-[var(--text-faint)]"> (dải {fmtVndShort(intake.outlook.lo)} – {fmtVndShort(intake.outlook.hi)})</span> : null} · {intake.slots} ca {fmtH(intake.hours)}h
                  {pct !== null && <> · target {pct >= 0 ? "cao hơn" : "thấp hơn"} dự báo <b className={intake.tier === "renegotiate" ? "text-rose-400" : intake.tier === "add" ? "text-amber-300" : "text-[var(--text)]"}>{Math.abs(pct)}%</b></>}
                </p>
                {intake.outlook && (
                  <p className="text-2xs text-[var(--text-muted)] tabular-nums">
                    Khả năng đạt target này <b className="text-[var(--text)]">{Math.round((intake.outlook.pHit ?? 0) * 100)}%</b> · mức đạt 80% ≈ {fmtVndShort(targetForChance(intake.outlook, 0.8))} · 50% ≈ {fmtVndShort(intake.outlook.p50)}. Lịch và target ca vẫn xếp để GMV dự báo cao nhất.
                  </p>
                )}
                {isAdmin && reliabilityText && <p className={`text-2xs tabular-nums ${reliabilityTone}`}>{reliabilityText}</p>}
                {intake.tier === "no_forecast" && <p className="text-[var(--text-muted)]">Kênh chưa đủ lịch sử để dự báo — chỉ chia target xuống các ca.</p>}
                {intake.tier === "allocate" && <p className="text-[var(--text-muted)]">Lệch trong ±{Math.round(INTAKE_ALLOCATE_MAX * 100)}% (sai số dự báo lúc lập kế hoạch ~13%) — không cần thêm ca, bấm Xem trước để chia target.</p>}
                {intake.tier === "renegotiate" && (
                  <p className="text-[var(--text)]">
                    Cần thêm ~<b>{fmtH(intake.hoursNeeded)}h</b> (~{Math.ceil(intake.hoursNeeded / perSlot)} ca {fmtH(perSlot)}h) để dự báo bằng target — vượt mức +{Math.round(INTAKE_ADD_MAX * 100)}% giờ ({fmtH(intake.hoursCap)}h), không bù bằng ca bổ sung. Thống nhất lại với brand: brand mua thêm giờ (sửa giờ cam kết ở ô bên trên rồi mở lại bước này) hoặc giữ target cao. Vẫn chia target được để Dashboard có mốc.
                  </p>
                )}
                {intake.tier === "add" && (
                  <>
                    <p className="text-[var(--text)]">
                      Cần thêm ~<b>{fmtH(intake.hoursNeeded)}h</b> (tối đa +{Math.round(INTAKE_ADD_MAX * 100)}% = {fmtH(intake.hoursCap)}h). Gợi ý {intake.extras.length} ca bổ sung ở khung có dự báo GMV/giờ cao nhất, từ ngày mai. Ca bổ sung nằm TRONG kế hoạch (tính giờ + được chia target), không phải ca tăng cường. Mở ca trước, rồi mới chia target.
                    </p>
                    {intake.extras.length === 0 ? (
                      <p className="text-amber-300">Hết chỗ xếp — nới khung live hoặc số ca mỗi ngày ở Tham số.</p>
                    ) : (
                      <>
                        <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                          {intake.extras.map((sl) => {
                            const k = extraKey(sl);
                            const on = !extraOff.has(k);
                            return (
                              <li key={k}>
                                <label className="flex items-center gap-2 font-mono text-2xs text-[var(--text)]">
                                  <input type="checkbox" checked={on} onChange={() => setExtraOff((prev) => { const n = new Set(prev); if (on) n.add(k); else n.delete(k); return n; })} />
                                  {sl.date.slice(8)}/{sl.date.slice(5, 7)} {sl.startTime}–{sl.endTime} · dự báo {fmtVndShort(sl.expectedGmv)}
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                        {(() => {
                          const gain = pickedExtras.reduce((a, x) => a + x.expectedGmv, 0);
                          const cover = intake.gapGmv > 0 ? Math.round((gain / intake.gapGmv) * 100) : 0;
                          return (
                            <p className="text-2xs text-[var(--text-muted)] tabular-nums">
                              Ca đã chọn dự báo thêm ~{fmtVndShort(gain)} — bù ~{cover}% phần chênh {fmtVndShort(intake.gapGmv)}. Giờ thêm ở khung còn trống thường hiệu suất thấp hơn giờ đang có, nên phần còn lại nằm ở target các ca.{costLine(pickedExtras.reduce((x, e) => x + e.hours, 0), gain)}
                            </p>
                          );
                        })()}
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="flex flex-col gap-1 text-2xs text-[var(--text-muted)]">
                            Hạn đăng ký ca bổ sung
                            <input type="datetime-local" value={extraDeadline} onChange={(e) => setExtraDeadline(e.target.value)} className="px-2 py-1 rounded-lg bg-[var(--surface-base)] border border-[var(--border)] text-[var(--text)]" />
                          </label>
                          <button onClick={() => void openExtras()} disabled={extraBusy || pickedExtras.length === 0 || retargetBusy} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold disabled:opacity-40">
                            {extraBusy ? "Đang mở…" : `Mở ${pickedExtras.length} ca bổ sung (${fmtH(pickedH)}h) + báo talent`}
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })()}
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={previewRetarget} disabled={retargetBusy} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--accent)]/60 font-bold text-[var(--accent-text)] disabled:opacity-40">Xem trước</button>
            <button onClick={() => void applyRetarget()} disabled={!retargetPreview || retargetBusy || loading || saving} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold disabled:opacity-40">{retargetBusy ? "Đang ghi…" : "Áp dụng & ghi nhật ký"}</button>
            {dirty && <span className="text-2xs text-amber-300">Lưới có sửa chưa lưu — chỉ ca đã lưu được tính.</span>}
          </div>
          {retargetPreview && (() => {
            const pv = retargetPreview.plan;
            const bk = (d: string) => resolveCampBucketType(d, platform, campRanges);
            const rowsBefore = groupBreakdown(retargetPreview.set.rows.map((r) => r.draft), bk, {});
            const rowsAfter = groupBreakdown(retargetPreview.after, bk, {});
            const added = retargetPreview.set.rows.filter((r) => r.source === "added");
            const dropped = retargetPreview.set.rows.filter((r) => r.state !== "active");
            const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
            return (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3 space-y-2">
                <p className="text-[var(--text)]">
                  <b>{pv.activeSlots}</b> ca còn hiệu lực chia target · tổng <b>{fmtVndShort(pv.oldTotal)}</b> → <b>{fmtVndShort(pv.newTotal)}</b> · chia theo <b>{retargetPreview.basis === "v2" ? "trộn 2 cách (học hệ số và đơn giản)" : "dự báo engine"}</b>
                </p>
                <ul className="text-2xs text-[var(--text-muted)] space-y-0.5 list-disc pl-4">
                  <li><b className="text-[var(--text)]">{pv.changed}</b> ca trong kế hoạch đổi target (<b className={pv.pastChanged > 0 ? "text-amber-300" : "text-[var(--text)]"}>{pv.pastChanged} ca đã qua</b>)</li>
                  <li><b className="text-[var(--text)]">{pv.added}</b> ca trên lịch CHƯA có trong kế hoạch sẽ được thêm vào ({pv.addedPast} ca đã qua)</li>
                  <li><b className="text-[var(--text)]">{dropped.length}</b> ca huỷ / không có ca thật bị bỏ khỏi phần chia (target về 0)</li>
                  {retargetPreview.set.skippedSameTime > 0 && <li className="text-amber-300">{retargetPreview.set.skippedSameTime} ca trên lịch trùng đúng giờ với ca khác của kênh — không thêm được vào kế hoạch</li>}
                  {retargetPreview.set.futureNoCalendar > 0 && <li>{retargetPreview.set.futureNoCalendar} ca kế hoạch sắp tới chưa có ca trên lịch (chưa mở ca) — vẫn tính vào phần chia</li>}
                </ul>
                <div className="overflow-x-auto">
                  <table className="w-full text-2xs">
                    <thead><tr className="text-[var(--text-faint)] text-left"><th className="py-1">Nhóm ngày</th><th>Ca</th><th className="text-right">Target cũ</th><th className="text-right">Target mới</th><th className="text-right">Đổi</th></tr></thead>
                    <tbody>
                      {rowsBefore.map((r, i) => {
                        const a = rowsAfter[i];
                        const pct = r.slotTarget > 0 ? (a.slotTarget / r.slotTarget - 1) * 100 : null;
                        return (
                          <tr key={r.bucket} className="border-t border-[var(--border)]/50 text-[var(--text)]">
                            <td className="py-1">{campNames(GROUP_LABEL, month, platform)[r.bucket]}</td><td>{r.slots}</td>
                            <td className="text-right font-mono">{fmtVndShort(r.slotTarget)}</td><td className="text-right font-mono">{fmtVndShort(a.slotTarget)}</td>
                            <td className="text-right font-mono">{pct === null ? "—" : `${pct > 0 ? "+" : ""}${fmtFixed(pct, 0)}%`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {(added.length > 0 || dropped.length > 0) && (
                  <details className="text-2xs text-[var(--text-muted)]">
                    <summary className="cursor-pointer font-bold">Chi tiết ca thêm vào ({added.length}) và ca bị bỏ ({dropped.length})</summary>
                    <ul className="mt-1 space-y-0.5 max-h-48 overflow-auto">
                      {added.map((r) => <li key={r.key} className="font-mono">+ {dm(r.draft.date)} {r.draft.startTime}–{r.draft.endTime} · {r.reason}</li>)}
                      {dropped.map((r) => <li key={r.key} className="font-mono">− {dm(r.draft.date)} {r.draft.startTime}–{r.draft.endTime} · {r.reason} (target cũ {fmtVndShort(r.draft.targetGmv)})</li>)}
                    </ul>
                  </details>
                )}
              </div>
            );
          })()}
          {retargetHistory.length > 0 && (
            <div className="space-y-1">
              <div className="font-bold text-[var(--text-muted)]">Nhật ký đổi target sau chốt ({retargetHistory.length} lượt — chia lại, sửa tay, thêm/bỏ ca)</div>
              <ul className="space-y-0.5 text-2xs text-[var(--text-muted)]">
                {retargetHistory.slice(0, 6).map((b) => (
                  <li key={b.batchId} className="flex flex-wrap gap-x-3">
                    <span className="font-mono">{new Date(b.changedAt).toLocaleString("vi-VN")}</span>
                    <span>{b.slots} ca ({b.pastSlots} đã qua)</span>
                    <span className="font-mono">Σ ca đổi {fmtVndShort(b.oldSum)} → {fmtVndShort(b.newSum)}</span>
                    {b.note && <span className="text-[var(--text-faint)] truncate max-w-full">{b.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {(crossBrand.clashes.length > 0 || overCapacity) && (
        <div className="bg-rose-950/30 border border-rose-900 rounded-xl px-4 py-2.5 text-xs text-rose-200 space-y-1">
          {crossBrand.clashes.length > 0 && (
            <p className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {crossBrand.clashes.length} ca trong lưới trùng phòng {brandStudio?.name ?? ""} với brand khác (viền đỏ) — vd{" "}
                {crossBrand.clashes.slice(0, 3).map((c) => `${c.date.slice(8)}/${c.date.slice(5, 7)} ${c.startTime}: ${c.roomTakenBy}`).join(" · ")}.
                Chốt vẫn gắn phòng này cho mọi ca; đổi giờ hoặc đổi phòng từng ca sau khi chốt.
              </span>
            </p>
          )}
          {overCapacity && (
            <p className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Đỉnh {overCapacity.concurrent} ca live cùng lúc toàn agency ({overCapacity.date.slice(8)}/{overCapacity.date.slice(5, 7)} {overCapacity.startTime}) — có {studios.length} phòng, {hostCapacity} host.
              </span>
            </p>
          )}
        </div>
      )}

      {/* Đ12 — brand chưa có lịch sử: nói rõ đang mượn gì, và bắt ops xác nhận MỨC trước khi engine
          chạy. Panel này chỉ hiện khi thật sự tay trắng, brand có dữ liệu thì không bao giờ thấy. */}
      {editable && coldStart && (
        <div className="bg-sky-950/30 border border-sky-900/60 rounded-2xl p-3 space-y-2">
          <p className="text-xs text-sky-200 font-bold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> {brand?.name ?? "Brand"} chưa có ca đối soát nào — engine chưa có lịch sử riêng
          </p>
          <p className="text-2xs text-[var(--text-muted)] leading-relaxed">
            Có thể tham khảo <b>phân bổ</b> lịch sử toàn agency: khung giờ/thứ nào hiệu quả hơn, hệ số D-Day · lễ · khuyến mãi,
            lợi suất giảm dần khi live nhiều ca trong ngày.
            Riêng <b>mức {platformText("GMV/giờ", platform)}</b> phải tự nhập, vì mỗi brand khác ngành hàng, giá và tệp khách.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-2xs font-bold text-[var(--text-muted)]">{platformText("GMV/giờ", platform)} kỳ vọng</label>
            <input
              type="number" min="0" step="1000000"
              value={levelOverride || ""}
              placeholder={autoLevel > 0 ? `${Math.round(autoLevel).toLocaleString("vi-VN")} (app tự tính)` : "nhập số"}
              onChange={(e) => setLevelOverride(Number(e.target.value) || 0)}
              className="w-44 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1.5 text-xs font-mono text-[var(--text)]"
            />
            <span className="text-2xs text-[var(--text-faint)]">
              {borrowLevel > 0
                ? <>đang dùng <b className="text-sky-300">{fmtVndFull(borrowLevel)}/giờ</b> {borrowLevelSource}</>
                : <span className="text-amber-300">Chưa có mức — nhập {platformText("Target GMV", platform)} tháng + giờ cần xếp ở Tham số, hoặc nhập thẳng vào đây.</span>}
            </span>
            {levelOverride > 0 && (
              <button onClick={() => setLevelOverride(0)} className="text-2xs font-bold text-[var(--text-muted)] underline">về mức app tự tính</button>
            )}
          </div>
          {borrowLevel > 0 && !borrowedHistory && (
            <p className="text-2xs text-rose-300">Cả agency chưa có ca đối soát nào — dùng quy tắc lặp hoặc vẽ tay.</p>
          )}
          {borrowedHistory && (
            <p className="text-2xs text-[var(--text-faint)]">
              Tham khảo từ {borrowedHistory.borrowedFrom!.brands} brand · {borrowedHistory.borrowedFrom!.sessions} ca · {borrowedHistory.borrowedFrom!.months} tháng.
              Bấm "Gợi ý phân bổ". Số {platformText("GMV", platform)} đều tỷ lệ thuận với mức trên, và độ tin cậy luôn hiện là <b>thấp</b>.
            </p>
          )}
        </div>
      )}

      {targetGap && targetGap.pct > engineParams.targetGapWarnPct && (
        <div className="bg-amber-950/40 border border-amber-800/60 rounded-2xl p-3 flex flex-wrap items-center gap-3 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="flex-1 min-w-[240px] space-y-0.5">
            <p>
              <b>Lưới này dự báo {fmtVndShort(targetGap.forecast)}, thiếu {fmtVndShort(targetGap.gap)} ({Math.round(targetGap.pct * 100)}%) so với target {fmtVndShort(targetTotal)}</b>
              {" "}— target/ca đang cao hơn dự báo ×{fmtFixed((targetTotal / Math.max(1, targetGap.forecast)), 2)}.
            </p>
            <p className="text-amber-300/90">
              {targetGap.fill
                ? `Bù: thêm ~${fmtH(targetGap.extraHours)}h (${targetGap.extraSlots.length} ca) → ${targetGap.extraSlots.slice(0, 6).map((sl) => `${Number(sl.date.slice(8, 10))}/${Number(sl.date.slice(5, 7))} ${sl.startTime}–${sl.endTime}`).join(", ")}${targetGap.extraSlots.length > 6 ? ` +${targetGap.extraSlots.length - 6} ca` : ""}.${costLine(targetGap.extraHours, sumOf(forecastsFor(targetGap.extraSlots)))}`
                : "Xếp kín mọi khung giờ vẫn chưa đạt target — cần tăng CVR/AOV hoặc đổi target."}
            </p>
          </div>
          {targetGap.fill && (
            <button onClick={() => { const r = targetGap.fill!; setSuggestion({ history: engineHistory, result: r }); applySuggestion(drafts, r); setMsg(`Đã bù ${targetGap.extraSlots.length} ca · ${fmtH(targetGap.extraHours)}h theo target.`); }} className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/60 text-xs font-bold text-amber-200 hover:bg-amber-500/30 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Bù giờ theo gợi ý
            </button>
          )}
        </div>
      )}
      {targetGap && targetGap.pct < -engineParams.targetGapWarnPct && (
        <p className="text-2xs text-emerald-400 px-1">Lưới này dự báo {fmtVndShort(targetGap.forecast)} — vượt target {Math.round(-targetGap.pct * 100)}%; target/ca đang thấp hơn dự báo.</p>
      )}

      {suggestion && (
        <SuggestionPanel month={month} platform={platform} history={suggestion.history} result={suggestion.result} committedHours={planHours} targetTotal={targetTotal} compare={compare} current={strategy} onPick={(k) => { setStrategy(k); if (compare) { setSuggestion({ history: suggestion.history, result: compare[k] }); applySuggestion(drafts.filter((d) => d.id || d.slotId), compare[k]); } }} />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-2xs text-[var(--text-faint)]">
        {locked ? (
          <>
            {forecaster?.slotBand ? (
              <span title="Một ca chỉ ~20 đơn nên riêng biến động ngẫu nhiên đã lệch ±16%. Khoảng = p10–p90 thực tế ÷ kỳ vọng ca của kênh 3 tháng gần nhất.">
                ca: <span className="text-rose-400">■</span> dưới khoảng bình thường ({Math.round(forecaster.slotBand.lo * 100)}% target) · chữ thường = trong khoảng · <span className="text-emerald-400">■</span> trên khoảng ({Math.round(forecaster.slotBand.hi * 100)}%)
              </span>
            ) : (
              <>
                <span><span className="text-emerald-400">■</span> đạt target ca</span>
                <span><span className="text-rose-400">■</span> dưới target</span>
              </>
            )}
            <span><span className="text-amber-400">chưa số liệu</span> = qua giờ chưa có số liệu</span>
            <span><span className="text-sky-300">┅</span> tăng cường / ngoài kế hoạch — không tính vào target tháng</span>
          </>
        ) : (
          <span>Bấm một ca để sửa giờ / target / bỏ ca</span>
        )}
        <span><span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" /> đã chốt người</span>
        {boostInfo && boostInfo.pending > 0 && <span className="text-amber-300">{boostInfo.pending} ca tăng cường đang chờ target (engine chưa có dự báo cho ca này)</span>}
      </div>

      {locked && monthRR && monthRR.buckets.some((b) => b.targetToDate > 0) && (
        // Đạt/hụt theo CỤM (07/11): ca lẻ dao động ±16% vì may rủi, cả đợt mới là tín hiệu thật — vd CROCS 1–5/11: 12/14 ca "hụt"
        // nhưng chỉ 4 ca dưới khoảng bình thường, còn cả đợt Daily đạt 77%.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs tabular-nums" data-testid="bucket-strip">
          <span className="text-[var(--text-faint)]">Theo đợt tới nay:</span>
          {monthRR.buckets.filter((b) => b.status !== "none").map((b) => (
            <span key={b.bucket} className="text-[var(--text-muted)]">
              {campNames(BUCKET_LABEL, month, platform)[b.bucket]}{" "}
              {b.runRate !== null ? (
                <><b className={b.runRate >= 1 ? "text-emerald-400" : b.runRate >= 0.85 ? "text-amber-400" : "text-rose-400"}>{Math.round(b.runRate * 100)}%</b> <span className="text-[var(--text-faint)]">{fmtVndShort(b.actual)}/{fmtVndShort(b.targetToDate)}</span></>
              ) : (
                <span className="text-[var(--text-faint)]">chưa tới</span>
              )}
            </span>
          ))}
        </div>
      )}

      <PlanMonthGrid
        cells={cells}
        draftsByDay={draftsByDay}
        extrasByDay={extrasByDay}
        campRanges={campRanges}
        platform={platform}
        today={today}
        locked={locked}
        loading={loading}
        maxSlotsPerDay={settings.maxSlotsPerDay}
        blackoutDates={settings.blackoutDates}
        outcomeOf={outcomeOf}
        slotBand={locked ? forecaster?.slotBand ?? null : null}
        clashOf={(key) => crossBrand.clashes.find((c) => c.key === key)?.roomTakenBy}
        labelOf={(day) => {
          const ev = eventByDate.get(day);
          const sch = brandSchemes.find((r) => day >= r.start && day <= r.end);
          return ev || sch ? [ev?.label, sch ? `Khuyến mãi: ${sch.label}` : ""].filter(Boolean).join(" · ") : undefined;
        }}
        isStaffed={isStaffed}
        timeLocked={(d) => !editable || isPastFrozen(d) || (isStaffed(d) && !onUpdateSession)}
        onMoveStaffed={onUpdateSession ? moveStaffed : undefined}
        targetLockReason={(d) => (isPastFrozen(d) ? "Ca ngày đã qua giữ target như lúc chốt." : locked && !!d.id && !canRetarget ? "Kế hoạch đã chốt: chỉ ceo/admin đổi target ca (có nhật ký)." : undefined)}
        onUpdate={update}
        onRemove={(key) => void remove(key)}
        onAdd={addForDay}
        onToggleBlackout={(day) => void toggleBlackout(day)}
      />

      {locked && (unsynced > 0 || dirty) && (
        <p className="text-2xs text-amber-300 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Kế hoạch đã chốt nhưng lưới có thay đổi chưa đồng bộ ra ca ({unsynced} ca chưa mở{dirty ? ", có sửa chưa lưu" : ""}) — bấm "Chốt lại (đồng bộ ca)".</p>
      )}
    </div>
  );
}

// ⓘ của màn này: trước 13/11 chỉ là `title=` (rê chuột) — trên điện thoại không mở được. Nay dùng chung `InfoDot`
// (bấm mở, Esc đóng) như đầu trang và tiêu đề khối.
const Info = ({ text, of }: { text: React.ReactNode; of?: string }) => (
  <InfoDot label={of ? `${of} — số này tính thế nào` : "Số này tính thế nào"}>{text}</InfoDot>
);
const FIELD = "w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg p-2 text-[var(--text)] font-mono disabled:opacity-60";

const BUCKET_LABEL: Record<string, string> = { daily: "Daily", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" };
const CONF_LABEL: Record<SuggestResult["confidence"], string> = { none: "không có lịch sử", low: "thấp", medium: "vừa", high: "cao" };

// Lớp 4 — giải thích gợi ý: lịch sử dùng, hệ số học được, ô giờ mạnh/yếu, đường cong biên, khả thi target.
function SuggestionPanel({ month, platform, history: h, result: r, committedHours, targetTotal, compare, current, onPick }: { month: string; platform: ReportPlatform; history: HistorySummary; result: SuggestResult; committedHours: number; targetTotal: number; compare: Record<SuggestStrategy, SuggestResult> | null; current: SuggestStrategy; onPick: (k: SuggestStrategy) => void }) {
  // Ô engine chấm điểm thật: khung 2 giờ gộp mọi thứ (06/11 — không xếp theo thứ trong tuần).
  const dailyCells = (h.dailyBlockCells ?? []).length > 0 ? h.dailyBlockCells : (h.blockCells ?? []);
  // Khung ít ca (< RELIABLE_BLOCK_MIN_CA) để riêng "chưa đủ tin cậy" — không xếp hạng chung với khung đã live nhiều (06/11, user).
  const reliable = dailyCells.filter((c) => c.n >= RELIABLE_BLOCK_MIN_CA);
  const thin = dailyCells.filter((c) => c.n > 0 && c.n < RELIABLE_BLOCK_MIN_CA).sort((a, b) => a.block - b.block);
  const top = reliable.slice(0, 6);
  const weak = reliable.filter((c) => c.tag === "weak").slice(-4);
  const curve = r.marginal.filter((_, i, arr) => i === arr.length - 1 || i % Math.max(1, Math.floor(arr.length / 5)) === 0);
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2"><Sparkles className="w-4 h-4 text-[var(--accent-text)]" /> Vì sao gợi ý như vậy</h3>
        {/* Đ12: với lịch sử MƯỢN, `h.sessions` là số ca của TOÀN AGENCY. Ghi nguyên câu cũ ở đây sẽ
            thành "228 ca đối soát" cho một brand đang có 0 ca — đúng kiểu nói dối mà cả phương án
            "mượn hình dạng" sinh ra để tránh. Nên tách hẳn hai câu. */}
        {h.borrowedFrom ? (
          <span className="text-sky-300">
            Độ tin cậy: <b>{CONF_LABEL[r.confidence]}</b> · <b>lịch sử MƯỢN</b> của {h.borrowedFrom.brands} brand khác
            ({h.borrowedFrom.sessions} ca / {h.borrowedFrom.months} tháng) · mức {fmtVndShort(h.brandGmvPerHour)}/giờ {h.borrowedFrom.levelSource}
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">Độ tin cậy: <b className="text-[var(--text)]">{CONF_LABEL[r.confidence]}</b> · {h.sessions} ca đối soát / {h.months} tháng{h.firstDate ? ` (${h.firstDate} → ${h.lastDate})` : ""} · {platformText("GMV/giờ", platform)} trung bình {fmtVndShort(h.brandGmvPerHour)}</span>
        )}
      </div>
      {r.notes.map((n, i) => <p key={i} className="text-2xs text-amber-300">{n}</p>)}
      {compare && (
        <div className="overflow-x-auto">
          <table className="w-full text-2xs">
            <thead><tr className="text-2xs font-semibold text-[var(--text-faint)]"><th className="text-left py-1 pr-3">Phương án</th><th className="text-right py-1 pr-3">Ca</th><th className="text-right py-1 pr-3">Ngày</th><th className="text-right py-1 pr-3">Giờ</th><th className="text-right py-1 pr-3">Dự báo</th><th className="py-1"></th></tr></thead>
            <tbody>
              {(Object.keys(STRATEGY_LABEL) as SuggestStrategy[]).map((k) => {
                const x = compare[k];
                const days = new Set(x.slots.map((sl) => sl.date)).size;
                return (
                  <tr key={k} className={`border-t border-[var(--border)] ${k === current ? "bg-[var(--surface-elevated)]/60" : ""}`}>
                    <td className="py-1 pr-3 font-bold text-[var(--text)]">{STRATEGY_LABEL[k]}<span className="font-normal text-[var(--text-faint)]"> · {k === "max" ? `${platformText("GMV", platform)} cao nhất` : k === "balanced" ? "rải đều, ≤ 2 ca/ngày, giờ neo cố định" : "ca dài hơn, ít ngày"}</span></td>
                    <td className="py-1 pr-3 text-right text-[var(--text)]">{x.slots.length}</td>
                    <td className="py-1 pr-3 text-right text-[var(--text)]">{days}</td>
                    <td className="py-1 pr-3 text-right text-[var(--text)]">{fmtH(x.totalHours)}h</td>
                    <td className="py-1 pr-3 text-right font-bold text-[var(--text)]">{fmtVndShort(x.forecastGmv)}</td>
                    <td className="py-1 text-right">{k === current ? <span className="text-2xs text-emerald-400 font-bold">đang dùng</span> : <button onClick={() => onPick(k)} className="text-2xs font-bold text-[var(--accent-text)]">Dùng</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(h.eventLearned.holiday || h.eventLearned.event || h.eventLearned.mega_sale || h.schemeLearned) && (
        <p className="text-2xs text-[var(--text-faint)]">
          Học được từ lịch sử: {h.eventLearned.holiday ? `ngày lễ ×${fmtFixed(h.eventMultipliers.holiday, 2)} · ` : ""}{h.eventLearned.mega_sale ? `mega sale ×${fmtFixed(h.eventMultipliers.mega_sale, 2)} · ` : ""}{h.eventLearned.event ? `sự kiện ×${fmtFixed(h.eventMultipliers.event, 2)} · ` : ""}{h.schemeLearned ? `ngày có khuyến mãi ×${fmtFixed(h.schemeMultiplier, 2)}` : ""}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <p className="font-bold text-[var(--text-muted)] mb-1">Khung giờ mạnh nhất ngày Daily (khối 2h)</p>
          {top.map((c) => (
            <div key={`${c.weekday}-${c.block}`} className="flex justify-between gap-2"><span className="text-[var(--text)]">{c.block * 2}–{c.block * 2 + 2}h <span className="text-[var(--text-faint)]">({c.n} ca)</span></span><b className={c.tag === "strong" ? "text-emerald-400" : "text-[var(--text)]"}>{fmtVndShort(c.gmvPerHour)}/h</b></div>
          ))}
          {weak.length > 0 && <p className="mt-1 text-2xs text-[var(--text-faint)]">Yếu: {weak.map((c) => `${c.block * 2}–${c.block * 2 + 2}h`).join(", ")}</p>}
          {thin.length > 0 && <p className="mt-1 text-2xs text-amber-300">Chưa đủ tin cậy (dưới {RELIABLE_BLOCK_MIN_CA} ca): {thin.map((c) => `${c.block * 2}–${c.block * 2 + 2}h (${c.n} ca)`).join(", ")} — engine coi là hơi kém hơn khung đã live nhiều.</p>}
        </div>
        <div>
          <p className="font-bold text-[var(--text-muted)] mb-1">Hệ số học từ lịch sử</p>
          {(["dday", "midmonth", "payday"] as const).map((b) => (
            <div key={b} className="flex justify-between gap-2"><span className="text-[var(--text)]">{campNames(BUCKET_LABEL, month, platform)[b]}</span><b className="text-[var(--text)]">×{fmtFixed(h.campMultipliers[b], 2)} <span className="text-2xs font-normal text-[var(--text-faint)]">{h.campLearned[b] ? "học được" : "mặc định"}</span></b></div>
          ))}
          <div className="flex justify-between gap-2 mt-1"><span className="text-[var(--text)]">Giờ/ngày lịch sử</span><b className="text-[var(--text)]">{(["daily", "dday", "midmonth", "payday"] as const).map((b) => h.campHoursLearned[b] ? `${b === "daily" ? "thường" : BUCKET_LABEL[b]} ${fmtFixed(h.campHoursPerDay[b], 1)}h` : "").filter(Boolean).join(" · ") || "chưa học được"}</b></div>
          <div className="flex justify-between gap-2 mt-1"><span className="text-[var(--text)]">Ca thứ 2/3 trong ngày</span><b className="text-[var(--text)]">×{fmtFixed(h.diminishing[1], 2)} / ×{fmtFixed(h.diminishing[2], 2)}</b></div>
        </div>
        <div>
          <p className="font-bold text-[var(--text-muted)] mb-1">Đường cong biên (giờ luỹ kế → {platformText("GMV", platform)} dự báo)</p>
          {curve.map((p) => (
            <div key={p.hours} className="flex justify-between gap-2"><span className="text-[var(--text)]">{fmtH(p.hours)}h</span><b className="text-[var(--text)]">{fmtVndShort(p.gmv)}</b></div>
          ))}
          <p className="mt-1 text-2xs text-[var(--text-faint)]">
            {committedHours > 0 ? `Cam kết ${fmtH(committedHours)}h → dự báo ${fmtVndShort(r.forecastGmv)}` : ""}
            {targetTotal > 0 ? ` · target ${fmtVndShort(targetTotal)}${r.hoursToHitTarget !== null ? ` cần ~${Math.ceil(r.hoursToHitTarget)}h` : " (không đạt được trong khung giờ hiện có)"}` : ""}
          </p>
        </div>
      </div>
    </div>
  );
}

