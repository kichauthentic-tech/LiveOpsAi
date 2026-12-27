import React, { useEffect, useMemo, useRef, useState } from "react";
import { fmtPeriodLabel } from "../../lib/format";
import { BrandDataRawImport, BrandDataRawRow, DataRawReportType, UserRole, LiveSession, Talent } from "../../types";
import { parseDataRawExcel, preloadSpreadsheetReader, ParsedDataRawImport } from "../../lib/dataraw/parseDataRawExcel";
import { dataRawImportsRead, fetchDataRawRows, fetchDataRawRowsForView, createOrReplaceDataRawImport, resolveReplaceTarget, deleteDataRawImport } from "../../lib/db/brandDataRaw";
import type { TabPrefetchCtx } from "../../lib/db/prefetch";
import { Database, Upload, FileSpreadsheet, AlertTriangle, Trash2, Search, ChevronDown, ChevronRight } from "lucide-react";
import { BackfillFromRooms } from "./BackfillFromRooms";
import { ReconciliationPanel } from "./ReconciliationPanel";
import { SNAPSHOT_FILE_TYPE } from "../../lib/liveSnapshot/extractRooms";
import { importReconciliationFromParsed } from "../../lib/db/liveReconciliation";
import { errorMessage } from "../../lib/errorMessage";
import { useConfirm } from "../../hooks/useConfirm";
import { platformOf } from "../../lib/reportPlatform";
import { liveListNeedsMerge, mergeShopeeLiveList } from "../../lib/dataraw/shopeeFiles";
import { mergeStockHistory } from "../../lib/dataraw/stockHistory";
import { AFF_ORDERS_HINT } from "../../lib/dataraw/affiliateOrders";
import { CAMPAIGN_HINT, CAMPAIGN_LABEL } from "../../lib/dataraw/platformCampaigns";
import { ShopeeShopPanel } from "./ShopeeShopPanel";
import { profileOf } from "../../lib/platforms/profiles";
import { PageHeader } from "../common/PageHeader";

interface BrandDataRawProps {
  /** Sàn của workspace (07/10): chỉ hiện 6 loại file TikTok hoặc 4 loại file Shopee, không còn nút chuyển sàn trong màn. */
  platform: "TikTok" | "Shopee";
  brandId: string;
  brandName: string;
  currentRole: UserRole;
  // Nạp bù ca từ file Creator-Live-Performance (0086) — cần danh sách ca + talent để biết room nào
  // đã có ca và để gán host; onSessionsChanged nạp lại ca sau khi sinh/gán.
  sessions: LiveSession[];
  talents: Talent[];
  /** Ca/talent đã nạp xong chưa. Màn mở ngay khi có brand + kênh (không đợi 1.500 ca); khối cần ca (Nạp bù, Đối soát)
   *  chờ cờ này thay vì vẽ "0 ca" giả. */
  coreReady: boolean;
  onSessionsChanged: () => Promise<void>;
}

