import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { LiveSession } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { errorMessage } from "../../lib/errorMessage";
import { normalizeSkuName } from "../../lib/dataraw/monthlyProductSlice";
import { fetchTimelineNotes, saveTimelineNote } from "../../lib/db/timelineNotes";
import { profileOf } from "../../lib/platforms/profiles";
import { platformOf } from "../../lib/reportPlatform";
import { todayVn } from "../../lib/performance/brandCommitment";
import { shiftMonth } from "../../lib/performance/teamReview";
import { addDays } from "../../lib/dateUtils";
import { monthEndIso } from "../../lib/refundStatus";
import { asLiveBasis, between, buildFindings, buildStages, campBars, changePoints, compareAround, headline, isLiveOnly, markBigOrders, mean } from "../../lib/timeline/build";
import { dm, mil, vn } from "../../lib/timeline/dates";
import { loadCreatorLivesMonth, loadTimeline, type TimelineData } from "../../lib/timeline/load";
import type { NumLane, SourceSpec, TimelineSpec } from "../../lib/timeline/spec";
import { platformFindings } from "../../lib/timeline/platform";
import { pickBars } from "../../lib/timeline/promos";
import { liveDays } from "../../lib/timeline/sessions";
import { productStocks, stockBars, stockCoverage } from "../../lib/timeline/stock";
import type { CreatorDayLive, LaneKey, TimelineBar, TimelineDay } from "../../lib/timeline/types";
import { orderDayRows } from "../../lib/timeline/orderDays";
import { shopeeOrderDayRows } from "../../lib/timeline/orderDaysShopee";
import { AnalyticsInvestigatorDrawer } from "./timeline/AnalyticsInvestigatorDrawer";
import { DayXRayPanel } from "./timeline/DayXRayPanel";
import { LivestreamSection } from "./timeline/LivestreamSection";
import { OrderDaysGrid } from "./timeline/OrderDaysGrid";
import { SmartOverviewPanel } from "./timeline/SmartOverviewPanel";
import { barColor, LANES, TimelineChart, type LaneNote, type Pick } from "./timeline/TimelineChart";
import {
  buildCreatorMatrix,
  buildDayTypeMixCheck,
  buildDayXRay,
  buildDiagnosticEvidence,
  buildHalfMonthCompare,
  buildHostSlotCheck,
  buildLiveFunnelCheck,
  buildLivestreamAnalysis,
  buildSkuDropCheck,
  buildStockPlan,
  buildSubsidyPriceCheck,
  buildVariantOosAndRestocks
} from "../../lib/timeline/diagnostics";
import {
  alignPrevDays,
  buildImpactCards,
  buildOverviewSummary,
  buildSuggestedQuestions,
  buildWeekBuckets,
  filterSmartTimeline
} from "../../lib/timeline/overview";
import { isCampDay } from "../../lib/report/monthChanges";
import { bookOf } from "../../lib/orders/load";
import { mergeBooks } from "../../lib/orders/orderView";
import { ANALYTICS_TABS, parseAnalyticsTab, withAnalyticsTab, type AnalyticsTab } from "../../lib/routes";
import { orderHeadline, orderKpis, OrderPanels, orderSpan } from "./orders/OrderPanels";
import { mergeTraffic } from "../../lib/traffic/trafficBook";
import { trafficHeadline, trafficKpis, TrafficPanels, trafficSpan } from "./traffic/TrafficPanels";
import { customerHeadline, customerKpis, CustomerMonths, CustomerPanels, customerSpan } from "./customers/CustomerPanels";
import { DemoKpis } from "./report/DemoBlocks";
import "./report/demo.css";
import "./timeline/timeline.css";

// Analytics (tên cũ Toàn Cảnh Tháng, 26/12/2026): GMV và mọi thứ thay đổi trên cùng một trục ngày, để đọc "cái gì đổi thì GMV đổi ra sao".
// Bốn tab (27/12): Toàn cảnh = biểu đồ theo ngày; Đơn hàng = khách đặt giờ nào, trả bao nhiêu, vì sao hủy; Nguồn khách = khách vào
// thẻ sản phẩm từ đâu. Khách hàng = khách mới, khách quen, cái gì kéo họ vào. Nạp một lần cho cả bốn.
// Chỉ ceo/admin/operations (có Ads, tồn kho, ghi chú nội bộ). Dữ liệu do skill cap-nhat-so-lieu-thang tải lên Dữ Liệu Gốc.

interface Props {
  brandId: string;
  brandName: string;
  platform: "TikTok" | "Shopee";
  sessions: LiveSession[];
  onOpenDataRaw: () => void;
}

const MAX_BARS: Partial<Record<LaneKey, number>> = { price: 5, voucher: 5, combo: 3, gift: 5, flash: 4, platform: 6 };
const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const numText = (l: NumLane, v: number): string => (l.unit === "pct" ? `${vn(v, v < 1 ? 2 : v < 10 ? 1 : 0)}%` : l.unit === "count" ? vn(v) : mil(v));

/** File thiếu thì báo ở đúng tab dùng nó. */
const feeds = (s: SourceSpec, tab: AnalyticsTab): boolean => (s.tabs ?? ["overview"]).includes(tab);
const gone = (s: SourceSpec, month: string, today: string): boolean => !!s.keepDays && monthEndIso(month) < addDays(today, -s.keepDays);
/** "Total GMV, khuyến mãi (tháng 12)": nguồn nào chưa có file ở tháng nào. */
function missingText(sources: SourceSpec[], data: TimelineData, today: string): string {
  const by = new Map<string, string[]>();
  for (const s of sources) {
    if (data.sources[s.key]?.error) continue;
    const ms = (data.sources[s.key]?.months ?? []).filter((m) => !m.until && !gone(s, m.month, today)).map((m) => +m.month.slice(5));
    if (ms.length) by.set(ms.join(", "), [...(by.get(ms.join(", ")) ?? []), s.short]);
  }
  return [...by].map(([ms, names]) => `${names.join(", ")} (tháng ${ms})`).join("; ");
}

