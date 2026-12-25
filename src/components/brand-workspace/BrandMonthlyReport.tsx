import { createPortal } from "react-dom";
import { RtSkinContext, resolveRtVars } from "./report/theme";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { StaleInsightContext, staleInsightBlocker } from "./report/staleInsights";
import { defaultReportMonth } from "../../lib/defaultMonth";
import { LiveSession, ShiftSlot, UserRole, BrandMonthlyReport as BrandMonthlyReportType, BrandPlatformRate } from "../../types";
import {
  FileText,
  AlertTriangle,
  CheckCircle2,
  Send,
  RotateCcw,
  Loader2,
  Clock,
  CalendarRange,
  RefreshCw,
  Database,
  Download
} from "lucide-react";
import { getTodayMonth } from "../../lib/dateUtils";
import { todayVn } from "../../lib/performance/brandCommitment";
import { publishBlocker } from "../../lib/report/monthClose";
import { monthlyReportRead, saveMonthlyReportSectionNote, upsertMonthlyReport, publishMonthlyReport, unpublishMonthlyReport } from "../../lib/db/monthlyReports";
import { BrandWeeklyReport } from "./BrandWeeklyReport";
import type { EngineParams } from "../../lib/scheduling/engineParams";
import { errorMessage } from "../../lib/errorMessage";
import { useConfirm } from "../../hooks/useConfirm";
import { useToast } from "../../hooks/useToast";
import { fetchMonthlyReportSnapshot, saveMonthlyReportSnapshot, StoredMonthlyReportSnapshot } from "../../lib/db/monthlyReportSnapshots";
import { DataRawImportStamp, fetchDataRawImportStamps } from "../../lib/db/brandDataRaw";
import { type MonthlyReportSnapshot } from "../../lib/report/monthlySnapshot";
import { type ShopeeReportSnapshot } from "../../lib/report/shopeeSnapshot";
import { REPORT_ENGINES, type AnySnapshot } from "../../lib/report/reportEngines";
import { channelTitle, LEGACY_PLATFORM, platformOf, type ReportPlatform } from "../../lib/reportPlatform";
import { fmtDateVn, fmtMonth } from "../../lib/format";
import { profileOf } from "../../lib/platforms/profiles";
import { prefetchable, type TabPrefetchCtx } from "../../lib/db/prefetch";
import { lazyNamed } from "../../lib/lazyNamed";
import { buildStandaloneHtml, captureChartTooltips, captureTabVariants, downloadHtml, printStandaloneHtml, waitForRender } from "../../lib/report/exportStandaloneHtml";
import { monthLong, setDisplayLang, t, type DisplayLang } from "../../lib/displayLang";

// 7 phần của Report Tháng kéo theo recharts + d3 + redux = 364 KB, chiếm 2/3 chunk của tab này (đo
// 2026-10-01: chunk BrandMonthlyReport 534 KB, riêng thư viện biểu đồ 364 KB). Phần đó chỉ render khi
// tháng ĐÃ có report chốt và người xem được phép đọc — mọi trạng thái còn lại (chưa tạo report, brand
// chưa được phát hành, đang tải) không dùng tới một biểu đồ nào. Tách ra thì các trạng thái đó vẽ ngay
// thay vì đợi tải hết thư viện biểu đồ. `Suspense` phải đặt ngay đây: không có nó thì lazy này rơi lên
// `Suspense` của App.tsx và làm trắng cả khu vực tab, mất luôn phần đầu trang đã vẽ xong.
const MonthlyReportTabs = lazyNamed(() => import("./MonthlyReportTabs"), "MonthlyReportTabs");
const ShopeeMonthlyReportTabs = lazyNamed(() => import("./ShopeeMonthlyReportTabs"), "ShopeeMonthlyReportTabs");

interface ReportViewProps {
  brandId: string;
  brandName: string;
  month: string;
  snapshot: AnySnapshot;
  report: BrandMonthlyReportType | null;
  canManage: boolean;
  forBrand?: boolean;
  onReportChange: (r: BrandMonthlyReportType) => void;
  liveSessions: LiveSession[];
  shiftSlots?: ShiftSlot[];
  /** Phạm vi dịch vụ (0190) đọc SỐNG từ CRM — không lưu vào bản chụp, đổi phạm vi không cần Cập nhật số liệu. */
  scope: ReportScope;
  /** Mẫu report đang xem (lib/report/reportLayout.ts). */
  layout: ReportLayout;
}
// Khung hiển thị report của từng sàn (cùng khoá với REPORT_ENGINES) — thêm sàn mà quên khung là lỗi compile.
// pdf: khung có các trang `section#mr-*` để file PDF tách từng trang (Shopee có từ 29/10, cùng khung trang với TikTok).
const REPORT_VIEWS: Record<ReportPlatform, { preload: () => void; pdf: boolean; Render: React.FC<ReportViewProps> }> = {
  TikTok: {
    preload: () => void MonthlyReportTabs.preload(),
    pdf: true,
    Render: (p) => <MonthlyReportTabs brandId={p.brandId} brandName={p.brandName} month={p.month} snapshot={p.snapshot as MonthlyReportSnapshot} liveSessions={p.liveSessions} shiftSlots={p.shiftSlots} canManage={p.canManage} forBrand={p.forBrand} showAll={p.forBrand} scope={p.scope} layout={p.layout} />
  },
  Shopee: {
    preload: () => void ShopeeMonthlyReportTabs.preload(),
    pdf: true,
    Render: (p) => <ShopeeMonthlyReportTabs brandId={p.brandId} brandName={p.brandName} month={p.month} snapshot={p.snapshot as ShopeeReportSnapshot} report={p.report} canManage={p.canManage} onReportChange={p.onReportChange} liveSessions={p.liveSessions} shiftSlots={p.shiftSlots} scope={p.scope} layout={p.layout} showAll={p.forBrand} />
  }
};
import { MonthPicker } from "../common/MonthPicker";
import { PageHeader } from "../common/PageHeader";
import { dataSourceTier } from "../../lib/dataSource";
import type { TermsPeriod } from "../../lib/commercial/terms";
import { monthEndIso } from "../../lib/refundStatus";
import { reportScopeOf, type ReportScope } from "../../lib/report/reportScope";
import { REPORT_LAYOUT_KEY, savedReportLayout, type ReportLayout } from "../../lib/report/reportLayout";
import { publishClosesMonthNotice } from "../../lib/closedMonth";
import { cutoffFileGaps, cutoffGapText, cutoffLabel, cutoffToday } from "../../lib/report/reportCutoff";