const REPORT_TABS: { id: DataRawReportType; label: string; hint: string }[] = [
  { id: "shop_promotion", label: "Khuyến Mãi", hint: 'Export "Shop Promotion List" từ TikTok Shop Seller Center.' },
  { id: "product_list", label: "Sản Phẩm", hint: 'Export "Product List" từ TikTok Shop Seller Center.' },
  {
    id: "creator_live_performance",
    label: "Creator Live Performance",
    hint: 'Export "Creator-Live-Performance" từ TikTok Creator Center — nguồn chính cho GMV/CTR/CTOR Livestream trong Report Tháng (thay thế Live Analysis).'
  },
  { id: "live_analysis", label: "Live Analysis", hint: 'Export "Live Analysis" từ TikTok Shop Seller Center ở chế độ mặc định (chỉ tài khoản shop) — cột đối chiếu của Report Tuần. Phiên của creator affiliate tải lên ở tab "Live Analysis — Affiliate".' },
  { id: "affiliate_live_analysis", label: "Live Analysis — Affiliate", hint: 'Export "Live Analysis" từ TikTok Shop Seller Center ở chế độ xem creator affiliate (cùng định dạng, mỗi dòng là một phiên live của một creator affiliate) — nguồn cho trang Affiliate và mục Affiliate của Chốt tháng.' },
  { id: "shop_analytics", label: "Shop Analytics", hint: 'Export "Shop Analytics — Key metrics" từ TikTok Shop Seller Center.' },
  { id: "live_performance_core_stats", label: "Live Performance", hint: 'Export "Live Performance Core Stats" từ TikTok Shop Seller Center — GMV LIVE theo ngày. Report Tháng KHÔNG dùng (từ 2026-09-29): file này cộng cả live của creator affiliate nên không phải số agency; chỉ lưu để tra cứu.' },
  { id: "tiktok_stock_history", label: "Tồn kho", hint: "File \"ton-kho_TikTok_….csv\" do Claude lấy từ Quản lý hàng có sẵn khi bạn nhắn \"cập nhật số liệu\". TikTok chỉ giữ lịch sử kho 1 tháng." },
  { id: "tiktok_orders", label: "Đơn hàng", hint: 'Đơn hàng → Quản lý đơn hàng → Bộ lọc "Thời gian đã tạo" đúng một tháng → Xuất (file "Tất cả đơn hàng-….csv"). App đếm ngay trên máy bạn, chỉ lưu số đếm, không lưu tên, số điện thoại, địa chỉ khách.' },
  { id: "tiktok_settlement", label: "Phí sàn", hint: 'Tài chính → Giao dịch → Đã quyết toán, chọn đúng một tháng → Xuất (file "income_….xlsx"). Chỉ lưu tổng từng loại phí, dùng ở Analytics.' },
  { id: "product_card_traffic_stats", label: "Nguồn khách", hint: 'File "nguon-khach_TikTok_….csv" do Claude lấy khi bạn nhắn "cập nhật số liệu".' },
  { id: "tiktok_customers", label: "Khách hàng", hint: 'File "khach-hang_TikTok_….csv" do Claude lấy khi bạn nhắn "cập nhật số liệu".' },
  { id: "tiktok_affiliate_orders", label: "Đơn affiliate", hint: AFF_ORDERS_HINT },
  { id: "transaction_analysis_creator_list", label: "Creator affiliate", hint: 'Số liệu phân tích → Liên kết → Hiệu suất, bảng Chi tiết, tab Nhà sáng tạo → chọn kỳ từ ngày 1 của tháng → Xuất (file "Transaction_Analysis_Creator_List_….xlsx"). Giữ nguyên tên file, kỳ được đọc từ tên file.' },
  { id: "tiktok_affiliate_videos", label: "Video affiliate", hint: 'Cùng chỗ với file Creator affiliate, tab Video → Xuất (file "Transaction_Analysis_Video_List_….xlsx").' },
  { id: "tiktok_affiliate_lives", label: "Live affiliate", hint: 'Cùng chỗ với file Creator affiliate, tab Buổi LIVE → Xuất (file "Transaction_Analysis_Live_List_….xlsx").' },
  { id: "tiktok_campaigns", label: CAMPAIGN_LABEL, hint: CAMPAIGN_HINT }
];

// 4 file Shopee Seller Centre (Shopee Live) — nguồn của Report Tháng Shopee và của đối soát ca Shopee (0139).
const SHOPEE_TABS: { id: DataRawReportType; label: string; hint: string }[] = [
  { id: "shopee_overview", label: "Tổng quan tháng", hint: 'Export "overview-v2…csv" từ Shopee Seller Centre (Dữ liệu Live → Tổng quan, chọn đúng một tháng) — Sales, Viewers, ATC, Product Impressions/Clicks, Traffic Source, Coins/Voucher của live cả tháng.' },
  { id: "shopee_daily", label: "Theo ngày", hint: 'Export "export-sc__1m_…csv" từ Shopee Seller Centre — mỗi ngày một dòng (Sales đặt/xác nhận, Orders, Viewers, ATC, CTR, GPM…). Một file một tháng.' },
  { id: "shopee_live_list", label: "Live List", hint: 'Export "…live_stream_list_export…xlsx" từ Shopee Seller Centre — mỗi phiên live một dòng: Start Time, Duration, Viewers, ATC, Orders, Items Sold, Sales. Dùng cho Report Shopee VÀ để đối soát ca Shopee — tải lên ở đây là tự tạo lần đối soát ngay bên dưới.' },
  { id: "shopee_product_list", label: "Sản phẩm (Shopee)", hint: 'Export "…live_product_list_export…xlsx" từ Shopee Seller Centre — mỗi sản phẩm bán trong live một dòng (Product Clicks, ATC, Orders, Sales).' }
];
// Mọi loại file; workspace chỉ hiện loại của sàn đang xem (hồ sơ sàn `dataRawTypes`) — không lẫn file hai sàn.
const ALL_TABS = [...REPORT_TABS, ...SHOPEE_TABS];

function fmtCell(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  return String(v);
}