const Li: React.FC<{ color: string; children: string }> = ({ color, children }) => (
  <div className="tl-li"><i style={{ background: color }} /><span title={children}>{children}</span></div>
);
const Items: React.FC<{ items: { color: string; text: string }[]; empty: string; max?: number }> = ({ items, empty, max = 4 }) =>
  items.length === 0 ? <span className="text-xs text-[var(--text-muted)]">{empty}</span> : (
    <>
      {items.slice(0, max).map((x, i) => <Li key={i} color={x.color}>{x.text}</Li>)}
      {items.length > max && <div className="text-xs text-[var(--text-muted)]">và {items.length - max} mục khác</div>}
    </>
  );

type Sel = { title: string; sub: string; start: string; end: string; color: string; bar?: TimelineBar; point?: boolean };

export const MonthTimeline: React.FC<Props> = ({ brandId, brandName, platform, sessions, onOpenDataRaw }) => {
  const today = todayVn();
  const spec = profileOf(platform).monthTimeline;
  const thisMonth = today.slice(0, 7);
  // Đầu tháng thì tháng vừa xong mới là tháng cần đọc.
  const [month, setMonth] = useState(+today.slice(8) <= 10 ? shiftMonth(thisMonth, -1) : thisMonth);
  const [wide, setWide] = useState(false);
  const [tab, setTab] = useState<AnalyticsTab>(() => parseAnalyticsTab(window.location.search));
  useEffect(() => {
    const write = (t: AnalyticsTab | null) => window.history.replaceState(null, "", window.location.pathname + withAnalyticsTab(window.location.search, t));
    write(tab);
    return () => write(null);
  }, [tab]);
  const months = useMemo(() => (wide ? [shiftMonth(thisMonth, -2), shiftMonth(thisMonth, -1), thisMonth] : [month]), [wide, month, thisMonth]);
  const loadKey = `${brandId}|${platform}|${months.join(",")}`;
  const [loaded, setLoaded] = useState<{ key: string; data: TimelineData | null; notes: Record<string, string>; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadTimeline(spec.loader, brandId, months), fetchTimelineNotes(brandId, platform, months).catch(() => ({}))])
      .then(([data, notes]) => alive && setLoaded({ key: loadKey, data, notes, error: null }))
      .catch((e) => alive && setLoaded({ key: loadKey, data: null, notes: {}, error: errorMessage(e, "Không đọc được số liệu") }));
    return () => { alive = false; };
  }, [brandId, platform, spec, months, loadKey]);
  const ready = loaded?.key === loadKey ? loaded : null;
  const data = ready?.data ?? null;
  const notes = ready?.notes;

  const view = useMemo(() => {
    if (!data || !notes) return null;
    const start = data.days[0].date, monthLast = data.days[data.days.length - 1].date;
    // Tháng đang chạy: vẽ tới hôm qua, không để nửa biểu đồ trống như thể không bán được.
    const yesterday = addDays(today, -1);
    const end = monthLast > yesterday && yesterday > start ? yesterday : monthLast;
    const live = liveDays(sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform), start, end);
    const raw: TimelineDay[] = data.days.filter((d) => d.date <= end).map((d) => {
      const l = live.get(d.date);
      return { ...d, hours: l?.hours ?? 0, zeroHours: l?.zeroHours ?? 0, liveGmv: l ? l.liveGmv : null };
    });
    const camps = campBars(start, end, platform, (d) => data.camps[d.slice(0, 7)]);
    const products = productStocks(data.stock, brandName);
    const stock = stockBars(products, data.sellers, wide ? 10 : 8, normalizeSkuName);
    const lanes: Partial<Record<LaneKey, LaneNote>> = { camp: { empty: "Không có đợt nào" } };
    const shown: TimelineBar[] = [...camps];
    // Shopee: khung Flash Sale nằm trong file campaign sàn. TikTok: nằm trong file khuyến mãi.
    const fileOf = (k: LaneKey) => (k === "platform" || (k === "flash" && spec.numLanes.some((n) => n.key === "flash")) ? "campaign" : k === "voucher" && data.sources.voucher ? "voucher" : "promo");
    const noFile = (k: LaneKey) => (data.sources[fileOf(k)]?.months ?? []).every((m) => !m.until);
    for (const l of LANES) {
      const max = MAX_BARS[l.key];
      if (!max) continue;
      const all = [...data.promos.bars, ...data.platform].filter((b) => b.lane === l.key && b.start <= end && b.end >= start);
      const p = pickBars(all, max);
      shown.push(...p.shown);
      lanes[l.key] = { sub: p.hidden.length ? `+${p.hidden.length} loại khác` : undefined, empty: noFile(l.key) ? "Chưa có file" : l.key === "platform" ? "Không đăng ký campaign nào" : l.key === "flash" ? "Không có khung nào" : "Không chương trình nào có đơn" };
    }
    const cov = stockCoverage(data.stock);
    // Sàn không có lịch sử kho thì không vẽ làn Hàng.
    if (spec.sources.some((s) => s.key === "stock")) lanes.stock = { sub: cov ? `từ ${dm(cov.start)}` : undefined, empty: cov ? "Không có sản phẩm nào hết hàng" : "Chưa có file tồn kho" };
    shown.push(...stock);
    const noteBars = Object.entries(notes).filter(([d]) => d >= start && d <= end).sort().map(([d, text]): TimelineBar => ({ id: `n${d}`, lane: "note", name: text, start: d, end: d, orders: null, gmv: null }));
    if (noteBars.length) { lanes.note = { empty: "" }; shown.push(...noteBars); }
    const liveOnly = isLiveOnly(raw), days = markBigOrders(raw), basis = liveOnly ? asLiveBasis(days) : days;
    // Ghép giờ live cho tháng liền trước để so sánh hiệu suất live (GMV/giờ).
    let prevDays: TimelineDay[] = [];
    if (data.daysBefore.length) {
      const pStart = data.daysBefore[0].date, pEnd = data.daysBefore[data.daysBefore.length - 1].date;
      const pLive = liveDays(sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform), pStart, pEnd);
      prevDays = markBigOrders(data.daysBefore.map((d) => {
        const l = pLive.get(d.date);
        return { ...d, hours: l?.hours ?? 0, zeroHours: l?.zeroHours ?? 0, liveGmv: l ? l.liveGmv : null };
      }));
    }
    const stages = buildStages(basis, camps);
    const nums = spec.numLanes.filter((l) => (l.key === "flash" ? days.some((d) => d.flash) || !shown.some((b) => b.lane === "flash") : !l.optional || days.some((d) => d[l.key] != null)));
    const read = buildFindings(basis, shown, stages, { liveOnly, nums, spec, gifts: data.gifts, noPromo: new Set((data.sources.promo?.months ?? []).filter((m) => !m.until).map((m) => m.month)) });
    const extra = platformFindings(days, data.platform, shown.filter((b) => b.lane === "flash"), spec.words.gmv === "GMV" ? "GMV" : spec.words.gmv.toLowerCase(), data.pending);
    const at = Math.min(3, read.length);
    return { days, prevDays, products, basis, liveOnly, nums, bars: shown, lanes, stages, points: changePoints(basis, shown), findings: [...read.slice(0, at), ...extra, ...read.slice(at)], title: headline(basis, stages, liveOnly, spec.words) };
  }, [data, notes, sessions, brandId, brandName, platform, spec, wide, today]);

  // Đơn hàng: khách đặt giờ nào, kênh nào, trả bao nhiêu, vì sao hủy. Phí sàn chỉ hiện ở màn này.
  const orders = useMemo(() => {
    if (!data) return null;
    const mine = sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform);
    const cur = mergeBooks(data.orders.map((f) => bookOf(f, mine)));
    return cur && { cur, prev: data.ordersBefore && bookOf(data.ordersBefore, mine) };
  }, [data, sessions, brandId, platform]);
  const traffic = useMemo(() => { const cur = data && mergeTraffic(data.traffic); return cur && { cur, prev: data.trafficBefore }; }, [data]);
  const who = useMemo(() => data?.customers ?? [], [data]), lastWho = who[who.length - 1];
  const isCamp = useCallback((d: string) => isCampDay(d, platform, data?.camps[d.slice(0, 7)] ?? null), [data, platform]);

  // Hai cách xem của tab Toàn cảnh: biểu đồ (Tập trung GMV / Đầy đủ), hoặc bảng đơn từng ngày (28/12/2026).
  const [byOrder, setByOrder] = useState(false);
  const [focused, setFocused] = useState(true);
  const [selectedWeekId, setSelectedWeekId] = useState<string | null>(null);
  const grid = byOrder && !!spec.orderDays;
  const orderRows = useMemo(() => (!grid || !data || !view ? [] : data.dayFiles ? shopeeOrderDayRows({ days: view.days, orders: data.orders, files: data.dayFiles }) : orderDayRows({ days: view.days, orders: data.orders, promos: data.promoDays, ads: data.adsDays, handles: sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform).map((s) => s.shopTikTokHandle) })), [grid, data, view, sessions, brandId, platform]);
  const gridDates = useMemo(() => view?.days.map((d) => d.date) ?? [], [view]);

  const weeks = useMemo(() => (view && !wide ? buildWeekBuckets(view.days, spec, isCamp) : []), [view, wide, spec, isCamp]);
  const activeWeekIdx = useMemo(() => (selectedWeekId ? weeks.findIndex((w) => w.id === selectedWeekId) : -1), [weeks, selectedWeekId]);
  const smart = useMemo(() => {
    if (!view || !data) return null;
    const isWholeMonth = activeWeekIdx < 0;
    let activeDays = view.days;
    let prevDays: TimelineDay[] = [];
    let compareLabel: string | null = null;
    if (!isWholeMonth) {
      const wk = weeks[activeWeekIdx];
      activeDays = between(view.days, wk.start, wk.end);
      if (activeWeekIdx > 0) {
        const pw = weeks[activeWeekIdx - 1];
        prevDays = between(view.days, pw.start, pw.end);
        compareLabel = `so với ${pw.label.toLowerCase()} (${pw.rangeLabel})`;
      } else if (view.prevDays.length) {
        prevDays = view.prevDays.slice(-wk.days);
        compareLabel = `so với cuối tháng ${+view.prevDays[0].date.slice(5, 7)}`;
      }
    } else if (!wide && view.prevDays.length) {
      prevDays = alignPrevDays(view.days, view.prevDays);
      const pm = +view.prevDays[0].date.slice(5, 7);
      const knownCur = view.days.filter((d) => d.gmv != null).length;
      compareLabel = prevDays.length < view.prevDays.length ? `so với ${knownCur} ngày đầu tháng ${pm}` : `so với tháng ${pm}`;
    }
    const summary = buildOverviewSummary({
      days: activeDays,
      prevDays,
      compareLabel,
      spec,
      isCamp,
      monthLastDate: !wide && isWholeMonth ? monthEndIso(month) : undefined,
      target: data.planTarget,
      orders,
      gifts: data.gifts,
      isWholeMonth: isWholeMonth && !wide
    });
    const activeBars = isWholeMonth ? view.bars : view.bars.filter((b) => b.end >= activeDays[0].date && b.start <= activeDays[activeDays.length - 1].date);
    const activeFindings = isWholeMonth ? view.findings : view.findings.filter((f) => f.end >= activeDays[0].date && f.start <= activeDays[activeDays.length - 1].date);
    const brandPlatformSessions = sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform);
    const shopHandles = brandPlatformSessions.map((s) => s.shopTikTokHandle);
    const curStart = activeDays[0]?.date ?? "", curEnd = activeDays[activeDays.length - 1]?.date ?? "";
    const prevStart = prevDays[0]?.date ?? "", prevEnd = prevDays[prevDays.length - 1]?.date ?? "";
    const curSess = curStart ? brandPlatformSessions.filter((s) => s.date >= curStart && s.date <= curEnd) : [];
    const prevSess = prevStart ? brandPlatformSessions.filter((s) => s.date >= prevStart && s.date <= prevEnd) : [];

    // Chạy kiểm chứng giả thuyết ngầm — chỉ nổi lên thành thẻ chẩn đoán khi brand này thực sự có triệu chứng đó.
    const creatorMatrix = buildCreatorMatrix(activeDays, isCamp, spec);
    const halfMonth = isWholeMonth && !wide ? buildHalfMonthCompare(view.days, view.bars, spec) : null;
    const { rows: variantOos, restocksByDate } = buildVariantOosAndRestocks(view.products);
    const liveFunnel = buildLiveFunnelCheck(curSess, prevSess);
    const hostSlot = buildHostSlotCheck(curSess, prevSess);
    const subsidyPrice = buildSubsidyPriceCheck(activeDays, prevDays);
    const skuDrops = isWholeMonth && !wide ? buildSkuDropCheck(data.topSkus, data.topSkusBefore, view.products) : [];
    const dayTypeMix = buildDayTypeMixCheck(activeDays, prevDays, isCamp);

    const { drivers, leaks } = buildImpactCards({
      days: activeDays,
      bars: activeBars,
      stages: view.stages,
      findings: activeFindings,
      summary,
      spec,
      stockProducts: view.products,
      skuPrices: data.skuPrices,
      orders,
      orderFiles: data.orders,
      orderFileBefore: data.ordersBefore,
      shopHandles,
      traffic,
      customers: who.length === 1 ? { cur: lastWho, prev: data.customersBefore } : null,
      creatorMatrix,
      halfMonth,
      variantOos,
      liveFunnel,
      hostSlot,
      subsidyPrice,
      skuDrops,
      dayTypeMix,
      isWholeMonth: isWholeMonth && !wide
    });
    const filtered = filterSmartTimeline({ days: view.days, bars: view.bars, lanes: view.lanes, nums: view.nums, focused });
    const defaultBrandTarget = data.planTarget?.liveTargetGmv || summary.channelBridge.find((c) => c.key === "live")?.cur || 0;
    const defaultOtherTarget = Math.max(0, (data.planTarget?.shopTargetGmv || summary.totalGmv) - defaultBrandTarget);
    const stockPlan = buildStockPlan({
      topSkus: data.topSkus,
      stockProducts: view.products,
      brandTargetGmv: defaultBrandTarget,
      otherTargetGmv: defaultOtherTarget
    });
    const liveAnalysis = buildLivestreamAnalysis({
      curSessions: curSess,
      prevSessions: prevSess,
      platform,
      totalShopGmv: summary.totalGmv,
      liveTargetGmv: isWholeMonth && !wide ? (data.planTarget?.liveTargetGmv ?? 0) : 0
    });
    const diagnosticsEvidence = buildDiagnosticEvidence({
      creatorMatrix,
      halfMonth,
      variantOos,
      stockPlan,
      liveFunnel,
      hostSlot,
      subsidyPrice,
      skuDrops,
      dayTypeMix
    });
    return {
      summary,
      drivers,
      leaks,
      filtered,
      halfMonth,
      stockPlan,
      liveAnalysis,
      restocksByDate,
      diagnosticsEvidence
    };
  }, [view, data, weeks, activeWeekIdx, wide, month, spec, isCamp, sessions, brandId, platform, orders, traffic, who, lastWho, focused]);

  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [investigatorOpen, setInvestigatorOpen] = useState(false);
  const [investigatorQuestion, setInvestigatorQuestion] = useState<string | null>(null);
  const [lazyCreatorLives, setLazyCreatorLives] = useState<Record<string, CreatorDayLive[]>>({});

  // Chỉ tải tiktok_affiliate_lives cho đúng 1 tháng khi user bấm soi ngày có Creator Live > 0 (tiết kiệm egress).
  useEffect(() => {
    if (!pinned || spec.loader !== "tiktok" || !view) return;
    const dayObj = view.days.find((d) => d.date === pinned);
    if (!dayObj || !(dayObj.creatorLive && dayObj.creatorLive > 0)) return;
    const m = pinned.slice(0, 7);
    const cacheKey = `${brandId}|${m}`;
    if (lazyCreatorLives[cacheKey]) return;
    let alive = true;
    void loadCreatorLivesMonth(brandId, m).then((rows) => {
      if (alive) setLazyCreatorLives((prev) => ({ ...prev, [cacheKey]: rows }));
    });
    return () => { alive = false; };
  }, [pinned, spec, view, brandId, lazyCreatorLives]);
  const show = (m: string | null) => { setHover(null); setPinned(null); setSel(null); setSelectedWeekId(null); setWide(m === null); if (m) setMonth(m); };
  useEffect(() => {
    if (!sel) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [sel]);
  const chartRef = useRef<HTMLDivElement>(null);
  const best = useMemo(() => view?.days.reduce<TimelineDay | null>((a, d) => ((d.gmv ?? d.liveGmv ?? 0) > (a?.gmv ?? a?.liveGmv ?? -1) ? d : a), null)?.date ?? null, [view]);

  const onDay = useCallback((d: string) => { setSel(null); setPinned(d); }, []);
  const onPick = useCallback((p: Pick) => {
    if ("bar" in p) setSel({ title: p.bar.name, sub: `${LANES.find((l) => l.key === p.bar.lane)!.label}, ${dm(p.bar.start)} đến ${p.bar.endEstimated ? "khoảng " : ""}${dm(p.bar.end)}`, start: p.bar.start, end: p.bar.end, color: barColor(p.bar), bar: p.bar });
    else if ("point" in p) setSel({ title: p.point.text, sub: `Mốc ${dm(p.point.date)}`, start: p.point.date, end: addDays(p.point.date, 6), color: "var(--accent)", point: true });
    else setSel({ title: p.stage.label, sub: `Giai đoạn ${dm(p.stage.start)} đến ${dm(p.stage.end)}`, start: p.stage.start, end: p.stage.end, color: "var(--accent)" });
  }, []);
  const focus = (title: string, start: string, end: string) => {
    setByOrder(false);
    setSel({ title, sub: `${dm(start)} đến ${dm(end)}`, start, end, color: "var(--accent)" });
    chartRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const onNote = async (date: string, text: string) => {
    await saveTimelineNote(brandId, platform, date, text);
    setLoaded((l) => {
      if (!l) return l;
      const next = { ...l.notes };
      if (text.trim()) next[date] = text.trim(); else delete next[date];
      return { ...l, notes: next };
    });
  };
  const range = useMemo(() => (sel ? { start: sel.start, end: sel.end, color: sel.color } : null), [sel]);

  const seg = (on: boolean) => `text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`;
  const header = (
    <PageHeader
      icon={ChartNoAxesCombined}
      title={`Analytics — ${brandName}`}
      description={tab === "orders"
        ? "Thời điểm đặt hàng, giá trị đơn và lý do huỷ."
        : tab === "traffic" ? "Nguồn truy cập sản phẩm và nguồn tạo đơn."
        : tab === "customers" ? "Khách mới, khách quen và nguồn của từng nhóm."
        : `${spec.words.gmv} mỗi ngày và mọi thay đổi trong tháng trên cùng một trục thời gian. Rê chuột để xem từng ngày, bấm một thanh hoặc một mốc để so trước và sau.`}
      tabs={(
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Phần phân tích">
          {ANALYTICS_TABS.map((t) => <button key={t.id} aria-pressed={t.id === tab} onClick={() => setTab(t.id)} className={seg(t.id === tab)}>{t.label}</button>)}
        </div>
      )}
      actions={(
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Kỳ xem">
          {[-3, -2, -1, 0].map((k) => shiftMonth(thisMonth, k)).map((m) => (
            <button key={m} aria-pressed={!wide && m === month} onClick={() => show(m)} className={seg(!wide && m === month)}>Tháng {+m.slice(5)}</button>
          ))}
          <button aria-pressed={wide} onClick={() => show(null)} className={seg(wide)}>3 tháng</button>
        </div>
      )}
    />
  );
  const box = (children: React.ReactNode) => <div className="space-y-4">{header}<div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-sm text-[var(--text-muted)]">{children}</div></div>;
  if (!ready) return box("Đang tải số liệu…");
  if (ready.error || !view || !data) return box(ready.error ?? "Không có số liệu.");

  const mine = spec.sources.filter((s) => (tab === "overview" && grid ? spec.orderDays!.includes(s.key) : feeds(s, tab)));
  const unread = mine.filter((s) => data.sources[s.key]?.error).map((s) => s.short).join(", ");
  const missing = missingText(mine, data, today);
  const status = (
    <>
      {unread && <p className="tl-miss text-[var(--danger)]">Không đọc được: {unread}. Tải lại trang để thử lại.</p>}
      {missing && <p className="tl-miss"><span>Chưa có: {missing}. Nhắn “cập nhật số liệu {brandName} {platform}” để điền.</span><button className="tl-btn" onClick={onOpenDataRaw}>Mở Dữ Liệu Gốc</button></p>}
    </>
  );
  if (tab === "orders") return (
    <div className="space-y-4 tl">
      {header}
      <div>
        <p className="tl-head">{orders ? orderHeadline(orders.cur) : "Chưa có số liệu đơn hàng của kỳ này"}</p>
        {orders && <p className="text-xs text-[var(--text-muted)]">{orderSpan(orders.cur)}</p>}
        {status}
      </div>
      {orders && <div className="rt"><DemoKpis items={orderKpis(orders.cur, orders.prev)} /><OrderPanels b={orders.cur} prev={orders.prev} isCamp={isCamp} internal /></div>}
    </div>
  );

  if (tab === "traffic") return (
    <div className="space-y-4 tl">
      {header}
      <div>
        <p className="tl-head">{traffic ? trafficHeadline(traffic.cur, spec.words.gmv) : "Chưa có số liệu nguồn khách"}</p>
        {traffic && <p className="text-xs text-[var(--text-muted)]">{trafficSpan(traffic.cur)}</p>}
        {!!traffic?.cur.gifts && <p className="text-xs text-[var(--text-muted)]">Có lẫn {mil(traffic.cur.gifts)} quà tặng bị ghi giá.</p>}
        {status}
      </div>
      {traffic && <div className="rt"><DemoKpis items={trafficKpis(traffic.cur, traffic.prev, spec.words.gmv)} /><TrafficPanels b={traffic.cur} prev={traffic.prev} word={spec.words.gmv} /></div>}
    </div>
  );

  if (tab === "customers") return (
    <div className="space-y-4 tl">
      {header}
      <div>
        <p className="tl-head">{!lastWho ? "Chưa có số liệu khách hàng" : who.length > 1 ? `${customerHeadline(lastWho)} trong tháng ${+lastWho.from.slice(5, 7)}` : customerHeadline(lastWho)}</p>
        {lastWho && who.length === 1 && <p className="text-xs text-[var(--text-muted)]">{customerSpan(lastWho)}</p>}
        {status}
      </div>
      {lastWho && (
        <div className="rt">
          {who.length > 1 ? <CustomerMonths books={who} /> : <><DemoKpis items={customerKpis(lastWho, data.customersBefore)} /><CustomerPanels b={lastWho} brand={brandName} word={spec.words.gmv} isCamp={isCamp} /></>}
        </div>
      )}
    </div>
  );

  const shownDay = hover ?? pinned ?? best ?? view.days[view.days.length - 1].date;
  const chartBars = smart ? smart.filtered.bars : view.bars;
  const chartLanes = smart ? smart.filtered.lanes : view.lanes;
  const chartNums = smart ? smart.filtered.nums : view.nums;
  const hiddenTotal = smart ? smart.filtered.hiddenBars + smart.filtered.hiddenNums : 0;
  const activeWeek = activeWeekIdx >= 0 ? weeks[activeWeekIdx] : null;
  const chartRange = range ?? (activeWeek ? { start: activeWeek.start, end: activeWeek.end, color: "var(--accent)" } : null);
  const pinnedCreatorLives = pinned ? (lazyCreatorLives[`${brandId}|${pinned.slice(0, 7)}`] ?? data.creatorLives) : data.creatorLives;
  const pinnedXRay =
    pinned && smart
      ? buildDayXRay({
          date: pinned,
          days: view.days,
          bars: view.bars,
          spec,
          isCamp,
          creatorLives: pinnedCreatorLives,
          restocksByDate: smart.restocksByDate,
          orderBook: orders?.cur ?? null
        })
      : null;

  const periodLabel = activeWeek
    ? `${activeWeek.label} (${activeWeek.rangeLabel})`
    : wide
      ? "3 tháng gần nhất"
      : `Tháng ${+month.slice(5)}/${month.slice(0, 4)}`;
  const suggestedQuestions = smart
    ? buildSuggestedQuestions({
        brandName,
        spec,
        summary: smart.summary,
        leaks: smart.leaks,
        halfMonth: smart.halfMonth,
        stockPlan: smart.stockPlan,
        pinnedDate: pinned
      })
    : [];
  const investigatorEvidence = smart
    ? {
        brandName,
        platform,
        periodLabel,
        compareLabel: smart.summary.compareLabel,
        kpis: smart.summary.kpis,
        channelBridge: smart.summary.channelBridge.map((c) => ({
          channel: c.label,
          current: mil(c.cur),
          previous: smart.summary.prevGmv != null ? mil(c.prev) : null,
          delta: smart.summary.prevGmv != null ? mil(c.delta) : null,
          sharePct: `${vn(c.sharePct)}%`
        })),
        funnelBridge: smart.summary.funnelBridge,
        forecast: smart.summary.forecast,
        drivers: smart.drivers.map((d) => ({ tag: d.tag, title: d.title, detail: d.body })),
        leaks: smart.leaks.map((l) => ({ tag: l.tag, title: l.title, detail: l.body })),
        livestream: smart.liveAnalysis.hasSessions
          ? {
              headline: smart.liveAnalysis.headline,
              metrics: smart.liveAnalysis.metrics,
              slots: smart.liveAnalysis.slots.map((s) => ({ slot: s.label, hours: vn(s.hours, 1), gmvPerHour: s.gmvPerHour != null ? mil(s.gmvPerHour) : null, deltaPct: s.rateDeltaPct })),
              hosts: smart.liveAnalysis.hosts.map((h) => ({ host: h.name, hours: vn(h.hours, 1), gmv: mil(h.gmv), gmvPerHour: mil(h.gmvPerHour), deltaPct: h.rateDeltaPct }))
            }
          : null,
        diagnostics: smart.diagnosticsEvidence,
        pinnedDayXRay: pinnedXRay
          ? {
              date: pinnedXRay.date,
              isCamp: pinnedXRay.isCamp,
              gmv: pinnedXRay.gmv != null ? mil(pinnedXRay.gmv) : null,
              sameTypeAvg: pinnedXRay.sameTypeAvg != null ? mil(pinnedXRay.sameTypeAvg) : null,
              segments: pinnedXRay.segments.map((s) => ({ channel: s.label, value: mil(s.value), sharePct: `${vn(s.sharePct)}%` })),
              liveHours: pinnedXRay.liveHours,
              creatorLives: pinnedXRay.creatorLives.slice(0, 5),
              ads: pinnedXRay.ads != null ? mil(pinnedXRay.ads) : null,
              restocksToday: pinnedXRay.restocksToday
            }
          : null
      }
    : {};

  return (
    <div className="space-y-4 tl">
      {header}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-80">
          <p className="tl-head">{view.title}</p>
          {status}
        </div>
      </div>

      {smart && (
        <SmartOverviewPanel
          brandName={brandName}
          platform={platform}
          periodLabel={periodLabel}
          periodKey={`${loadKey}|${selectedWeekId ?? "all"}`}
          spec={spec}
          weeks={weeks}
          selectedWeekId={selectedWeekId}
          onSelectWeek={(id) => { setSelectedWeekId(id); setSel(null); }}
          summary={smart.summary}
          drivers={smart.drivers}
          leaks={smart.leaks}
          diagnosticsEvidence={smart.diagnosticsEvidence}
          onOpenInvestigator={(q) => {
            if (q) setInvestigatorQuestion(q);
            setInvestigatorOpen(true);
          }}
          onFocusRange={focus}
          onOpenTab={(nextTab) => { setTab(nextTab); chartRef.current?.closest("main")?.scrollTo({ top: 0 }); }}
        />
      )}

      {smart && smart.liveAnalysis.hasSessions && (
        <LivestreamSection
          analysis={smart.liveAnalysis}
          periodLabel={periodLabel}
          compareLabel={smart.summary.compareLabel}
          onAskAi={(q) => {
            setInvestigatorQuestion(q);
            setInvestigatorOpen(true);
          }}
        />
      )}

      <AnalyticsInvestigatorDrawer
        open={investigatorOpen}
        onOpen={() => setInvestigatorOpen(true)}
        onClose={() => setInvestigatorOpen(false)}
        brandName={brandName}
        platform={platform}
        periodLabel={periodLabel}
        periodKey={`${loadKey}|${selectedWeekId ?? "all"}`}
        suggestedQuestions={suggestedQuestions}
        evidence={investigatorEvidence}
        initialQuestion={investigatorQuestion}
        onConsumedInitialQuestion={() => setInvestigatorQuestion(null)}
      />

      <section className="space-y-3 pt-2" ref={chartRef}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2>Diễn biến theo ngày</h2>
            {!grid && focused && hiddenTotal > 0 && (
              <p className="text-xs text-[var(--text-muted)]">
                Đang ưu tiên các yếu tố tác động lớn đến {spec.words.gmv} (đã ẩn {smart?.filtered.hiddenBars ?? 0} mục nhỏ và {smart?.filtered.hiddenNums ?? 0} làn phụ). Bấm vào bất kỳ ngày nào trên biểu đồ để mở bảng Giải phẫu ngày.
              </p>
            )}
          </div>
          <div className="flex gap-1.5 flex-wrap" role="group" aria-label="Cách xem biểu đồ">
            <button aria-pressed={!grid && focused} onClick={() => { setByOrder(false); setFocused(true); }} className={seg(!grid && focused)}>
              Tập trung {spec.words.gmv}
            </button>
            <button aria-pressed={!grid && !focused} onClick={() => { setByOrder(false); setFocused(false); }} className={seg(!grid && !focused)}>
              Đầy đủ
            </button>
            {spec.orderDays && (
              <button aria-pressed={grid} onClick={() => { setSel(null); setHover(null); setByOrder(true); }} className={seg(grid)}>
                Đơn từng ngày
              </button>
            )}
          </div>
        </div>
        {pinnedXRay && !grid && (
          <DayXRayPanel
            data={pinnedXRay}
            spec={spec}
            onAskAi={(q) => {
              setInvestigatorQuestion(q);
              setInvestigatorOpen(true);
            }}
            onClose={() => setPinned(null)}
          />
        )}
        {grid ? (orderRows.length ? <OrderDaysGrid key={loadKey} rows={orderRows} dates={gridDates} bars={view.bars} labels={spec.groupLabels} /> : <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-sm text-[var(--text-muted)]">Chưa có số liệu đơn từng ngày của kỳ này</div>) : (
          <>
            <div className="tl-strip" aria-live="polite">
              {sel ? <SelStrip spec={spec} days={view.basis} liveOnly={view.liveOnly} bars={view.bars} sel={sel} onClose={() => setSel(null)} /> : <DayStrip key={shownDay === pinned ? `p${pinned}` : "h"} spec={spec} nums={view.nums} days={view.days} bars={view.bars} date={shownDay} note={notes?.[shownDay]} canNote={!hover || hover === pinned} onNote={onNote} />}
            </div>
            <TimelineChart spec={spec} days={view.days} stages={view.stages} bars={chartBars} points={view.points} lanes={chartLanes} nums={chartNums} range={chartRange} onHover={setHover} onDay={onDay} onPick={onPick} />
          </>
        )}
      </section>
      {!grid && (
        <div className="tl-key">
          {view.days.some((d) => d.gmv == null && d.liveGmv != null) && <span>Cột nhạt: chỉ có số liệu livestream</span>}
          {view.days.some((d) => d.bigOrders) && <span>Cột ghi số đơn: ngày có đơn rất lớn, không tính vào mức mỗi ngày của giai đoạn</span>}
          {chartBars.some((b) => b.endEstimated) && <span>Thanh mờ dần: đã dừng sớm, không rõ ngày dừng</span>}
        </div>
      )}
    </div>
  );
};

/** Dải trên biểu đồ khi rê / ghim một ngày. */
const DayStrip: React.FC<{ spec: TimelineSpec; nums: NumLane[]; days: TimelineDay[]; bars: TimelineBar[]; date: string; note?: string; canNote: boolean; onNote: (date: string, text: string) => Promise<void> }> = ({ spec, nums, days, bars, date, note, canNote, onNote }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const d = days.find((x) => x.date === date)!;
  const prev = mean(between(days, addDays(date, -7), addDays(date, -1)), "gmv");
  const first = days[0].date;
  const changes = [
    ...bars.filter((b) => b.start === date && b.start !== first && !b.undated).map((b) => ({ color: barColor(b), text: b.lane === "stock" || b.lane === "note" ? b.name : b.lane === "camp" ? `Bắt đầu ${b.name}` : `Bắt đầu ${b.name}` })),
    ...bars.filter((b) => addDays(b.end, 1) === date && b.lane !== "stock" && b.lane !== "note" && !b.undated).map((b) => ({ color: "var(--tl-rest)", text: `${b.endEstimated ? "Dừng khoảng ngày này: " : "Kết thúc "}${b.name}` }))
  ];
  const run = bars.filter((b) => b.start <= date && b.end >= date && b.orders !== 0 && !b.idle && b.lane !== "note").map((b) => ({ color: barColor(b), text: b.name }));
  const ratio = d.gmv != null && prev ? d.gmv / prev : null;
  const save = async () => { try { await onNote(date, draft ?? ""); setDraft(null); } catch (e) { setErr(errorMessage(e, "Chưa lưu được")); } };
  const kv = spec.segments.length + nums.length;
  return (
    <div className={kv > 6 ? "wide" : undefined}>
      <div>
        <h3>{WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]}, {dm(date)}</h3>
        <div className="tl-big">{d.gmv != null ? mil(d.gmv) : d.liveGmv != null ? mil(d.liveGmv) : "–"}</div>
        <div className="text-xs">
          {d.gmv == null ? "Chỉ có số liệu livestream" : d.bigOrders ? `Có đơn rất lớn, trung bình ${mil(d.gmv / d.orders!)} một đơn` : ratio == null ? "" : ratio >= 1.15 ? <span className="text-[var(--success)]">Cao hơn 7 ngày trước {vn(ratio, 1)} lần</span> : ratio <= 0.85 ? <span className="text-[var(--danger)]">Thấp hơn 7 ngày trước {vn((1 - ratio) * 100)}%</span> : "Ngang 7 ngày trước"}
        </div>
        {d.orders != null && <div className="text-xs text-[var(--text-muted)]">{vn(d.orders)} đơn, {vn(d.visitors ?? 0)} {spec.words.visit}</div>}
        {draft != null ? (
          <div className="flex gap-1.5 mt-1.5">
            <input autoFocus aria-label={`Ghi chú ngày ${dm(date)}`} value={draft} maxLength={160} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setDraft(null); }} className="min-w-0 flex-1 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1" />
            <button className="tl-btn" onClick={() => void save()}>Lưu</button>
          </div>
        ) : canNote && <button className="tl-btn mt-1.5" onClick={() => { setErr(null); setDraft(note ?? ""); }}>{note ? "Sửa ghi chú" : "Ghi chú ngày này"}</button>}
        {err && <div className="text-xs text-[var(--danger)]">{err}</div>}
      </div>
      <div><h3>Thay đổi trong ngày</h3><Items items={changes} empty="Không có thay đổi" /></div>
      <div><h3>Đang chạy</h3><Items items={run} empty="Không có chương trình" /></div>
      <div>
        <h3>Số khác</h3>
        <div className={`tl-kvs${kv > 6 ? " two" : ""}`}>
        {spec.segments.map((g) => <div key={g.key} className="tl-kv"><span>{g.label}</span><b>{g.key === "live" ? (d.live == null && !d.hours ? "Không live" : `${mil(d.live ?? d.liveGmv ?? 0)}${d.hours ? `, ${vn(d.hours, 1)} giờ` : ""}`) : d[g.key] != null ? mil(d[g.key]!) : "–"}</b></div>)}
        {nums.map((l) => { const v = d[l.key]; return <div key={l.key} className="tl-kv"><span>{l.short}</span><b>{v != null ? numText(l, v) : "Chưa có số liệu"}</b></div>; })}
        </div>
      </div>
    </div>
  );
};