// Report Tuần không còn là tab riêng ở menu (2026-08-23) — gộp làm chế độ xem "Tuần" ngay trong
// Report Tháng qua toggle bên dưới, tái dùng nguyên BrandWeeklyReport.tsx (đã tự chặn quyền qua
// CAN_VIEW_ROLES của chính nó). Chỉ hiện toggle cho role thấy được Report Tuần, để brand không bấm
// vào rồi gặp màn chặn quyền.
const CAN_VIEW_WEEKLY_ROLES: UserRole[] = ["ceo", "operations", "admin"];

interface BrandMonthlyReportProps {
  brandId: string;
  brandName: string;
  /** Sàn của report — App giữ (bộ chuyển sàn của Brand workspace). */
  platform: ReportPlatform;
  sessions: LiveSession[];
  currentRole: UserRole;
  brandPlatformRates: BrandPlatformRate[];
  /** Điều khoản hợp tác (0191) — phạm vi trang report lấy từ dịch vụ đã chọn khi có. */
  termPeriods?: TermsPeriod[];
  shiftSlots?: ShiftSlot[]; // Report Tuần: ca mở chưa có người tuần tới
  /** Tham số engine admin đã vặn — chỉ chuyển cho Report Tuần để cuối tháng khớp thẻ kênh. */
  engineParams?: EngineParams;
  // "brandId|YYYY-MM" → tổng target Kế Hoạch Tháng đã chốt (Đ5) — chỉ chuyển tiếp xuống
  // MonthlyReportTabs, màn này không tự dùng.
  planMonthTotals?: Map<string, number>;
  // Nhảy sang tab "Nhập Ads" (ops-only, tab bị ẩn với brand nên chỉ truyền/dùng khi
  // canManage) — thay 2 chỗ trước đây chỉ NHẮC TÊN TAB bằng chữ, ops phải tự tìm trong sidebar.
  onOpenAdsReport?: () => void;
}

const CAN_MANAGE_ROLES: UserRole[] = ["ceo", "operations", "admin"];

// Lượt đọc lúc mở màn — nạp trước trong lúc chờ đợt nạp chung (lib/db/prefetch.ts), cùng chunk biểu đồ.
const snapshotRead = prefetchable("reportSnapshot", fetchMonthlyReportSnapshot);
const importStampsRead = prefetchable("importStamps", fetchDataRawImportStamps);
export function prefetchBrandMonthlyReport({ brandId, role }: TabPrefetchCtx): void {
  if (!brandId) return;
  const month = defaultReportMonth(`${getTodayMonth()}-01`, []); // = tháng trước; brand có ca tháng đó là trùng key mount
  monthlyReportRead.prefetch(brandId, `${month}-01`);
  snapshotRead.prefetch(brandId, month);
  MonthlyReportTabs.preload();
  if (!role || CAN_MANAGE_ROLES.includes(role)) importStampsRead.prefetch(brandId);
}