// Shape sinh ra bởi parseDataRawExcel (lib/dataraw/parseDataRawExcel.ts:160-161), lưu nguyên vào
// cột `summary` (Record<string, unknown> — kiểu rộng ở tầng DB vì summary khác nhau theo report type).
interface DataRawImportSummary {
  totals?: Record<string, unknown>;
  changePct?: Record<string, unknown>;
}

// "YYYY-MM-DD" -> "YYYY-MM", dùng periodStart nếu có (đúng tháng report thật), fallback importedAt
// khi file không đọc được kỳ — vẫn gộp được theo tháng upload thay vì rơi hết vào 1 nhóm "không rõ".
function groupMonthKey(imp: BrandDataRawImport): string {
  return (imp.periodStart || imp.importedAt).slice(0, 7);
}

// Mọi tháng mà batch PHỦ, không chỉ tháng của periodStart. Cần cho panel "Nạp bù ca từ file":
// từ 2026-09-22 ops upload Creator-Live-Performance bằng 1 file trải nhiều tháng (bản export theo
// từng tháng hay rụng phiên ngày đầu tháng — xem docs/WORKSPACE_HISTORY.md), nên gom theo periodStart sẽ
// chỉ cho chọn đúng tháng 6 và không nạp bù được ca của 7/8/9.
function monthsCoveredBy(imports: BrandDataRawImport[]): string[] {
  const out = new Set<string>();
  for (const imp of imports) {
    const from = (imp.periodStart || imp.importedAt).slice(0, 7);
    const to = (imp.periodEnd || imp.periodStart || imp.importedAt).slice(0, 7);
    let [y, m] = from.split("-").map(Number);
    for (let guard = 0; guard < 120; guard++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      out.add(key);
      if (key >= to) break;
      if (++m > 12) { m = 1; y++; }
    }
  }
  return Array.from(out).sort((a, b) => (a < b ? 1 : -1));
}

// Tháng của khối Nạp bù = tháng file phủ + tháng brand đã có ca trong lịch. Tháng đang chạy chưa có file nào phủ
// (CROCS T10, 07/10) vẫn phải chọn được để gán host/trợ live cho ca đã có; bước 1 (sinh ca từ room) chỉ ra 0 room.
function backfillMonths(imports: BrandDataRawImport[], sessions: LiveSession[], brandId: string): string[] {
  const out = new Set(monthsCoveredBy(imports));
  for (const s of sessions) if (s.brandId === brandId && s.date) out.add(s.date.slice(0, 7));
  return Array.from(out).sort((a, b) => (a < b ? 1 : -1));
}

function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `Tháng ${parseInt(m, 10)}/${y}`;
}

// Ưu tiên hiển thị periodStart/periodEnd đã parse (gọn, đúng định dạng vi-VN) — chỉ fallback về
// chuỗi periodLabel thô (nguyên văn dòng meta trong file) khi không parse được ngày.
function formatPeriodShort(imp: BrandDataRawImport): string {
  if (imp.periodStart && imp.periodEnd) {
    const short = (d: string) => { const [, m, day] = d.split("-"); return `${day}/${m}`; };
    return `${short(imp.periodStart)} – ${short(imp.periodEnd)}/${imp.periodEnd.slice(0, 4)}`;
  }
  return imp.periodLabel ? fmtPeriodLabel(imp.periodLabel) : "(không rõ kỳ)";
}

// Ops/CEO/Admin dùng để dựng report tháng + đối soát — brand không có role đăng nhập vào phần
// này (theo quyết định thiết kế: report tháng chỉ export ra ngoài, không có brand-facing access).
const CAN_MANAGE: UserRole[] = ["ceo", "admin", "operations"];

const NO_IMPORTS: BrandDataRawImport[] = [];

// Danh sách batch của loại mặc định — nạp trước trong lúc chờ đợt nạp chung (lib/db/prefetch.ts).
const DEFAULT_REPORT_TYPE: DataRawReportType = "shop_promotion";
export function prefetchBrandDataRaw({ brandId }: TabPrefetchCtx): void {
  if (brandId) dataRawImportsRead.prefetch(brandId, DEFAULT_REPORT_TYPE);
}