/** Dải trên biểu đồ khi chọn một thanh / mốc / giai đoạn: so 7 ngày trước, trong lúc này, 7 ngày sau. */
const SelStrip: React.FC<{ spec: TimelineSpec; liveOnly: boolean; days: TimelineDay[]; bars: TimelineBar[]; sel: Sel; onClose: () => void }> = ({ spec, liveOnly, days, bars, sel, onClose }) => {
  const c = compareAround(days, bars, sel.start, sel.end, sel.bar);
  const rows = [{ t: "7 ngày trước", v: c.before }, { t: sel.point ? "7 ngày từ mốc" : "Trong lúc này", v: c.during }, ...(sel.point ? [] : [{ t: "7 ngày sau", v: c.after }])];
  const top = Math.max(...rows.map((r) => r.v.gmv ?? 0), 1);
  const near = c.near.map((x) => ({ color: x.kind === "off" ? "var(--tl-rest)" : barColor(x.bar), text: x.kind === "short" ? `Đang thiếu: ${x.bar.item}` : x.kind === "off" ? `Kết thúc ${x.bar.name}` : x.bar.lane === "stock" ? x.bar.name : x.bar.lane === "camp" ? `Bắt đầu ${x.bar.name}` : `Bắt đầu ${x.bar.name}` }));
  const h = (v: number | null) => (v == null ? "–" : `${vn(v, 1)} giờ`);
  return (
    <div className="sel">
      <div><h3>{sel.sub}</h3><b className="block text-[15px] leading-tight line-clamp-4" title={sel.title}>{sel.title}</b><button className="tl-btn mt-1.5" onClick={onClose}>Bỏ chọn</button></div>
      <div><h3>{liveOnly ? spec.words.live : spec.words.gmv} mỗi ngày</h3><div className="tl-cmp">{rows.map((r, i) => <div key={r.t}><span>{r.t}</span><u style={{ width: `${((r.v.gmv ?? 0) / top) * 100}%`, background: i === 1 ? "var(--accent)" : "var(--tl-rest)" }} /><b>{r.v.gmv == null ? "–" : mil(r.v.gmv)}</b></div>)}</div></div>
      <div><h3>Thay đổi khác trong vòng 2 ngày</h3><Items items={near} empty="Không có thay đổi khác" /></div>
      <div>
        {sel.bar?.orders != null ? (
          <><h3>{sel.bar.lane === "platform" ? "Voucher của sàn, cả đợt" : "Theo file khuyến mãi"}</h3><div className="tl-kv"><span>{spec.words.gmv} có dùng</span><b>{mil(sel.bar.gmv ?? 0)}</b></div><div className="tl-kv"><span>Đơn có dùng</span><b>{vn(sel.bar.orders)}</b></div><div className="text-xs text-[var(--text-muted)]">{sel.bar.lane === "platform" || sel.bar.slots ? sel.bar.detail : `${sel.bar.lifetime ? "Tính từ khi bắt đầu" : "Trong kỳ đang xem"}, một đơn có thể dùng nhiều chương trình`}</div></>
        ) : (
          <><h3>Giờ live mỗi ngày</h3><div className="tl-kv"><span>7 ngày trước</span><b>{h(c.before.hours)}</b></div><div className="tl-kv"><span>{sel.point ? "7 ngày từ mốc" : "Trong lúc này"}</span><b>{h(c.during.hours)}</b></div>{sel.bar?.detail && <div className="text-xs text-[var(--text-muted)] mt-1">{sel.bar.detail}</div>}{!sel.bar && near.length > 1 && <div className="text-xs text-[var(--text-muted)] mt-1">Nhiều yếu tố thay đổi cùng lúc, chưa tách riêng được</div>}</>
        )}
      </div>
    </div>
  );
};