function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const end = `${month}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

// Ngôn ngữ report (05/11): VI/EN, nhớ theo trình duyệt của người xem — chỉ là tiện ích, đọc/ghi lỗi thì về tiếng Việt.
const LANG_KEY = "monthly_report_lang";
const readLang = (): DisplayLang => {
  try {
    return localStorage.getItem(LANG_KEY) === "en" ? "en" : "vi";
  } catch {
    return "vi";
  }
};

const fmtStamp = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())} ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};


// Phần nhập Ads (từ 05/10 là file TikTok Ads; ghi chú Promotion/Customer Insight/Account Health đã bỏ)
// đã tách sang tab riêng "Nhập Ads" (BrandAdsReport.tsx, 2026-09-21) — Report Tháng chỉ
// còn tài liệu 6 tab + phát hành/thu hồi (tab 05 "Phân Tích Sâu" gộp vào 2026-09-23, ops-only).

export const BrandMonthlyReport: React.FC<BrandMonthlyReportProps> = ({ brandId, brandName, platform, sessions, currentRole, brandPlatformRates, termPeriods = [], shiftSlots, engineParams, onOpenAdsReport, planMonthTotals }) => {
  const confirm = useConfirm();
  const { showToast } = useToast();
  const canManage = CAN_MANAGE_ROLES.includes(currentRole);
  const canViewWeekly = CAN_VIEW_WEEKLY_ROLES.includes(currentRole);
  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [lang, setLang] = useState<DisplayLang>(readLang);
  // Mẫu report (23/12): null = theo mẫu đã lưu của tháng (mặc định: Câu chuyện từ T12/2026, trước đó Đầy đủ). Vai nội bộ bấm sang mẫu khác là XEM THỬ, chỉ đổi cái brand
  // thấy khi bấm "Dùng mẫu này". Tab Phân tích chỉ có ở mẫu Câu chuyện và chỉ vai nội bộ thấy.
  const [previewLayout, setPreviewLayout] = useState<"full" | "brand" | null>(null);
  const [analysisTab, setAnalysisTab] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const chooseLang = (l: DisplayLang) => {
    setLang(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* chế độ riêng tư: chỉ không nhớ lựa chọn */
    }
  };
  const [report, setReport] = useState<BrandMonthlyReportType | null>(null);
  // Mở THÁNG ĐÃ HẾT gần nhất có ca của brand — report chỉ phát hành được sau khi hết tháng (0133); mở tháng đang
  // chạy là gặp ngay "chưa tạo report" (audit người mới 2026-10-04). Xem tháng này: chọn ở bộ chọn tháng.
  const [month, setMonth] = useState(() => defaultReportMonth(`${getTodayMonth()}-01`, sessions.filter((s) => s.brandId === brandId)));
  const savedLayout = savedReportLayout(report?.sectionNotes, month);
  const brandLayout = (canManage ? previewLayout : null) ?? savedLayout;
  const analysisOpen = canManage && analysisTab && brandLayout === "brand";
  const shownLayout: ReportLayout = analysisOpen ? "analysis" : brandLayout;
  // Tiếng Anh chỉ cho report gửi brand; Report Tuần (nội bộ ops) luôn tiếng Việt. Đặt ngay lúc render để cả cây report bên dưới
  // dựng câu theo ngôn ngữ này (lib/displayLang.ts); App đặt lại "vi" ở đầu mỗi lần render nên màn khác không bị dính.
  // Màn Phân tích cũng là nội bộ ⇒ tiếng Việt.
  const shownLang: DisplayLang = viewMode === "month" && !analysisOpen ? lang : "vi";
  setDisplayLang(shownLang);
  useEffect(() => () => setDisplayLang("vi"), []);
  // Sàn của report (0139): TikTok và Shopee là hai report độc lập — phát hành, thu hồi, đóng sổ riêng, mỗi sàn một engine
  // (lib/report/reportEngines.ts) và một khung hiển thị (REPORT_VIEWS). Sàn chọn ở workspace (App) — một chỗ cho mọi tab.
  const engine = REPORT_ENGINES[platform];
  const View = REPORT_VIEWS[platform];
  // Xuất file HTML gửi brand: dựng ẨN một bản report như brand thấy (canManage=false, forBrand) rồi đóng gói DOM thành 1 file.
  const [exportHost, setExportHost] = useState<HTMLDivElement | null>(null);
  const [exportKind, setExportKind] = useState<"html" | "pdf">("html");
  const monthNowVn = getTodayMonth();
  const reportScope = useMemo(() => reportScopeOf(brandPlatformRates, brandId, platform, termPeriods, monthEndIso(month)), [brandPlatformRates, brandId, platform, termPeriods, month]);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Khung Insight sửa tay đang cũ hơn bản chụp (đang hiện trên màn ops) ⇒ chặn Phát hành / Tải bản gửi brand (audit 27/11).
  const [staleInsights, setStaleInsights] = useState<Record<string, string>>({});
  const registerStale = useCallback((id: string, label: string | null) => {
    setStaleInsights((cur) => {
      if ((cur[id] ?? null) === label) return cur;
      const next = { ...cur };
      if (label == null) delete next[id];
      else next[id] = label;
      return next;
    });
  }, []);
  // Đổi tháng / sàn / brand thì bỏ lựa chọn xem thử — mỗi report có mẫu đã lưu riêng.
  useEffect(() => {
    setPreviewLayout(null);
    setAnalysisTab(false);
  }, [brandId, month, platform]);
  const staleBlocker = staleInsightBlocker(Object.values(staleInsights));

  // Bản chụp số liệu (0119) — Report Tháng chỉ đọc bản này. Chưa có thì ops bấm "Tạo report" (quyết
  // định 2026-09-25: không tự dựng khi mở, ai bấm mới tốn tài nguyên).
  // Bản chụp gắn khoá (brand, tháng, sàn) của lượt đọc: đổi brand/sàn thì lần vẽ đầu tiên KHÔNG được đọc bản chụp của kênh cũ
  // (07/10: chuyển Report VERA·Shopee → CROCS từng sập vì engine TikTok đọc bản chụp Shopee còn trong state).
  const snapKey = `${brandId}|${month}|${platform}`;
  const [storedState, setStoredState] = useState<{ key: string; value: StoredMonthlyReportSnapshot | null }>({ key: "", value: null });
  const stored = storedState.key === snapKey ? storedState.value : null;
  const setStored = (value: StoredMonthlyReportSnapshot | null) => setStoredState({ key: snapKey, value });
  const [snapLoading, setSnapLoading] = useState(true);
  const [building, setBuilding] = useState(false);
  // Dấu batch Dữ Liệu Gốc hiện tại (vài trăm byte/batch) — chỉ ops, để biết bản chụp đã cũ chưa.
  const [importStamps, setImportStamps] = useState<DataRawImportStamp[] | null>(null);

  const { start, end } = useMemo(() => monthRange(month), [month]);

  const sessionsInPeriod = useMemo(
    () => sessions.filter((s) => s.brandId === brandId && s.platform === platform && s.date >= start && s.date <= end),
    [sessions, brandId, start, end, platform]
  );

  // Mốc chốt số của bản chụp (lib/report/reportCutoff.ts) — ca sau mốc không thuộc report nên không cần đối soát trước khi gửi.
  const storedCutoff = ((stored?.snapshot as { cutoff?: string | null } | undefined)?.cutoff ?? null) as string | null;
  const cutoffGaps = useMemo(() => (importStamps ? cutoffFileGaps(platform, month, storedCutoff, importStamps) : []), [platform, month, storedCutoff, importStamps]);
  const completedSessions = useMemo(
    () => sessionsInPeriod.filter((s) => s.status === "Completed" && (!storedCutoff || s.date <= storedCutoff)),
    [sessionsInPeriod, storedCutoff]
  );

  const unreconciledSessions = useMemo(
    () => completedSessions.filter((s) => dataSourceTier(s) !== "reconciled"),
    [completedSessions]
  );
  // Từ 0078 có bậc giữa: số đọc từ file lúc giao ca — chưa chốt nhưng không còn là "tự nhập".
  // Gộp chung với ca tự khai thì cảnh báo nói sai về phần lớn ca, ops sẽ học cách bỏ qua nó.
  const manualOnly = useMemo(() => unreconciledSessions.filter((s) => dataSourceTier(s) === "manual"), [unreconciledSessions]);
  const snapshotOnly = unreconciledSessions.length - manualOnly.length;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    // Chỉ truyền sàn khi là Shopee — TikTok giữ đúng khoá nạp-trước (prefetch) đã có.
    monthlyReportRead.take(brandId, `${month}-01`, platform === LEGACY_PLATFORM ? undefined : platform)
      .then((r) => {
        if (cancelled) return;
        setReport(r);
      })
      .catch((e) => !cancelled && setErrorMsg(e.message || "Không tải được report"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [brandId, month, platform]);

  useEffect(() => {
    let cancelled = false;
    setSnapLoading(true);
    setStored(null);
    // Chunk biểu đồ tải cùng lúc với bản chụp, không đợi bản chụp về rồi mới bắt đầu (một vòng mạng nối tiếp).
    View.preload();
    snapshotRead.take(brandId, month, platform === LEGACY_PLATFORM ? undefined : platform)
      .then((r) => !cancelled && setStoredState({ key: `${brandId}|${month}|${platform}`, value: r }))
      .catch((e) => !cancelled && setErrorMsg(errorMessage(e, "Không tải được số liệu report")))
      .finally(() => !cancelled && setSnapLoading(false));
    return () => {
      cancelled = true;
    };
  }, [brandId, month, platform]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshImportStamps = () =>
    fetchDataRawImportStamps(brandId)
      .then(setImportStamps)
      .catch(() => setImportStamps(null));
  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    importStampsRead.take(brandId)
      .then((r) => !cancelled && setImportStamps(r))
      .catch(() => !cancelled && setImportStamps(null));
    return () => {
      cancelled = true;
    };
  }, [brandId, canManage]);

  // Ca sống đã có sẵn trong app (0 egress), dấu batch nhỏ ⇒ biết ngay bản chụp cũ tới đâu mà không tải
  // lại file nào.
  const freshness = useMemo(
    () => (stored && importStamps ? engine.freshness(stored.snapshot as AnySnapshot, { sessions, planMonthTotals, brandPlatformRates, stamps: importStamps, month }) : null),
    [engine, stored, importStamps, sessions, planMonthTotals, brandPlatformRates, month]
  );
  const upToDate = freshness?.upToDate;

  const buildSnapshot = async (cutoff?: string | null): Promise<{ snapshot: MonthlyReportSnapshot; fetched: string[]; reused: string[] }> => {
    const r = await engine.build({ brandId, month, sessions, planMonthTotals, brandPlatformRates, previous: (stored?.snapshot as AnySnapshot | undefined) ?? null, cutoff });
    // Bảng bản chụp lưu jsonb — mỗi sàn một hình dạng; lớp db gõ theo bản TikTok.
    return { ...r, snapshot: r.snapshot as MonthlyReportSnapshot };
  };

  const saveSnapshot = async (snapshot: MonthlyReportSnapshot) => {
    const computedAt = await saveMonthlyReportSnapshot(brandId, month, snapshot, platform);
    setStored({ snapshot, computedAt });
    await refreshImportStamps();
  };

  // cutoff: undefined = giữ mốc đang có; string/null = đổi mốc (luôn dựng lại).
  const handleCreateOrRefresh = async (cutoff?: string | null) => {
    setErrorMsg(null);
    if (stored && upToDate && cutoff === undefined) {
      showToast("Số liệu đã mới nhất — không có ca hay file nào đổi từ lần chốt trước, không cần tải lại.", "info");
      return;
    }
    setBuilding(true);
    try {
      const { snapshot, fetched, reused } = await buildSnapshot(cutoff);
      if (stored && isPublished) {
        const ok = await confirm(
          `Report ${platform} tháng ${fmtMonth(month)} ĐÃ PHÁT HÀNH — cập nhật xong brand thấy ngay số mới.\n\n${
            engine.headlineChange(stored.snapshot as AnySnapshot, snapshot as AnySnapshot)
          }\n\nCập nhật và phát hành lại?`,
          { confirmLabel: "Cập nhật & phát hành lại" }
        );
        if (!ok) return;
      }
      await saveSnapshot(snapshot);
      showToast(
        `Đã chốt số liệu report ${platform} tháng ${fmtMonth(month)}` + (reused.length ? ` — tải ${fetched.length} phần, dùng lại ${reused.length} phần không đổi.` : "."),
        "success"
      );
    } catch (e) {
      setErrorMsg(errorMessage(e, "Không dựng được số liệu report"));
    } finally {
      setBuilding(false);
    }
  };

  // Phát hành = gửi report cho brand xem ⇒ luôn hỏi lại. Trước đây nút nằm cuối trang (y≈9.200px ở CROCS T9) kèm ô tick
  // "đã biết còn ca chưa đối soát"; nay nút ở thẻ đầu trang, cảnh báo (số cũ / ca chưa đối soát) nằm trong hộp xác nhận.
  const handlePublish = async () => {
    // Chốt tháng (27/10): file toàn shop phủ thiếu ngày ⇒ không phát hành (số shop và số livestream khác kỳ). Đọc dấu file mới nhất.
    setErrorMsg(null);
    if (staleBlocker) {
      setErrorMsg(staleBlocker);
      return;
    }
    try {
      const dates = sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform && s.status !== "Cancelled").map((s) => s.date);
      const blocker = publishBlocker(platform, month, await fetchDataRawImportStamps(brandId), cutoffToday(storedCutoff, todayVn()), dates);
      if (blocker) {
        setErrorMsg(blocker);
        return;
      }
    } catch (e) {
      setErrorMsg(errorMessage(e, "Không kiểm được file đã tải"));
      return;
    }
    const warnings = [
      stored && freshness && !upToDate
        ? `• Số liệu chốt lúc ${fmtStamp(stored.computedAt)} và đã có thay đổi sau đó — phát hành bây giờ là gửi số đã chốt. Huỷ rồi bấm "Cập nhật số liệu" nếu muốn gửi số mới nhất.`
        : null,
      !stored ? "• Chưa có số liệu chốt — phát hành sẽ tự tổng hợp số trước." : null,
      brandLayout !== savedLayout ? `• Đang xem thử mẫu khác. Brand sẽ nhận mẫu ${savedLayout === "brand" ? "Câu chuyện" : "Đầy đủ"} (mẫu đã lưu).` : null,
      cutoffGaps.length > 0 && storedCutoff ? `• ${cutoffGapText(cutoffGaps, storedCutoff)}` : null,
      unreconciledSessions.length > 0
        ? `• Còn ${unreconciledSessions.length} ca chưa đối soát với ${platform} (${manualOnly.length} ca talent tự khai). Phát hành vẫn gửi số hiện có.`
        : null
    ].filter(Boolean);
    const ok = await confirm(
      `Phát hành Report ${platform} tháng ${Number(month.slice(5, 7))}/${month.slice(0, 4)} cho ${brandName}? Brand xem được ngay sau khi phát hành.${warnings.length ? `\n\n${warnings.join("\n")}` : ""}\n\n${publishClosesMonthNotice(platform)}`,
      { confirmLabel: "Phát hành" }
    );
    if (!ok) return;
    setPublishing(true);
    setErrorMsg(null);
    try {
      // Phát hành mà chưa có bản chụp thì brand mở ra sẽ trống — dựng luôn ở đây.
      if (!stored) await saveSnapshot((await buildSnapshot()).snapshot);
      // Tháng chưa có dòng brand_monthly_reports (chưa nhập Ads/kế hoạch gì) → tạo dòng nháp trống
      // ngay đây rồi phát hành, ops không phải đi vòng qua tab Nhập Ads chỉ để "Lưu" cho có dòng.
      const row = report ?? (await upsertMonthlyReport(brandId, `${month}-01`, platform));
      // Đã xác nhận trong hộp thoại ở trên (kể cả phần ca chưa đối soát) ⇒ force khi còn ca chưa đối soát.
      const published = await publishMonthlyReport(row.id, unreconciledSessions.length > 0);
      setReport(published);
    } catch (e) {
      setErrorMsg(errorMessage(e, "Phát hành thất bại"));
    } finally {
      setPublishing(false);
    }
  };

  // PDF: mỗi trang report = 1 trang PDF dài (không ngắt A4), in qua hộp thoại của trình duyệt — chỉ khung có `pdf` (REPORT_VIEWS).
  const handleExport = async (kind: "html" | "pdf") => {
    if (exportHost || !stored) return;
    if (staleBlocker) {
      showToast(staleBlocker, "error");
      return;
    }
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:1180px;pointer-events:none";
    // File gửi brand giữ skin đen-vàng YFB dù người xuất đang dùng theme nào (06/11: report trong app đã theo theme).
    // Riêng PDF (user 01/12): theo theme đang chọn trong app — bỏ skin YFB, chụp sẵn giá trị --rt-* đưa vào file.
    if (kind === "html") host.className = "rt-skin-yfb";
    document.body.appendChild(host);
    setExportKind(kind);
    setExportHost(host);
    try {
      await waitForRender(host);
      const title = `${t("Report Tháng", "Monthly Report")} ${Number(monthM)}/${monthY} · ${channelTitle(brandName, platform, false)}`;
      // Tên file mặc định: brand_sàn_Report-Thang_MM-YYYY (xếp theo brand rồi theo tháng trong thư mục tải về). PDF lấy tên này làm tên gợi ý trong hộp thoại in.
      const base = `${brandName}_${platform}_${t("Report-Thang", "Monthly-Report")}_${monthM}-${monthY}`.replace(/[^\p{L}\p{N}.-]+/gu, "_");
      const tips = await captureChartTooltips(host);
      const variants = await captureTabVariants(host);
      if (kind === "pdf") {
        await printStandaloneHtml(buildStandaloneHtml(host, title, variants, tips, true, t(`Report YFB x ${brandName} · Tháng ${Number(monthM)}/${monthY}`, `YFB x ${brandName} Report · ${monthLong(Number(monthM))} ${monthY}`), resolveRtVars()), base);
      } else {
        downloadHtml(`${base}.html`, buildStandaloneHtml(host, title, variants, tips));
        showToast("Đã tải file HTML gửi brand.", "success");
      }
    } catch (e) {
      showToast(errorMessage(e), "error");
    } finally {
      setExportHost(null);
      host.remove();
    }
  };

  const handleSaveLayout = async () => {
    if (brandLayout === savedLayout) return;
    const name = brandLayout === "brand" ? "Câu chuyện" : "Đầy đủ";
    if (isPublished && !(await confirm(`Report ${platform} tháng ${fmtMonth(month)} ĐÃ PHÁT HÀNH — ${brandName} sẽ thấy ngay mẫu ${name}. Đổi mẫu?`, { confirmLabel: `Dùng mẫu ${name}` }))) return;
    setSavingLayout(true);
    setErrorMsg(null);
    try {
      setReport(await saveMonthlyReportSectionNote(brandId, `${month}-01`, REPORT_LAYOUT_KEY, brandLayout, platform));
      setPreviewLayout(null);
      showToast(`Report ${platform} tháng ${fmtMonth(month)} dùng mẫu ${name}.`, "success");
    } catch (e) {
      setErrorMsg(errorMessage(e, "Không lưu được mẫu report"));
    } finally {
      setSavingLayout(false);
    }
  };

  const handleUnpublish = async () => {
    if (!report) return;
    if (!(await confirm(`Thu hồi report ${platform} đã phát hành về bản nháp?`))) return;
    setPublishing(true);
    setErrorMsg(null);
    try {
      const draft = await unpublishMonthlyReport(report.id);
      setReport(draft);
    } catch (e) {
      setErrorMsg(errorMessage(e, "Thu hồi thất bại"));
    } finally {
      setPublishing(false);
    }
  };

  const isPublished = report?.status === "published";
  const [monthStartIso, monthEndIso2] = [`${month}-01`, end];

  // canManage && onOpenAdsReport: tab "Nhập Ads" bị ẩn khỏi sidebar với role brand
  // (App.tsx), nên chỉ hiện nút nhảy tab khi chắc chắn tới được — brand vẫn thấy đúng tên tab
  // bằng chữ như trước, không phải nút bấm rồi đập vào Access Restricted.
  const adsReportLink =
    canManage && onOpenAdsReport ? (
      <button onClick={onOpenAdsReport} className="min-h-6 -mx-1 px-1 rounded font-semibold underline text-[var(--accent-text)] hover:opacity-80">
        Nhập Ads
      </button>
    ) : (
      <>"Nhập Ads"</>
    );

  // Chuyển Tháng / Tuần — nằm trong thẻ đầu trang của cả hai chế độ (Report Tuần nhận qua `headerExtra`).
  const modeSwitch = canViewWeekly ? (
    <div className="inline-flex items-center gap-1 bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-1">
      {(["month", "week"] as const).map((m) => (
        <button
          key={m}
          onClick={() => setViewMode(m)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
            viewMode === m ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"
          }`}
        >
          {m === "month" ? <FileText className="w-3.5 h-3.5" /> : <CalendarRange className="w-3.5 h-3.5" />}
          {m === "month" ? "Tháng" : "Tuần"}
        </button>
      ))}
    </div>
  ) : null;

  // VI / EN — mọi role (brand cũng tự chọn); file HTML/PDF xuất theo ngôn ngữ đang chọn.
  const langSwitch =
    viewMode === "month" && !analysisOpen ? (
      <div className="inline-flex items-center gap-1 bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-1" role="group" aria-label="Ngôn ngữ report / Report language">
        {(["vi", "en"] as const).map((l) => (
          <button
            key={l}
            onClick={() => chooseLang(l)}
            aria-pressed={lang === l}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${lang === l ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"}`}
          >
            {l === "vi" ? "Tiếng Việt" : "English"}
          </button>
        ))}
      </div>
    ) : null;

  // Audit UX 2026-09-29 (M1): trước đây 3 khối chồng nhau trước nội dung — thanh Tháng/Tuần, thẻ tiêu đề 24px, thanh
  // "Số liệu chốt lúc…" — mục lục report ở y=309px. Gộp về MỘT PageHeader: tiêu đề + chế độ + tháng + trạng thái + phát hành,
  // dòng bản chụp là hàng phụ bên dưới.
  const [monthY, monthM] = month.split("-");
  return (
    <div className="space-y-5">
      {viewMode === "week" ? (
        <BrandWeeklyReport brandId={brandId} brandName={brandName} platform={platform} sessions={sessions} currentRole={currentRole} shiftSlots={shiftSlots} engineParams={engineParams} headerExtra={modeSwitch} />
      ) : (
        <>
      <PageHeader
        icon={FileText}
        title={`${t("Report Tháng", "Monthly Report")} ${Number(monthM)}/${monthY} · ${channelTitle(brandName, platform, false)}`}
        description={
          <>
            {engine.description.split("{ads}").map((part, i, all) => (
              <React.Fragment key={i}>
                {part}
                {i < all.length - 1 && adsReportLink}
              </React.Fragment>
            ))}
          </>
        }
        actions={
          <>
            {modeSwitch}
            {langSwitch}
            <MonthPicker value={month} onChange={setMonth} />
            {report && (
              <span
                className={`inline-flex items-center gap-1 text-2xs font-bold px-2.5 py-1 rounded-full border ${
                  isPublished
                    ? "bg-emerald-950 text-emerald-300 border-emerald-800"
                    : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)]"
                }`}
              >
                {isPublished ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                {isPublished ? `${t("Đã Phát Hành", "Published")} ${report.publishedAt ? fmtDateVn(new Date(report.publishedAt).toLocaleDateString("sv-SE")) : ""}` : t("Bản Nháp", "Draft")}
              </span>
            )}
            {canManage && stored && !analysisOpen && (
              <>
                <button
                  onClick={() => handleExport("html")}
                  disabled={!!exportHost}
                  title="Tải report thành 1 file HTML độc lập để gửi brand (không dính link/giao diện app, bấm được tab và chuyển trang)"
                  className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5 disabled:opacity-60"
                >
                  {exportHost && exportKind === "html" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} {exportHost && exportKind === "html" ? "Đang đóng gói..." : "Tải HTML gửi brand"}
                </button>
                {View.pdf && (
                  <button
                    onClick={() => handleExport("pdf")}
                    disabled={!!exportHost}
                    title="Lưu report thành PDF gửi brand đọc trước họp: mỗi trang report là một trang PDF dài, không bị ngắt giữa biểu đồ hay bảng. Trong hộp thoại in chọn đích “Lưu dưới dạng PDF”."
                    className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {exportHost && exportKind === "pdf" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} {exportHost && exportKind === "pdf" ? "Đang dựng PDF..." : "Tải PDF gửi brand"}
                  </button>
                )}
              </>
            )}
            {canManage && !analysisOpen &&
              (isPublished ? (
                <button
                  onClick={handleUnpublish}
                  disabled={publishing}
                  className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Thu hồi về nháp
                </button>
              ) : (
                <button
                  onClick={handlePublish}
                  // 0133: phát hành = đóng sổ ⇒ chỉ sau khi hết tháng (DB cũng chặn).
                  disabled={publishing || building || month >= monthNowVn}
                  title={month >= monthNowVn ? "Phát hành là đóng sổ số của tháng — chỉ làm sau khi hết tháng." : undefined}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" /> {publishing ? "Đang phát hành..." : "Phát hành"}
                </button>
              ))}
          </>
        }
      >
        {/* Mẫu report: chỉ vai nội bộ thấy và đổi được; brand luôn thấy mẫu đã lưu của tháng. */}
        {canManage && stored && !loading && !snapLoading && (
          <div className="border-t border-[var(--border)] pt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs" data-testid="report-layout">
            <span className="text-[var(--text-muted)]">Mẫu gửi brand</span>
            <div className="inline-flex items-center gap-1 bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-1" role="group" aria-label="Mẫu gửi brand">
              {(["brand", "full"] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => {
                    setPreviewLayout(l);
                    setAnalysisTab(false);
                  }}
                  aria-pressed={brandLayout === l}
                  className={`min-h-6 px-3 py-1 rounded-lg text-xs font-bold ${brandLayout === l ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"}`}
                >
                  {l === "full" ? "Đầy đủ" : "Câu chuyện"}
                </button>
              ))}
            </div>
            {brandLayout === "brand" && (
              <div className="inline-flex items-center gap-1 bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-1" role="group" aria-label="Bản đang xem">
                {([false, true] as const).map((a) => (
                  <button
                    key={String(a)}
                    onClick={() => setAnalysisTab(a)}
                    aria-pressed={analysisOpen === a}
                    className={`min-h-6 px-3 py-1 rounded-lg text-xs font-bold ${analysisOpen === a ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"}`}
                  >
                    {a ? "Phân tích nội bộ" : "Report brand"}
                  </button>
                ))}
              </div>
            )}
            {brandLayout !== savedLayout && (
              <>
                <span className="text-[var(--text-muted)]">Đang xem thử, brand vẫn thấy mẫu {savedLayout === "brand" ? "Câu chuyện" : "Đầy đủ"}.</span>
                <button
                  onClick={() => void handleSaveLayout()}
                  disabled={savingLayout}
                  className="min-h-6 px-3 py-1 rounded-lg font-bold border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-elevated)] disabled:opacity-60"
                >
                  {savingLayout ? "Đang lưu..." : `Dùng mẫu ${brandLayout === "brand" ? "Câu chuyện" : "Đầy đủ"} cho tháng này`}
                </button>
              </>
            )}
          </div>
        )}
        {/* Số liệu chốt tới đâu + (ops) còn mới không — nói rõ report đang là ảnh chụp lúc nào. */}
        {stored && (canManage || isPublished) && !loading && !snapLoading && (
          <div className="border-t border-[var(--border)] pt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <span className="flex items-center gap-1.5 text-[var(--text)] font-semibold">
              <Database className="w-3.5 h-3.5 text-[var(--accent-text)]" /> {t("Số liệu chốt lúc", "Data as of")} {fmtStamp(stored.computedAt)}
            </span>
            <span className="text-[var(--text-muted)]">{engine.coverage(stored.snapshot as AnySnapshot)}</span>
            {canManage && (
              <span className="ml-auto flex items-center gap-3">
                {freshness &&
                  (upToDate ? (
                    <span className="text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đã mới nhất
                    </span>
                  ) : (
                    <span className="text-amber-300 font-semibold">
                      Có thay đổi từ lần chốt: {freshness.changes.join(" · ")}
                    </span>
                  ))}
                <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)]" title="Report chỉ lấy ca và số theo ngày tới ngày này (vd chốt số ngày 25). Để trống = tới ngày mới nhất có số. Đổi ngày là dựng lại số liệu ngay.">
                  Chốt số tới
                  <input
                    type="date"
                    aria-label="Chốt số tới ngày"
                    value={storedCutoff ?? ""}
                    min={monthStartIso}
                    max={monthEndIso2}
                    disabled={building}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      if (v !== storedCutoff && (!v || (v >= monthStartIso && v <= monthEndIso2))) void handleCreateOrRefresh(v);
                    }}
                    className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] text-xs disabled:opacity-60"
                  />
                  {storedCutoff && (
                    <button onClick={() => void handleCreateOrRefresh(null)} disabled={building} className="underline hover:opacity-80 disabled:opacity-60">
                      Bỏ mốc
                    </button>
                  )}
                </label>
                <button
                  onClick={() => void handleCreateOrRefresh()}
                  disabled={building}
                  className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 disabled:opacity-60 ${
                    freshness && !upToDate
                      ? "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
                      : "border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${building ? "animate-spin" : ""}`} />
                  {building ? "Đang cập nhật..." : isPublished ? "Cập nhật & phát hành lại" : "Cập nhật số liệu"}
                </button>
              </span>
            )}
          </div>
        )}
      </PageHeader>

      {errorMsg && (
        <div className="p-3 bg-red-950/80 border border-red-800/50 rounded-xl text-red-300 text-xs font-semibold">{errorMsg}</div>
      )}
      {canManage && staleBlocker && errorMsg !== staleBlocker && (
        <div className="p-3 bg-[var(--surface-elevated)] border border-[var(--border)] rounded-xl text-[var(--danger)] text-xs font-semibold" data-testid="stale-insight-warn">{staleBlocker}</div>
      )}

      {/* FIX L4 (audit 2026-08-21): banner này là cảnh báo cho Ops tự đối soát trước khi phát hành,
          không phải nội dung cho brand — trước đây hiện cho mọi role kể cả brand, khiến brand đọc
          nhầm câu "đối soát trước khi phát hành report cho khách" như đang nói với chính họ. */}
      {canManage && storedCutoff && cutoffGaps.length > 0 && (
        <div className="p-3 bg-amber-950/80 border border-amber-800/50 rounded-xl text-amber-200 text-xs flex gap-2" data-testid="cutoff-gaps">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <b>Mốc chốt số {cutoffLabel(storedCutoff)}:</b> {cutoffGapText(cutoffGaps, storedCutoff)}
          </span>
        </div>
      )}
      {canManage && unreconciledSessions.length > 0 && (
        <div className="p-4 bg-amber-950/80 border border-amber-800/50 rounded-xl space-y-2">
          <div className="flex items-center gap-2 text-amber-200 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            {unreconciledSessions.length} Phiên Live Completed Trong Tháng Chưa Đối Soát Với {platform}
          </div>
          <p className="text-2xs text-amber-300">
            {manualOnly.length > 0 && `${manualOnly.length} phiên là số talent tự khai, chưa được xác thực. `}
            {snapshotOnly > 0 && `${snapshotOnly} phiên đã có số liệu lúc giao ca nhưng ${platform} còn cập nhật đơn/hoàn/huỷ sau đó. `}
            Đối soát trước khi phát hành report cho khách — vào Dữ Liệu Gốc → file {profileOf(platform).reconciliationFile}, tải lên file rồi bấm Áp dụng ở mục Đối soát số liệu.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {unreconciledSessions.slice(0, 12).map((s) => (
              <span key={s.id} className="text-2xs font-mono bg-amber-900/60 text-amber-200 px-2 py-0.5 rounded border border-amber-800/50">
                {fmtDateVn(s.date)} {s.startTime.slice(0, 5)} · {s.hostName || "chưa gán host"}
              </span>
            ))}
            {unreconciledSessions.length > 12 && (
              <span className="text-2xs text-amber-300">+{unreconciledSessions.length - 12} khác</span>
            )}
          </div>
        </div>
      )}

      {loading || snapLoading ? (
        <div className="flex items-center justify-center py-12 text-[var(--text-faint)] text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> {t("Đang tải report...", "Loading report...")}
        </div>
      ) : (
        <>
          {/* FIX L4 (audit 2026-08-21): GMV/Host Performance/Top SKU tính live từ session, không theo
              trạng thái report — trước đây brand mở tab là thấy số liệu vận hành ngay cả khi report
              còn là bản nháp chưa phát hành. Ops/CEO/Admin vẫn cần xem live để soát trước khi phát hành,
              chỉ chặn với brand cho tới khi report được phát hành chính thức. */}
          {canManage && !stored ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center space-y-3">
              <Database className="w-8 h-8 mx-auto text-[var(--text-faint)]" />
              <div className="text-sm font-bold text-[var(--text)]">Tháng {fmtMonth(month)} chưa tạo report {platform}</div>
              <p className="text-xs text-[var(--text-muted)] max-w-xl mx-auto">
                {engine.createHint} Sau đó mở report chỉ đọc số đã chốt; khi có ca đối soát
                thêm hay file mới, bấm "Cập nhật số liệu".
              </p>
              <button
                onClick={() => void handleCreateOrRefresh()}
                disabled={building}
                className="px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-bold rounded-xl shadow inline-flex items-center gap-2"
              >
                {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                {building ? "Đang tổng hợp..." : "Tạo report"}
              </button>
            </div>
          ) : (canManage || isPublished) && stored ? (
            <>
          {/* Report Tháng redesign (2026-08-22) — tabbed, skin đen-vàng cố định cho tài liệu gửi
              brand, thay toàn bộ khối Overview/Host Performance/Top SKU/Deep Dive cũ. Xem note thiết
              kế trong MonthlyReportTabs.tsx (nguồn dữ liệu từng tab, giới hạn phạm vi). */}
          <Suspense
            fallback={
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-12 flex items-center justify-center gap-3 text-[var(--text-muted)]">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-xs font-bold">{t("Đang tải biểu đồ báo cáo...", "Loading report charts...")}</span>
              </div>
            }
          >
            <StaleInsightContext.Provider value={registerStale}>
            <View.Render
              key={`${shownLang}|${shownLayout}`}
              layout={shownLayout}
              brandId={brandId}
              brandName={brandName}
              month={month}
              snapshot={stored.snapshot as AnySnapshot}
              report={report}
              canManage={canManage}
              onReportChange={setReport}
              liveSessions={sessions}
              shiftSlots={shiftSlots}
              scope={reportScope}
            />
            </StaleInsightContext.Provider>
          </Suspense>

            </>
          ) : isPublished ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center text-[var(--text-faint)] text-sm">
              {t(`Report ${platform} tháng ${fmtMonth(month)} đã phát hành nhưng chưa có số liệu chốt — liên hệ Ops để cập nhật.`, `The ${platform} report for ${fmtMonth(month)} is published but has no data yet — please contact YFB Ops.`)}
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center text-[var(--text-faint)] text-sm">
              {t(`Report ${platform} tháng ${fmtMonth(month)} chưa được phát hành. Số liệu vận hành sẽ hiển thị khi Ops/CEO/Admin phát hành report.`, `The ${platform} report for ${fmtMonth(month)} has not been published yet. Figures will appear once YFB publishes the report.`)}
            </div>
          )}

        </>
      )}
        </>
      )}
      {exportHost && stored &&
        createPortal(
          <RtSkinContext.Provider value={exportKind === "pdf" ? "theme" : "yfb"}>
          <Suspense fallback={null}>
            <View.Render key={shownLang} layout={brandLayout} brandId={brandId} brandName={brandName} month={month} snapshot={stored.snapshot as AnySnapshot} report={report} canManage={false} forBrand onReportChange={setReport} liveSessions={sessions} shiftSlots={shiftSlots} scope={reportScope} />
          </Suspense>
          </RtSkinContext.Provider>,
          exportHost
        )}
    </div>
  );
};
