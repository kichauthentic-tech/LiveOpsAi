import type { DataRawReportType, LiveSession } from "../../types";
import { platformOf, type ReportPlatform } from "../reportPlatform";
import { SHOPEE_TIMELINE, TIKTOK_TIMELINE, type TimelineSpec } from "../timeline/spec";
import { fmtKeyMetric, KEY_METRIC_GROUPS, KEY_METRICS, keyMetricsOfSessions, keyMetricValue, type KeyMetricKey, type KeyMetrics } from "../report/keyMetrics";
import { byHost, splitUnassignedHost } from "../performance/hostPerformance";
import { driverBreakdown, DRIVER_LABEL, type LiveStats } from "../report/monthlyReportInsights";
import { METRIC, METRIC_SHOPEE, metricFor } from "../metricGlossary";
import { liveFunnelLite, shopeeFunnelLite, type LiveFunnelLite, type LikeForLike, type FunnelCv } from "../performance/channelHealth";
import { byHostShopee, splitUnassignedShopee } from "../performance/shopeeHostPerformance";
import { fmtShopeeMetric, SHOPEE_DRIVER_LABEL, SHOPEE_METRIC_GROUPS, SHOPEE_METRICS, shopeeDriverBreakdown, shopeeKeyMetricsOfSessions, shopeeMetricValue, type ShopeeKeyMetrics, type ShopeeMetricKey } from "../report/shopeeKeyMetrics";

// HỒ SƠ SÀN (Bước 2 lộ trình đa sàn, 07/10): MỘT chỗ duy nhất trả lời "sàn này khác gì". Trước đó ~210 câu
// `platform === "Shopee"` / `isShopee` rải trong ~35 file — màn nào quên một nhánh là sai. Màn hỏi hồ sơ (`profileOf(ca)`)
// thay vì so chuỗi tên sàn. Thêm sàn thứ ba (Lazada, Facebook…) = thêm một hồ sơ ở đây + một giá trị enum ở DB.
//
// Dữ liệu gốc hai sàn khác hoàn toàn (user xác nhận 07/10): file, cột, đơn vị dòng (TikTok: một PHÒNG, Shopee: một PHIÊN),
// định nghĩa GMV. Không bao giờ cộng số hiệu suất giữa hai sàn (lib/platforms/perf.ts).

/** Một chỉ số hiển thị được của bộ chỉ số sàn (dạng chung cho bảng/ô KPI). */
export interface MetricDefView {
  key: string;
  label: string;
  kind: string;
  /** true = tăng là tốt; false = tăng là xấu; null = trung tính. */
  goodWhenUp: boolean | null;
  group: string;
  extra?: boolean;
}

export type MetricTotals = KeyMetrics | ShopeeKeyMetrics;

/** Một host trong bảng xếp hạng của MỘT sàn (cộng bằng bộ chỉ số của sàn đó). */
export type HostRankRow = MetricTotals & { key: string; label: string; sessionCount: number };

/** Bộ chỉ số hiệu suất (tầng 2) của một sàn. Tổng chỉ tính trên ca CÙNG sàn (assertOnePlatform bên trong). */
export interface PlatformMetricSet {
  defs: MetricDefView[];
  groups: { group: string; label: string; hint: string }[];
  ofSessions: (sessions: LiveSession[], hoursOf: (s: LiveSession) => number) => MetricTotals;
  value: (t: MetricTotals, key: string) => number | null;
  fmt: (def: MetricDefView | string, v: number | null | undefined) => string;
  /** Tách ΔGMV giữa hai kỳ theo phễu của sàn (phần trăm đổi từng thừa số + tổng đổi); thiếu số ⇒ null. */
  drivers: (prev: MetricTotals, cur: MetricTotals) => { parts: { label: string; change: number }[]; total: number } | null;
  /** Công thức phễu in dưới tiêu đề "Vì sao GMV đổi". */
  driverFormula: string;
  /** Câu khi chưa tách được. */
  driverEmptyHint: string;
  /** Ghi chú độ phủ dữ liệu của kỳ (vd Shopee: mới một phần ca có ATC). */
  coverageNotes: (t: MetricTotals) => { tone: "warn" | "faint"; text: string }[];
  /** Xếp hạng host trên ca của sàn này (đổi host giữa ca chia phần như mọi màn); ca chưa gán host tách riêng. */
  hostRanking: (sessions: LiveSession[]) => { ranked: HostRankRow[]; unassigned: HostRankRow | null };
}