export const BrandDataRaw: React.FC<BrandDataRawProps> = ({ platform, brandId, brandName, currentRole, sessions: allSessions, talents, coreReady, onSessionsChanged }) => {
  const confirm = useConfirm();
  const canManage = CAN_MANAGE.includes(currentRole);
  const prof = profileOf(platform);
  const visibleTabs = ALL_TABS.filter((t) => prof.dataRawTypes.includes(t.id));
  const [activeType, setActiveType] = useState<DataRawReportType>(visibleTabs[0]?.id ?? DEFAULT_REPORT_TYPE);
  // Sàn có file cả shop (Shopee, 0193) chia 2 nhóm riêng: file LIVE (đối soát ca + report LIVE) và file cả shop (report whole shop).
  const [section, setSection] = useState<"live" | "shop">("live");
  // Nạp bù ca chỉ cho ca đúng sàn của workspace.
  const sessions = useMemo(() => allSessions.filter((s) => platformOf(s) === platform), [allSessions, platform]);
  // Danh sách kèm khoá của mục nó thuộc về. Khoá khác mục đang mở ⇒ coi như chưa về (đổi mục là danh sách cũ hết hiệu lực
  // ngay). `items: null` = tải lỗi.
  const scopeKey = `${brandId}|${activeType}`;
  const [importList, setImportList] = useState<{ key: string; items: BrandDataRawImport[] | null } | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const loadedImports = importList?.key === scopeKey ? importList.items : null;
  const listFailed = importList?.key === scopeKey && importList.items === null;
  const imports = loadedImports ?? NO_IMPORTS;
  // Mục đang mở, để việc chạy lâu (đọc file, lưu) biết người dùng đã sang mục khác chưa.
  const scopeRef = useRef(scopeKey);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rows, setRows] = useState<BrandDataRawRow[]>([]);
  const [parsedPreview, setParsedPreview] = useState<ParsedDataRawImport | null>(null);
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [reconKey, setReconKey] = useState(0);
  const [reconBusyId, setReconBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const replace = resolveReplaceTarget(loadedImports, { brandId, reportType: activeType }, parsedPreview?.periodStart);
  const replaceTarget = parsedPreview ? replace.target : undefined;
  // File mỗi sàn dùng để ĐỐI SOÁT ca (một dòng mỗi phiên live) — cũng là file giao ca: up ở loại này là tự tạo lần đối soát, không up lần hai.
  const isReconType = activeType === SNAPSHOT_FILE_TYPE[platform];
  const mergeLiveList = activeType === "shopee_live_list" && !!parsedPreview && liveListNeedsMerge(replaceTarget, parsedPreview);
  // Tồn kho: hai lần chạy trong tháng (ngày 15, ngày 1) nối vào nhau, ngày cũ TikTok đã xoá vẫn giữ.
  const mergeStock = activeType === "tiktok_stock_history" && !!parsedPreview && !!replaceTarget;
  const mergeSaved = mergeLiveList || mergeStock;
  const brandSessions = useMemo(() => allSessions.filter((s) => s.brandId === brandId), [allSessions, brandId]);

  const activeTab = ALL_TABS.find((t) => t.id === activeType)!;

  useEffect(() => { preloadSpreadsheetReader(); }, []);
  useEffect(() => {
    scopeRef.current = scopeKey;
    setExpandedId(null);
    setRows([]);
    setParsedPreview(null);
    setFileName("");
    setError(null);
    setNotice(null);
  }, [scopeKey]);
  useEffect(() => {
    let alive = true;
    const key = `${brandId}|${activeType}`;
    dataRawImportsRead.take(brandId, activeType)
      .then((list) => {
        if (!alive) return;
        setImportList({ key, items: list });
        // Mặc định chỉ mở nhóm tháng gần nhất — nhiều tháng/năm dữ liệu sẽ không bị tràn màn hình.
        setExpandedGroups(list.length > 0 ? new Set([groupMonthKey(list[0])]) : new Set());
      })
      .catch((e) => {
        if (!alive) return;
        setImportList({ key, items: null });
        setError(errorMessage(e, "Không tải được danh sách lần nhập."));
      });
    return () => { alive = false; };
  }, [brandId, activeType, listVersion]);

  useEffect(() => {
    if (!expandedId) { setRows([]); return; }
    let alive = true;
    setLoading(true);
    fetchDataRawRowsForView(expandedId)
      .then((r) => alive && setRows(r))
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => setLoading(false));
    return () => { alive = false; };
  }, [expandedId]);

  const handleFile = async (file: File) => {
    setError(null);
    try {
      const parsed = await parseDataRawExcel(file, activeType);
      if (scopeRef.current !== scopeKey) return; // đã sang mục khác trong lúc đọc file: bỏ, không để file loại này nằm ở mục kia
      if (parsed.rows.length === 0) throw new Error("Không đọc được dòng dữ liệu nào từ file.");
      setFileName(file.name);
      setParsedPreview(parsed);
    } catch (e) {
      if (scopeRef.current !== scopeKey) return;
      setError(errorMessage(e, "Không đọc được file."));
      setParsedPreview(null);
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedPreview || !replace.ready) return;
    const stillHere = () => scopeRef.current === scopeKey;
    // Lỗi về sau khi đã sang mục khác thì ghi rõ của mục nào.
    const fail = (msg: string) => setError(stillHere() ? msg : `${activeTab.label}: ${msg}`);
    setLoading(true);
    setError(null);
    try {
      // Live List Shopee lệch kỳ với bản cùng tháng ⇒ ghép dòng cũ + file mới (không xoá phiên của bản cũ). Đối soát vẫn chạy trên đúng file vừa up.
      const toSave = mergeLiveList
        ? mergeShopeeLiveList((await fetchDataRawRows(replaceTarget!.id)).map((r) => r.raw), parsedPreview)
        : mergeStock
          ? mergeStockHistory((await fetchDataRawRows(replaceTarget!.id)).map((r) => r.raw), parsedPreview)
          : parsedPreview;
      const batch = await createOrReplaceDataRawImport(brandId, activeType, fileName, toSave, replaceTarget?.id);
      setImportList((prev) => (prev?.key === scopeKey && prev.items
        ? { key: scopeKey, items: prev.items.some((i) => i.id === batch.id) ? prev.items.map((i) => (i.id === batch.id ? batch : i)) : [batch, ...prev.items] }
        : prev));
      const justParsed = parsedPreview;
      const justName = fileName;
      if (stillHere()) {
        setExpandedGroups((prev) => new Set(prev).add(groupMonthKey(batch)));
        setParsedPreview(null);
        setFileName("");
        setExpandedId(batch.id);
      }
      // File đối soát của sàn: tạo luôn lần đối soát từ CHÍNH dữ liệu vừa đọc. Lỗi ở bước này không làm mất lần import đã lưu.
      if (isReconType) {
        try {
          await importReconciliationFromParsed(justName, justParsed, brandId, platform);
          setReconKey((k) => k + 1);
          if (stillHere()) setNotice("Đã lưu vào Dữ Liệu Gốc và tạo lần đối soát — xem danh sách khớp ca ở mục Đối soát số liệu ngay bên dưới rồi bấm Áp dụng.");
        } catch (e) {
          fail(`Đã lưu vào Dữ Liệu Gốc, nhưng chưa tạo được lần đối soát: ${errorMessage(e)}. Bấm "Đối soát" ở lần tải này trong Lịch Sử Import để thử lại.`);
        }
      }
    } catch (e) {
      fail(errorMessage(e, "Không tạo được import."));
    } finally {
      setLoading(false);
    }
  };

  // Tạo lần đối soát từ một lần tải ĐÃ LƯU (không cần up lại file): dựng lại parsed từ columns + dòng đã lưu.
  const handleReconcileImport = async (imp: BrandDataRawImport) => {
    setReconBusyId(imp.id);
    setError(null);
    setNotice(null);
    try {
      const saved = await fetchDataRawRows(imp.id);
      const parsed: ParsedDataRawImport = {
        periodLabel: imp.periodLabel,
        periodStart: imp.periodStart,
        periodEnd: imp.periodEnd,
        columns: imp.columns,
        rows: saved.map((r) => r.raw)
      };
      await importReconciliationFromParsed(imp.fileName, parsed, brandId, platform);
      setReconKey((k) => k + 1);
      setNotice(`Đã tạo lần đối soát từ ${formatPeriodShort(imp)} — xem danh sách khớp ca ở mục Đối soát số liệu ngay bên dưới.`);
    } catch (e) {
      setError(errorMessage(e, "Không tạo được lần đối soát."));
    } finally {
      setReconBusyId(null);
    }
  };

  const handleDelete = async (importId: string) => {
    if (!(await confirm("Xoá import này? Toàn bộ dòng dữ liệu đi kèm sẽ mất, không khôi phục được.", { danger: true }))) return;
    try {
      await deleteDataRawImport(importId);
      setImportList((prev) => (prev?.items ? { ...prev, items: prev.items.filter((i) => i.id !== importId) } : prev));
      if (expandedId === importId) setExpandedId(null);
    } catch (e) {
      setError(errorMessage(e, "Không xoá được import."));
    }
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const needle = search.trim().toLowerCase();
    return rows.filter((r) => Object.values(r.raw).some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(needle)));
  }, [rows, search]);

  // Nhóm theo tháng, giữ thứ tự tháng mới nhất trước (imports đã fetch order by imported_at desc,
  // nhưng nhóm theo periodStart nên sort lại nhóm theo key để đúng dù thứ tự trong nhóm là gì).
  const groups = useMemo(() => {
    const map = new Map<string, BrandDataRawImport[]>();
    imports.forEach((imp) => {
      const key = groupMonthKey(imp);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(imp);
    });
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [imports]);

  if (!canManage) {
    return (
      <div className="bg-[var(--surface)] p-6 rounded-2xl border border-[var(--border)] text-sm text-[var(--text-muted)]">
        Bạn không có quyền xem/nhập dữ liệu gốc cho brand này.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 10/10: thẻ đầu trang chung + tab loại file nằm trong thẻ (trước là tiêu đề trần + dải tab rời).
          Import và Lịch sử import KHÔNG chia 2 cột: sau khi chọn file, khối Import hiện bảng xem trước
          rộng theo số cột của file — chia đôi thì bảng đó phải cuộn ngang. */}
      <PageHeader
        icon={Database}
        title={`Dữ Liệu Gốc — ${brandName}`}
        description={<>Nơi lưu nguyên trạng report Excel tải tay từ {prof.sellerCenterLabel} mỗi tuần/tháng (workspace này chỉ có file của sàn {platform}). Đây là cơ sở để dựng report + đối soát cuối tháng, sau này cần tra chỉ số nào chỉ cần mở lại import đúng kỳ. Tải lại file trong cùng một tháng sẽ thay bản cũ của tháng đó {prof.dataRawReplaceNote}.</>}
      >
        {prof.wholeShopFiles && (
          <div className="flex flex-wrap gap-2 mb-2">
            {([["live", "File LIVE"], ["shop", "File cả shop"]] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setSection(id)}
                className={`text-xs font-bold px-3 py-1.5 rounded-xl border ${
                  section === id ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {section === "live" && (
        <div className="flex flex-wrap gap-2">
            {visibleTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveType(t.id)}
                className={`text-xs font-bold px-3 py-1.5 rounded-xl border ${
                  activeType === t.id ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </PageHeader>

      {prof.wholeShopFiles && section === "shop" ? (
        <ShopeeShopPanel key={brandId} brandId={brandId} brandName={brandName} canManage={canManage} />
      ) : (
      <>
      {error && (
        <div className="bg-red-950/40 border border-red-800/50 text-red-400 text-xs font-semibold p-3 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {notice && (
        <div className="bg-emerald-950/30 border border-emerald-800/50 text-emerald-400 text-xs font-semibold p-3 rounded-xl">{notice}</div>
      )}

      {/* Upload */}
      <div className="bg-[var(--surface)] p-6 rounded-2xl border border-[var(--border)] shadow-sm space-y-4">
        <h3 className="font-bold text-[var(--text)] text-sm flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Import File — {activeTab.label}
        </h3>
        <p className="text-xs text-[var(--text-muted)]">{activeTab.hint}</p>

        {!parsedPreview ? (
          <label className="border-2 border-dashed border-[var(--border)] bg-[var(--surface-elevated)]/40 p-4 rounded-xl text-center flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--surface-hover)] block">
            <Upload className="w-4 h-4 text-[var(--text-muted)]" />
            <p className="font-bold text-[var(--text)] text-xs">Kéo & Thả hoặc Chọn File {prof.dataRawAcceptLabel}</p>
            <input
              type="file"
              accept={prof.dataRawAccept}
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />
          </label>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[var(--text)]">
              Đã đọc <span className="text-emerald-500">{parsedPreview.rows.length}</span> dòng, <span className="text-emerald-500">{parsedPreview.columns.length}</span> cột từ <span className="italic">{fileName}</span>
              {parsedPreview.periodLabel && <> — kỳ: <span className="text-[var(--text)]">{fmtPeriodLabel(parsedPreview.periodLabel)}</span></>}
            </p>

            {!replace.ready && !listFailed && (
              <p className="text-xs text-[var(--text-muted)]">Đang tải danh sách...</p>
            )}
            {replaceTarget && mergeLiveList && (
              <div className="bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold p-3 rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                <span>Đã có {fmtPeriodLabel(replaceTarget.periodLabel ?? "")} ({replaceTarget.rowCount} phiên) ⇒ sẽ <span className="underline">GHÉP</span>, phiên trùng giờ lấy số file mới.</span>
              </div>
            )}
            {mergeStock && (
              <p className="text-xs text-[var(--text-muted)]">Ghép vào tồn kho đã lưu của tháng này, không xoá ngày cũ.</p>
            )}
            {replaceTarget && !mergeSaved && (
              <div className="bg-amber-950/40 border border-amber-800/50 text-amber-400 text-xs font-semibold p-3 rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Đã có import tháng này ({replaceTarget.rowCount} dòng, tải lúc {new Date(replaceTarget.importedAt).toLocaleString("vi-VN")}) — xác nhận sẽ <span className="underline">THAY THẾ</span> toàn bộ bằng {parsedPreview.rows.length} dòng mới, không cộng dồn.</span>
              </div>
            )}

            <div className="max-h-52 overflow-auto border border-[var(--border)] rounded-xl">
              <table className="text-2xs whitespace-nowrap">
                <thead className="bg-[var(--surface-elevated)] sticky top-0">
                  <tr className="text-left text-[var(--text-muted)]">
                    {parsedPreview.columns.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {parsedPreview.rows.slice(0, 20).map((r, i) => (
                    <tr key={i} className="border-t border-[var(--border-muted)]">
                      {parsedPreview.columns.map((c) => <td key={c.key} className="p-2">{fmtCell(r[c.key])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsedPreview.rows.length > 20 && <p className="text-2xs text-[var(--text-faint)] p-2">...và {parsedPreview.rows.length - 20} dòng khác</p>}
            </div>
            <div className="flex gap-2">
              <button onClick={handleConfirmImport} disabled={loading || !replace.ready} className="bg-[var(--accent)] text-[var(--accent-contrast)] font-bold px-4 py-2 rounded-xl text-xs disabled:opacity-50">
                {loading ? "Đang lưu..." : mergeSaved ? "Xác Nhận Ghép Vào Tháng Này" : replaceTarget ? "Xác Nhận Ghi Đè Tháng Này" : "Xác Nhận Import"}
              </button>
              <button onClick={() => { setParsedPreview(null); setFileName(""); }} className="bg-[var(--surface-hover)] text-[var(--text-muted)] font-bold px-4 py-2 rounded-xl text-xs">
                Huỷ
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Hai khối này đọc danh sách ca: chờ ca về (cờ coreReady) thay vì hiện "0 ca". Đặt NGAY SAU khối Import (audit 14/11,
          điểm 9): trước đây chọn file ở dưới mà kết quả hiện ở trên nên thông báo phải viết "xem … phía trên". */}
      {!coreReady && isReconType && (
        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] text-xs text-[var(--text-muted)]">
          Đang tải danh sách ca để đối soát / nhập bổ sung — bạn vẫn có thể chọn file ở khung Import phía trên.
        </div>
      )}

      {/* Đối soát số liệu — gộp vào đây (07/10), cùng một lần up với Dữ Liệu Gốc */}
      {coreReady && isReconType && (
        <ReconciliationPanel
          brandId={brandId}
          brandName={brandName}
          platform={platform}
          sessions={brandSessions}
          reloadKey={reconKey}
          onApplied={onSessionsChanged}
        />
      )}

      {/* Nạp bù ca từ file — chỉ có ý nghĩa với file số liệu theo ca của sàn (TikTok Creator-Live-Performance, Shopee Live List; Shopee từ 0156) */}
      {coreReady && isReconType && (
        <BackfillFromRooms
          platform={platform}
          brandId={brandId}
          brandName={brandName}
          months={backfillMonths(imports, sessions, brandId)}
          sessions={sessions}
          talents={talents}
          onSessionsChanged={async () => { await onSessionsChanged(); setReconKey((k) => k + 1); }}
        />
      )}

      {/* Import history — nhóm theo tháng, chỉ nhóm gần nhất mở sẵn */}
      <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-sm space-y-2">
        <h4 className="font-bold text-[var(--text)] text-xs">Lịch Sử Import{loadedImports ? ` (${loadedImports.length})` : ""}</h4>
        {listFailed ? (
          <p className="text-xs text-[var(--text-muted)]">
            Chưa tải được danh sách.{" "}
            <button onClick={() => { setError(null); setImportList(null); setListVersion((v) => v + 1); }} className="font-bold text-[var(--accent-text)] hover:underline">Thử lại</button>
          </p>
        ) : !loadedImports ? (
          <p className="text-xs text-[var(--text-faint)]">Đang tải...</p>
        ) : groups.length === 0 ? (
          <p className="text-xs text-[var(--text-faint)]">Chưa có import nào cho loại report này.</p>
        ) : (
          <div className="space-y-1">
            {groups.map(([monthKey, groupImports]) => (
              <div key={monthKey} className="border border-[var(--border-muted)] rounded-xl overflow-hidden">
                <button
                  onClick={() => toggleGroup(monthKey)}
                  className="w-full flex items-center gap-2 px-3 py-2 bg-[var(--surface-elevated)]/60 hover:bg-[var(--surface-hover)] text-left"
                >
                  {expandedGroups.has(monthKey) ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                  <span className="text-xs font-bold text-[var(--text)]">{formatMonthLabel(monthKey)}</span>
                  <span className="text-2xs text-[var(--text-faint)]">· {groupImports.length} lần tải</span>
                </button>

                {expandedGroups.has(monthKey) && (
                  <div className="divide-y divide-[var(--border-muted)] px-3">
                    {groupImports.map((imp) => (
                      <div key={imp.id}>
                        <div className="flex items-center justify-between py-2 gap-2">
                          <button
                            onClick={() => setExpandedId(expandedId === imp.id ? null : imp.id)}
                            className="flex items-center gap-2 min-h-6 text-xs font-semibold text-[var(--text)] hover:text-[var(--accent)] flex-1 text-left min-w-0"
                          >
                            {expandedId === imp.id ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                            <span className="truncate">{formatPeriodShort(imp)}</span>
                            <span className="text-[var(--text-faint)] font-normal shrink-0">· {imp.rowCount} dòng · cập nhật {new Date(imp.importedAt).toLocaleDateString("vi-VN")}</span>
                          </button>
                          {isReconType && (
                            <button
                              onClick={() => void handleReconcileImport(imp)}
                              disabled={reconBusyId !== null}
                              title="Tạo lần đối soát từ lần tải này (không cần tải lại file)"
                              className="shrink-0 text-2xs font-bold px-2 py-1 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] disabled:opacity-40"
                            >
                              {reconBusyId === imp.id ? "Đang tạo..." : "Đối soát"}
                            </button>
                          )}
                          <button onClick={() => handleDelete(imp.id)} className="text-red-500/70 hover:text-red-500 shrink-0 p-1.5 rounded">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {expandedId === imp.id && (
                          <div className="pb-4 space-y-2">
                            {/* Chỉ Shop Analytics có khối tổng quan (totals/changePct). summary của
                                product_list là bản tổng hợp SKU cho Report Tháng — không hiện ở đây. */}
                            {imp.summary?.totals != null && (() => {
                              const summary = imp.summary as DataRawImportSummary;
                              const totals = summary.totals || {};
                              const changePct = summary.changePct || {};
                              return (
                              <div className="bg-[var(--surface-elevated)]/60 rounded-xl p-3 text-2xs overflow-x-auto">
                                <p className="font-bold text-[var(--text)] mb-1">Tổng Quan Dữ Liệu</p>
                                <table className="text-2xs whitespace-nowrap">
                                  <tbody>
                                    {Object.keys(totals).map((k) => (
                                      <tr key={k} className="border-t border-[var(--border-muted)]">
                                        <td className="p-1.5 text-[var(--text-muted)]">{k}</td>
                                        <td className="p-1.5 font-semibold text-[var(--text)]">{fmtCell(totals[k])}</td>
                                        <td className="p-1.5 text-[var(--text-faint)]">{fmtCell(changePct[k])}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              );
                            })()}

                            <div className="relative">
                              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--text-faint)]" />
                              <input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Tìm trong dữ liệu (tên sản phẩm, host...)..."
                                className="w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg pl-8 pr-3 py-1.5 text-2xs text-[var(--text)]"
                              />
                            </div>

                            <div className="max-h-96 overflow-auto border border-[var(--border)] rounded-xl">
                              {loading ? (
                                <p className="text-xs text-[var(--text-faint)] p-3">Đang tải...</p>
                              ) : (
                                <table className="text-2xs whitespace-nowrap">
                                  <thead className="bg-[var(--surface-elevated)] sticky top-0">
                                    <tr className="text-left text-[var(--text-muted)]">
                                      {imp.columns.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {filteredRows.map((r) => (
                                      <tr key={r.id} className="border-t border-[var(--border-muted)]">
                                        {imp.columns.map((c) => <td key={c.key} className="p-2">{fmtCell(r.raw[c.key])}</td>)}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                              {!loading && filteredRows.length === 0 && <p className="text-xs text-[var(--text-faint)] p-3">Không có dòng nào khớp.</p>}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
};