const TIKTOK_METRICS: PlatformMetricSet = {
  defs: KEY_METRICS,
  groups: KEY_METRIC_GROUPS,
  ofSessions: keyMetricsOfSessions,
  value: (t, key) => keyMetricValue(t as KeyMetrics, key as KeyMetricKey),
  fmt: (def, v) => fmtKeyMetric((typeof def === "string" ? def : def.kind) as Parameters<typeof fmtKeyMetric>[0], v),
  drivers: (prev, cur) => {
    const a = prev as KeyMetrics, b = cur as KeyMetrics;
    // driverBreakdown chỉ đọc gmv/giờ/views/giờ/LIVE CTR/CTOR/AOV — đều có trong KeyMetrics.
    const d = driverBreakdown(a as LiveStats, b as LiveStats);
    return d ? { parts: d.parts.map((p) => ({ label: DRIVER_LABEL[p.key], change: p.change / 100 })), total: b.gmv / (a.gmv || 1) - 1 } : null;
  },
  driverFormula: `GMV = ${METRIC.liveHours} × ${METRIC.viewsPerHour} × ${METRIC.liveCtr} × ${METRIC.ctor} × ${METRIC.aov}`,
  driverEmptyHint: "Chưa tách được: cần cả kỳ này và kỳ trước đều có ca có số liệu.",
  coverageNotes: () => [],
  hostRanking: (sessions) => splitUnassignedHost(byHost(sessions))
};

const SHOPEE_METRICS_SET: PlatformMetricSet = {
  defs: SHOPEE_METRICS,
  groups: SHOPEE_METRIC_GROUPS,
  ofSessions: shopeeKeyMetricsOfSessions,
  value: (t, key) => shopeeMetricValue(t as ShopeeKeyMetrics, key as ShopeeMetricKey),
  fmt: (def, v) => fmtShopeeMetric((typeof def === "string" ? def : def.kind) as Parameters<typeof fmtShopeeMetric>[0], v),
  drivers: (prev, cur) => {
    const a = prev as ShopeeKeyMetrics, b = cur as ShopeeKeyMetrics;
    const d = shopeeDriverBreakdown(a, b);
    return d ? { parts: d.parts.map((p) => ({ label: SHOPEE_DRIVER_LABEL[p.key], change: p.change / 100 })), total: b.atcGmv / (a.atcGmv || 1) - 1 } : null;
  },
  driverFormula: `${METRIC_SHOPEE.gmv} = ${METRIC.liveHours} × ${METRIC.viewersPerHour} × ${METRIC.atcRate} × ${METRIC_SHOPEE.gmvPerAtc} — chỉ tính trên các ca có số liệu ${METRIC.atc}`,
  driverEmptyHint: `Chưa tách được: cần cả kỳ này và kỳ trước đều có ca Shopee đã tải lên file Live List (${METRIC.atc} chỉ có từ file đó). Nguồn traffic và phễu Product Impressions → Product Clicks → Orders của Shopee xem ở Report Tháng Shopee.`,
  coverageNotes: (t) => {
    const m = t as ShopeeKeyMetrics;
    const out: { tone: "warn" | "faint"; text: string }[] = [];
    if (m.sessions > 0 && m.atcViewers < m.viewers * 0.5)
      out.push({ tone: "warn", text: `Mới ${m.atc > 0 || m.atcViewers > 0 ? "một phần" : "chưa ca nào"} có số liệu ${METRIC.atc} (${Math.round((m.atcViewers / (m.viewers || 1)) * 100)}% ${METRIC.viewers}) — ${METRIC.atcRate} và ${METRIC.gmvPerAtc} chỉ phản ánh những ca đó. Đủ số liệu khi ca có file Live List (tải lên lúc giao ca hoặc ở Chốt số ca).` });
    if (m.orders === 0) out.push({ tone: "faint", text: `${METRIC.orders}, ${METRIC.abs} và ${METRIC.itemsSoldShopee} của ca Shopee chỉ có từ file Live List (tải lên lúc giao ca hoặc ở Chốt số ca); ca chưa có file chỉ có GMV và ${METRIC.viewers} khai tay.` });
    return out;
  },
  hostRanking: (sessions) => splitUnassignedShopee(byHostShopee(sessions))
};

export interface PlatformProfile {
  id: ReportPlatform;
  /** Tên sàn trên màn ("TikTok"). */
  label: string;
  /** Tên cửa hàng / hệ thống người bán ("TikTok Shop", "Shopee"). */
  shopLabel: string;
  /** Màu nhãn sàn (chip có viền) và màu chữ sàn trong danh sách — cố định để nhận ra không cần đọc chữ. */
  chipClass: string;
  textClass: string;
  /** Ô thông tin kênh ở CRM. */
  shopNamePlaceholder: string;
  shopRefLabel: string;
  /** Bộ tên chỉ số của sàn (doanh số: TikTok "GMV", Shopee "Sales") — màn biết sàn lấy tên ở đây, không gõ "GMV" cứng. */
  names: typeof METRIC;
  /** Định nghĩa GMV của sàn — in cạnh con số khi cần (hai sàn KHÔNG cùng định nghĩa). */
  gmvDefinition: string;
  /** Mã live gọi là gì: TikTok "phòng" (Room ID, số cộng dồn), Shopee "phiên". */
  liveRefNoun: string;
  /** Nhãn lượt xem của sàn. */
  viewsLabel: string;
  /** Tên sàn gọi "giá trị trung bình mỗi đơn" = GMV ÷ Orders: TikTok AOV, Shopee ABS. */
  basketLabel: string;
  /** Bộ chỉ số tầng 2. */
  metrics: PlatformMetricSet;
  /** Phễu LIVE của kênh (thẻ kênh Dashboard): TikTok impressions → Views → clicks → Orders; Shopee Viewers → ATC → Orders. */
  liveFunnel: (l: LikeForLike, cvs?: FunnelCv) => LiveFunnelLite | null;
  /** Có file Shop Analytics (GMV cả shop theo ngày) ở Dữ Liệu Gốc — nhóm đối chứng "phần còn lại của shop", cột Total GMV. */
  hasShopAnalytics: boolean;
  /** Ghi chú cách tính dưới khối Key Metrics. */
  metricsNote: string;
  /** Chú thích bảng Key Metrics so kỳ trước: chỉ số trung tính + chỉ số chỉ tính trên ca có số. */
  metricsLegend: string;
  /** Hai ô KPI phễu ở Bản Tin CEO (sau GMV, giờ, GMV/giờ, đơn): TikTok Views + Product CTR; Shopee Viewers + ATC. */
  briefKpis: { key: string; label: string }[];
  /** Phễu tách GMV: TikTok = Views/giờ × LIVE CTR × CTOR × AOV; Shopee = Viewers/giờ × ATC/Viewer × GMV/ATC (tự tính từ Viewers, ATC). */
  funnel: {
    traffic: string;
    conversion: string;
    value: string;
    /** Công thức tách GMV trên ca (Hỗ Trợ Vận Hành). */
    formula: string;
    /** Đòn bẩy nâng chuyển đổi. */
    conversionLever: string;
    /** Gợi ý khi khung giờ có traffic khá mà chốt thấp. */
    lowConversionTip: string;
    /** Cách ops đọc dashboard của sàn trong ca. */
    inSessionTip: string;
    /** Benchmark ca có đủ ô đơn / CVR / LIVE CTR / AOV / Ads giờ (TikTok có từ file theo ca; Shopee không). */
    hasOrderFunnel: boolean;
  };
  // ---- giao ca / đổi host: cả hai sàn cùng MỘT cơ chế up file (snapshot theo ca, 0078/0154). Tên file = `reconciliationFile`; loại file = SNAPSHOT_FILE_TYPE. ----
  /** Nơi tải file số liệu theo ca trên sàn — câu hướng dẫn cho trợ live lúc giao ca / đổi host. */
  liveFileWhere: string;
  /** Mỗi dòng trong file là gì, để hướng dẫn chọn đúng dòng của ca: TikTok một phòng, Shopee một phiên. */
  liveFileRowNoun: string;
  /** Cách gọi "đơn vị live" trong câu của màn ca nối / ca bị ngắt (cột `live_room_ids` của ca): TikTok "room", Shopee "phiên". */
  liveUnitWord: string;
  /** Cửa sổ ca hiện các bộ đếm riêng của TikTok (SKU orders, followers, shares, likes, PCU, tỷ lệ snapshot). */
  showsTikTokCounters: boolean;
  // ---- dữ liệu gốc / đối soát / Ads ----
  /** File đối soát cuối kỳ. */
  reconciliationFile: string;
  /** Loại Dữ Liệu Gốc tải ở màn Dữ Liệu Gốc (không gồm file Ads). */
  dataRawTypes: DataRawReportType[];
  /** Analytics của sàn: nguồn, làn số, tên gọi (lib/timeline/spec.ts). */
  monthTimeline: TimelineSpec;
  /** Đuôi file nhận ở Dữ Liệu Gốc + nhãn. */
  dataRawAccept: string;
  dataRawAcceptLabel: string;
  /** Nơi tải file gốc trên sàn. */
  sellerCenterLabel: string;
  /** Ghi chú cách up lại file trong cùng tháng. */
  dataRawReplaceNote: string;
  /** Sàn có nhóm file "cả shop" ở Dữ Liệu Gốc (Shopee, 0193: Shop Stats, Voucher, Discount, Sales Composition, Sản phẩm cả shop). */
  wholeShopFiles: boolean;
  /** Loại file Ads (tải ở Nhập Ads). */
  adsFileType: DataRawReportType;
  adsFileLabel: string;
  /** Tab Brand workspace không áp dụng cho sàn này (không có nguồn dữ liệu). */
  hiddenBrandTabs: string[];
  /** Nguồn số của màn Affiliate, và sàn có phần Kế hoạch / Theo dõi phiên creator hay không (cần file Live Analysis). */
  affiliate: { source: "tiktok_affiliate_orders" | "shopee_affiliate_orders"; /** File tổng tháng theo người bán: dùng khi tháng chưa có file đơn, và cho lượt nhấp. */ totals: "shopee_kol" | null; traffic: "transaction_analysis_creator_list" | null; contents: { video: DataRawReportType; live: DataRawReportType } | null; plan: boolean; /** Hoa hồng cao hơn mức chung là dấu hiệu thỏa thuận riêng. Shopee không: 5% và 2,5% là đơn trực tiếp và gián tiếp. */ rateHints: boolean; creatorNoun: string; missingHint: string };
  /** Dòng gợi ý khi số liệu một kênh cũ: tải file nào. */
  staleDataHint: string;
}

export const PLATFORM_PROFILES: Record<ReportPlatform, PlatformProfile> = {
  TikTok: {
    id: "TikTok",
    label: "TikTok",
    shopLabel: "TikTok Shop",
    names: metricFor("TikTok"),
    chipClass: "bg-cyan-950 text-cyan-300 border-cyan-800",
    textClass: "text-cyan-300",
    shopNamePlaceholder: "Tên shop trên TikTok Shop",
    shopRefLabel: "Handle / Shop ID",
    gmvDefinition: "GMV LIVE của TikTok — gồm cả đơn huỷ/hoàn, khoá theo lúc thanh toán",
    liveRefNoun: "phòng",
    viewsLabel: "Views",
    basketLabel: METRIC.aov,
    metrics: TIKTOK_METRICS,
    liveFunnel: liveFunnelLite,
    briefKpis: [{ key: "views", label: "Views" }, { key: "ctr", label: "Product CTR" }],
    hasShopAnalytics: true,
    metricsNote: "",
    metricsLegend: "xám = trung tính (UPT, Avg. price, Giờ live). ERR, LIVE impressions/giờ, Avg. view chỉ tính các ca có số liệu của trường đó.",
    funnel: {
      traffic: "Views",
      conversion: "CVR",
      value: "AOV",
      formula: "GMV = Views × CVR × AOV (CVR = LIVE CTR × CTOR)",
      conversionLever: "flash deal/voucher, kịch bản chốt đơn",
      lowConversionTip: "Khung này có Views tốt trong lịch sử nhưng CVR thấp — ưu tiên ưu đãi chốt đơn (flash deal, voucher). ",
      hasOrderFunnel: true,
      inSessionTip: "Trong ca, OPS đối chiếu với dashboard TikTok: Views thấp → tăng traffic (Ads, nội dung mở phiên); LIVE CTR/CVR thấp → tối ưu ưu đãi/kịch bản chốt đơn; chi phí Ads vượt kế hoạch → giảm ngân sách."
    },
    liveFileWhere: "TikTok Streamer (Creator Center)",
    liveFileRowNoun: "phòng",
    liveUnitWord: "room",
    showsTikTokCounters: true,
    reconciliationFile: "Creator-Live-Performance",
    dataRawTypes: ["creator_live_performance", "shop_promotion", "product_list", "shop_analytics", "live_performance_core_stats", "live_analysis", "affiliate_live_analysis", "tiktok_stock_history", "tiktok_orders", "tiktok_settlement", "tiktok_affiliate_orders", "transaction_analysis_creator_list", "tiktok_affiliate_videos", "tiktok_affiliate_lives", "tiktok_campaigns", "product_card_traffic_stats", "tiktok_customers", "tiktok_promo_days"],
    monthTimeline: TIKTOK_TIMELINE,
    dataRawAccept: ".xlsx,.xls,.csv",
    dataRawAcceptLabel: "Excel / CSV",
    sellerCenterLabel: "TikTok Shop",
    dataRawReplaceNote: "(file TikTok luôn luỹ kế từ đầu tháng)",
    wholeShopFiles: false,
    adsFileType: "ads_campaign_overview",
    adsFileLabel: "Campaign overview data (TikTok Ads, theo ngày)",
    hiddenBrandTabs: [],
    affiliate: { source: "tiktok_affiliate_orders", totals: null, traffic: "transaction_analysis_creator_list", contents: { video: "tiktok_affiliate_videos", live: "tiktok_affiliate_lives" }, plan: true, rateHints: true, creatorNoun: "Creator", missingHint: "Nhập file đơn affiliate ở Dữ Liệu Gốc, mục Đơn affiliate." },
    staleDataHint: "Tải file Creator Live Performance từ TikTok rồi thả vào Chốt số ca."
  },
  Shopee: {
    id: "Shopee",
    label: "Shopee",
    shopLabel: "Shopee",
    names: METRIC_SHOPEE,
    chipClass: "bg-orange-950 text-orange-300 border-orange-800",
    textClass: "text-orange-400",
    shopNamePlaceholder: "Tên shop trên Shopee",
    shopRefLabel: "Shop ID",
    gmvDefinition: "Sales(Placed Order) của Shopee — doanh số đơn ĐẶT; Sales(Confirmed Order) là số liệu thực tế nhận, hiện riêng",
    liveRefNoun: "phiên",
    viewsLabel: "Viewers",
    basketLabel: METRIC.abs,
    metrics: SHOPEE_METRICS_SET,
    liveFunnel: shopeeFunnelLite,
    briefKpis: [{ key: "viewers", label: METRIC.viewers }, { key: "atc", label: METRIC.atc }],
    hasShopAnalytics: false,
    metricsNote: `Tên chỉ số theo file Shopee. Sales = Sales(Placed Order) (doanh số đơn đã đặt). ${METRIC.viewersPerHour} là số tự tính; ${METRIC.atc}, ${METRIC.orders}, ${METRIC.abs}, ${METRIC.itemsSoldShopee} chỉ tính trên các ca đã có file Live List.`,
    metricsLegend: `xám = trung tính (Giờ live). ${METRIC.atc}, ${METRIC.orders}, ${METRIC.abs}, ${METRIC.itemsSoldShopee} chỉ tính các ca có số liệu đó (có khi ca đã tải lên file Live List).`,
    funnel: {
      traffic: "Viewers",
      conversion: "ATC/Viewer",
      value: METRIC_SHOPEE.gmvPerAtc,
      formula: `${METRIC_SHOPEE.gmv} = Viewers × ATC/Viewer × ${METRIC_SHOPEE.gmvPerAtc}`,
      conversionLever: "xu/voucher live, flash deal giờ vàng, kịch bản tăng ATC",
      lowConversionTip: "Khung này có Viewers tốt trong lịch sử nhưng tỷ lệ chốt đơn thấp — ưu tiên xu/voucher live để tăng ATC. ",
      hasOrderFunnel: false,
      inSessionTip: "Trong ca, OPS đối chiếu với dashboard Shopee Creator Center: Viewers thấp → tăng traffic; ATC thấp → xu/voucher live, flash deal giờ vàng."
    },
    liveFileWhere: "Shopee Seller Centre → Shopee Live → Live List (Export)",
    liveFileRowNoun: "phiên",
    liveUnitWord: "phiên",
    showsTikTokCounters: false,
    reconciliationFile: "Live List",
    dataRawTypes: ["shopee_live_list", "shopee_product_list", "shopee_daily", "shopee_overview"],
    monthTimeline: SHOPEE_TIMELINE,
    dataRawAccept: ".xlsx,.xls,.csv",
    dataRawAcceptLabel: "Excel / CSV",
    sellerCenterLabel: "Shopee Seller Centre",
    dataRawReplaceNote: "",
    wholeShopFiles: true,
    adsFileType: "shopee_ads",
    adsFileLabel: "Shopee Live Ads Report (một dòng mỗi chiến dịch)",
    hiddenBrandTabs: [],
    affiliate: { source: "shopee_affiliate_orders", totals: "shopee_kol", traffic: null, contents: null, plan: false, rateHints: false, creatorNoun: "KOL", missingHint: "Nhập Đơn affiliate ở Dữ Liệu Gốc, mục File toàn shop." },
    staleDataHint: "Tải file Live List từ Shopee Seller Centre rồi thả vào Chốt số ca."
  }
};

/** Tab Brand workspace không hiện cho vai đang xem ở sàn này. Số Affiliate từ file là của nội bộ: sàn không có phần Kế hoạch thì khách không còn gì để xem. */
export const hiddenTabsFor = (p: ReportPlatform, role: string): string[] => {
  const prof = PLATFORM_PROFILES[p];
  return role === "brand" && !prof.affiliate.plan ? [...prof.hiddenBrandTabs, "brand_affiliate"] : prof.hiddenBrandTabs;
};

/** Nhãn cột Excel của một chỉ số: tỷ lệ ghi rõ (%) / (s) vì ô Excel là số trần. */
export const metricSheetLabel = (d: MetricDefView) => (d.kind.startsWith("pct") ? `${d.label} (%)` : d.kind === "sec" ? `${d.label} (s)` : d.label);
/** Số cho ô Excel (làm tròn 2 chữ số, thiếu ⇒ ""). */
export const metricSheetValue = (v: number | null) => (v == null || Number.isNaN(v) ? "" : Math.round(v * 100) / 100);

/** Hồ sơ của một sàn, hoặc của sàn mà một dòng (ca, ca mở, kế hoạch…) thuộc về. */
export function profileOf(x: ReportPlatform | { platform?: string | null } | null | undefined): PlatformProfile {
  if (typeof x === "string") return PLATFORM_PROFILES[x];
  return PLATFORM_PROFILES[platformOf(x ?? {})];
}
