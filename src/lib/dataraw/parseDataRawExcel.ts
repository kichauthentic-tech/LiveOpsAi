import { DataRawColumn, DataRawReportType } from "../../types";
import { buildProductListAgg } from "./productListAgg";
import { detectTikTokCampaignDayFile, mergeTikTokCampaignDayFiles, parseAdsCampaignOverview } from "./adsCampaignOverview";
import { parseCsvRows, parseShopeeRows, type ShopeeFileType } from "./shopeeFiles";
import { detectShopeeShopKind, parseShopeeShopSheets, SHOPEE_SHOP_KINDS, type ShopeeShopKind, type ShopeeSheets } from "./shopeeShop";
import { parseStockHistory } from "./stockHistory";
import { isCampaignFile, parseCampaigns } from "./platformCampaigns";
import { isShopeePromoDays, parsePromoDays } from "./promoDays";
import { translateShopeeSheets } from "./shopeeEnglish";
import { parseAffiliateOrders } from "./affiliateOrders";
import { parseCreatorList } from "./creatorList";
import { parseAffiliateContent } from "./affiliateContent";
import { isShopeeKol, parseShopeeKol } from "./shopeeKol";
import { isShopeeAffOrders, parseShopeeAffiliateOrders } from "./shopeeAffiliateOrders";
import { todayVn } from "../performance/brandCommitment";
import { isShopeeFlash, parseShopeeFlash } from "./shopeeFlash";
import { parseCustomers } from "../customers/customerBook";
import { parseTrafficSources } from "../traffic/trafficBook";
import { isShopeeOrderFile, parseShopeeOrders, parseTikTokOrders, parseTikTokSettlement } from "../orders/orderFile";
import { detectShopeeAdsKind, parseShopeeAdsRows, parseShopeeProductAdsRows, parseShopeeShopAdsRows, type ShopeeAdsKind } from "./shopeeAds";

// Parser cho module Dataraw Brand Workspace (migration 0052) — 4 report Excel export tay từ
// TikTok Shop Seller Center, mỗi loại có layout khác nhau (xem sample thật đã xem trong phiên
// làm việc). Không chuẩn hoá/tính toán gì ở đây — chỉ tách đúng bảng dữ liệu + header ra khỏi các
// dòng meta (khoảng ngày/bộ lọc) phía trên, giữ nguyên giá trị cell gốc (string/number) vào "raw"
// để lưu y nguyên vào DB, đọc lại được đầy đủ cho deep-dive sau này dù không biết trước schema cột.

export interface ParsedDataRawImport {
  periodLabel?: string;
  periodStart?: string; // ISO date
  periodEnd?: string; // ISO date
  columns: DataRawColumn[];
  summary?: Record<string, unknown>;
  rows: Record<string, unknown>[];
}

function trimTrailingEmpty(row: unknown[]): unknown[] {
  const out = [...row];
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (last === null || last === undefined || last === "") out.pop();
    else break;
  }
  return out;
}

// Khử trùng tên cột (product_list có nhiều nhóm chỉ số dùng lại cùng tên "GMV"/"Đơn hàng"...) —
// cột đầu tiên giữ tên gốc làm key, cột trùng sau đó thêm hậu tố __2/__3 để jsonb không đè nhau.
function dedupeHeaders(headers: unknown[]): DataRawColumn[] {
  const seen: Record<string, number> = {};
  return headers.map((h, idx) => {
    const label = (h === null || h === undefined ? "" : String(h)).trim() || `Cột ${idx + 1}`;
    seen[label] = (seen[label] ?? 0) + 1;
    const key = seen[label] === 1 ? label : `${label}__${seen[label]}`;
    return { key, label };
  });
}

function isBlankRow(row: unknown[] | undefined): boolean {
  return !row || row.every((c) => c === null || c === undefined || c === "");
}

function buildRows(rows: unknown[][], startIdx: number, columns: DataRawColumn[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    if (isBlankRow(r)) continue;
    const raw: Record<string, unknown> = {};
    columns.forEach((c, idx) => { raw[c.key] = r[idx] ?? null; });
    out.push(raw);
  }
  return out;
}

// xlsx tải động — chỉ cần lúc nhập file (xem src/lib/exportXlsx.ts).
// Chunk ~500 KB: nếu đợi tới lúc chọn file mới tải thì người dùng thấy đứng hình vài giây trên mạng yếu (đo 07/10:
// ~150 KB/s tới Supabase/Cloudflare). Các màn có ô chọn file gọi hàm này khi mở để chunk về sẵn lúc rảnh.
let xlsxPreloaded = false;
export function preloadSpreadsheetReader(): void {
  if (xlsxPreloaded) return;
  xlsxPreloaded = true;
  const load = () => { void import("xlsx").catch(() => { xlsxPreloaded = false; }); };
  if (typeof window !== "undefined" && "requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 3000 });
  else setTimeout(load, 1500);
}

async function readSheetRows(file: ArrayBuffer): Promise<unknown[][]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(file, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
}

/** Mọi sheet của file xlsx (tên sheet → các dòng). Ô giữ nguyên chuỗi/số của file: ngày kiểu "01-10-2026" không bị SheetJS đổi. */
async function readAllSheets(file: ArrayBuffer): Promise<ShopeeSheets> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(file, { type: "array" });
  return Object.fromEntries(wb.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null })]));
}

// "dd/mm/yyyy" -> "yyyy-mm-dd"
function vnDateToIso(s: string): string | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return undefined;
  const [, d, mo, y] = m;
  return `${y}-${mo}-${d}`;
}

function parseShopPromotion(rows: unknown[][]): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  // Song ngữ — xem parseLiveAnalysis. Cột neo "ID" giống nhau ở cả 2 bản nên TRƯỚC bản vá này
  // file tiếng Anh vẫn parse "thành công" nhưng periodStart/periodEnd về undefined: batch vào kho
  // mà Report Tháng không thấy (lọc overlap yêu cầu period_start/end khác null) và cũng không gộp
  // được theo tháng (monthKey undefined -> luôn insert mới, không hỏi ghi đè). Hỏng im lặng.
  const metaMatch = metaLine.match(/\[(?:Phạm vi ngày|Date Range)\]:\s*([\d\-T:]+)\s*~\s*([\d\-T:]+)/);
  const headerIdx = rows.findIndex((r) => r && String(r[0] ?? "").trim() === "ID");
  if (headerIdx === -1) {
    throw new Error('Không tìm thấy dòng tiêu đề (cột "ID") — file có đúng định dạng "Shop Promotion List" từ TikTok Shop không?');
  }
  const header = trimTrailingEmpty(rows[headerIdx]);
  const columns = dedupeHeaders(header);
  return {
    periodLabel: metaLine.replace(/^\[(?:Phạm vi ngày|Date Range)\]:\s*/, "").trim() || undefined,
    periodStart: metaMatch?.[1]?.slice(0, 10),
    periodEnd: metaMatch?.[2]?.slice(0, 10),
    columns,
    rows: buildRows(rows, headerIdx + 1, columns)
  };
}

// Song ngữ — xem parseLiveAnalysis. 175 cột của bản Việt và bản Anh khớp 1:1 đúng thứ tự.
function parseProductList(rows: unknown[][]): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  const metaMatch = metaLine.match(/(?:Ngày phân tích|Analysis date):\s*(\d{2}\/\d{2}\/\d{4})~(\d{2}\/\d{2}\/\d{4})/);
  const headerIdx = rows.findIndex((r) => {
    const a = String(r?.[0] ?? "").trim();
    const b = String(r?.[1] ?? "").trim();
    return (a === "Tên" && b === "ID sản phẩm") || (a === "Product Name" && b === "Product ID");
  });
  if (headerIdx === -1) {
    throw new Error('Không tìm thấy dòng tiêu đề (cột "Tên"/"ID sản phẩm" hoặc "Product Name"/"Product ID") — file có đúng định dạng "Product List" từ TikTok Shop không?');
  }
  const header = trimTrailingEmpty(rows[headerIdx]);
  const columns = dedupeHeaders(header);
  const dataRows = buildRows(rows, headerIdx + 1, columns);
  return {
    periodLabel: metaLine.replace(/^(?:Ngày phân tích|Analysis date):\s*/, "").trim() || undefined,
    periodStart: metaMatch ? vnDateToIso(metaMatch[1]) : undefined,
    periodEnd: metaMatch ? vnDateToIso(metaMatch[2]) : undefined,
    columns,
    // Tính sẵn lúc upload (file đang trong bộ nhớ, 0 egress) — Report Tháng chỉ đọc phần này thay
    // vì tải lại 1.000+ dòng × 175 cột. Xem lib/dataraw/productListAgg.ts.
    summary: { productAgg: buildProductListAgg(columns, dataRows) },
    rows: dataRows
  };
}

// Live Analysis xuất được cả 2 ngôn ngữ tuỳ ngôn ngữ giao diện Seller Center, và ops phải đổi qua
// lại giữa Seller Center với Partner Center (vốn hay để tiếng Anh) nên nhận cả hai thay vì bắt ops
// nhớ đổi ngôn ngữ trước mỗi lần export. Bản tiếng Anh dùng cho bảng Affiliate (view "linked
// accounts" mới có dòng của creator affiliate, view mặc định chỉ có tài khoản shop).
// Tên cột của 2 bản khác nhau nữa — xem COLUMN_PATTERNS ở lib/dataraw/liveAnalysisRows.ts.
function parseLiveAnalysis(rows: unknown[][]): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  const metaMatch = metaLine.match(/(?:Phạm vi ngày|Date Range):\s*([\d-]+)\s*~\s*([\d-]+)/);
  const headerIdx = rows.findIndex((r) => {
    const first = String(r?.[0] ?? "").trim();
    return first === "ID nhà sáng tạo" || first === "Creator ID";
  });
  if (headerIdx === -1) {
    throw new Error('Không tìm thấy dòng tiêu đề (cột "ID nhà sáng tạo"/"Creator ID") — file có đúng định dạng "Live Analysis" từ TikTok Shop không?');
  }
  const header = trimTrailingEmpty(rows[headerIdx]);
  const columns = dedupeHeaders(header);
  return {
    periodLabel: metaLine.replace(/^(?:Phạm vi ngày|Date Range):\s*/, "").trim() || undefined,
    periodStart: metaMatch?.[1],
    periodEnd: metaMatch?.[2],
    columns,
    rows: buildRows(rows, headerIdx + 1, columns)
  };
}

// Shop Analytics có 2 khối tách biệt: "Tổng quan dữ liệu" (2 dòng: Tổng giá trị/Phần trăm thay
// đổi, theo cột chỉ số) rồi "Dữ liệu theo ngày" (bảng theo ngày, header riêng). Khối tổng quan
// lưu vào "summary" ở batch, không trộn vào rows — rows chỉ chứa bảng theo ngày.
// Nhận cả bản tiếng Việt lẫn tiếng Anh: ops phải để Seller Center tiếng Anh mới xuất được
// Affiliate Creator List (Partner Center chỉ có tiếng Anh), nên file Shop Analytics tải trong
// cùng phiên sẽ ra tiếng Anh. 28 cột của 2 bản khớp 1:1 theo đúng thứ tự, chỉ khác tên.
function parseShopAnalytics(rows: unknown[][]): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  const metaMatch = metaLine.match(/(?:Ngày phân tích|Analysis date):\s*(\d{2}\/\d{2}\/\d{4})-(\d{2}\/\d{2}\/\d{4})/);
  const compareLine = String(rows[0]?.[1] ?? "");

  const overviewHeaderIdx = rows.findIndex((r, i) => i > 0 && r && String(r[1] ?? "").trim() === "GMV");
  let summary: Record<string, unknown> | undefined;
  if (overviewHeaderIdx !== -1) {
    const metricHeader = trimTrailingEmpty(rows[overviewHeaderIdx]).slice(1);
    const metricCols = dedupeHeaders(metricHeader);
    const totalsRow = rows[overviewHeaderIdx + 1] ?? [];
    const changeRow = rows[overviewHeaderIdx + 2] ?? [];
    const totals: Record<string, unknown> = {};
    const changePct: Record<string, unknown> = {};
    metricCols.forEach((c, idx) => {
      totals[c.key] = totalsRow[idx + 1] ?? null;
      changePct[c.key] = changeRow[idx + 1] ?? null;
    });
    summary = { totals, changePct };
  }

  const dailyHeaderIdx = rows.findIndex((r) => {
    const first = r && String(r[0] ?? "").trim();
    return first === "Ngày" || first === "Date";
  });
  if (dailyHeaderIdx === -1) {
    throw new Error('Không tìm thấy bảng "Dữ liệu theo ngày" — file có đúng định dạng "Shop Analytics" từ TikTok Shop không?');
  }
  const header = trimTrailingEmpty(rows[dailyHeaderIdx]);
  const columns = dedupeHeaders(header);

  return {
    periodLabel: [metaLine.replace(/^(?:Ngày phân tích|Analysis date):\s*/, "").trim(), compareLine.trim()].filter(Boolean).join(" | ") || undefined,
    periodStart: metaMatch ? vnDateToIso(metaMatch[1]) : undefined,
    periodEnd: metaMatch ? vnDateToIso(metaMatch[2]) : undefined,
    columns,
    summary,
    rows: buildRows(rows, dailyHeaderIdx + 1, columns)
  };
}

// Live Performance Core Stats + Product Card Traffic Stats — cả 2 đều là bảng phẳng theo NGÀY,
// header anchored ở cột "Thời gian" (khác "Ngày" của Shop Analytics), không có khối tổng quan
// riêng như Shop Analytics. Meta dòng đầu khác định dạng nhẹ giữa 2 loại (có/không ngoặc vuông)
// nên vẫn tách 2 hàm riêng thay vì dùng chung 1 regex, để lỗi định dạng báo đúng loại report.
function parseDailyByThoiGianHeader(rows: unknown[][], metaRegex: RegExp, metaPrefix: RegExp, reportLabel: string): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  const metaMatch = metaLine.match(metaRegex);
  const headerIdx = rows.findIndex((r) => {
    const first = r && String(r[0] ?? "").trim();
    return first === "Thời gian" || first === "Time";
  });
  if (headerIdx === -1) {
    throw new Error(`Không tìm thấy dòng tiêu đề (cột "Thời gian"/"Time") — file có đúng định dạng "${reportLabel}" từ TikTok Shop không?`);
  }
  const header = trimTrailingEmpty(rows[headerIdx]);
  const columns = dedupeHeaders(header);
  return {
    periodLabel: metaLine.replace(metaPrefix, "").trim() || undefined,
    periodStart: metaMatch?.[1],
    periodEnd: metaMatch?.[2],
    columns,
    rows: buildRows(rows, headerIdx + 1, columns)
  };
}

// Bản tiếng Anh dùng "Date Range:" thay "Phạm vi ngày:" (đã đối chiếu file thật 2026-09-22, 18 cột
// khớp 1:1 đúng thứ tự). Product Card Traffic Stats chưa từng có file tiếng Anh để đối chiếu —
// biến thể "[Date Range]:" ở đây là suy ra theo cùng quy luật, CHƯA verify bằng file thật.
function parseLivePerformanceCoreStats(rows: unknown[][]): ParsedDataRawImport {
  return parseDailyByThoiGianHeader(rows, /(?:Phạm vi ngày|Date Range):\s*([\d-]+)\s*~\s*([\d-]+)/, /^(?:Phạm vi ngày|Date Range):\s*/, "Live Performance Core Stats");
}

// Creator-Live-Performance (migration 0066) — xuất từ TikTok Creator Center, tiếng Anh, 1
// dòng/phiên live theo Room ID (khác live_analysis theo Seller Center). Meta dòng đầu chỉ là
// "yyyy-mm-dd ~ yyyy-mm-dd" trần, không có prefix chữ nào cả — khác mọi report khác.
function parseCreatorLivePerformance(rows: unknown[][]): ParsedDataRawImport {
  const metaLine = String(rows[0]?.[0] ?? "");
  const metaMatch = metaLine.match(/^(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
  const headerIdx = rows.findIndex((r) => r && String(r[0] ?? "").trim() === "Room ID");
  if (headerIdx === -1) {
    throw new Error('Không tìm thấy dòng tiêu đề (cột "Room ID") — file có đúng định dạng "Creator-Live-Performance" từ TikTok không?');
  }
  const header = trimTrailingEmpty(rows[headerIdx]);
  const columns = dedupeHeaders(header);
  return {
    periodLabel: metaLine.trim() || undefined,
    periodStart: metaMatch?.[1],
    periodEnd: metaMatch?.[2],
    columns,
    rows: buildRows(rows, headerIdx + 1, columns)
  };
}

export async function parseDataRawExcel(file: File, reportType: DataRawReportType): Promise<ParsedDataRawImport> {
  const buf = await file.arrayBuffer();
  // File CSV (Shopee: theo ngày, overview) tự đọc bằng parseCsvRows — SheetJS sẽ đổi "01-09-2026" thành ngày kiểu Mỹ.
  const isCsv = /\.csv$/i.test(file.name);
  const rows = isCsv ? parseCsvRows(new TextDecoder("utf-8").decode(buf)) : await readSheetRows(buf);
  switch (reportType) {
    case "shopee_live_list":
    case "shopee_product_list":
    case "shopee_daily":
    case "shopee_overview": return parseShopeeRows(rows, reportType as ShopeeFileType);
    case "shopee_ads": return parseShopeeAdsRows(rows);
    case "shopee_shop_ads": return parseShopeeShopAdsRows(rows);
    case "shopee_product_ads": return parseShopeeProductAdsRows(rows);
    case "shopee_shop_stats":
    case "shopee_voucher":
    case "shopee_discount":
    case "shopee_composition":
    case "shopee_shop_products": return parseShopeeShopSheets(translateShopeeSheets(await readAllSheets(buf)), reportType as ShopeeShopKind, file.name);
    case "shopee_flash_sale": return parseShopeeFlash(await readAllSheets(buf));
    case "shop_promotion": return parseShopPromotion(rows);
    case "product_list": return parseProductList(rows);
    case "live_analysis":
    case "affiliate_live_analysis": return parseLiveAnalysis(rows);
    case "shop_analytics": return parseShopAnalytics(rows);
    case "live_performance_core_stats": return parseLivePerformanceCoreStats(rows);
    case "creator_live_performance": return parseCreatorLivePerformance(rows);
    case "ads_campaign_overview": return parseAdsCampaignOverview(rows);
    case "tiktok_stock_history": return parseStockHistory(rows);
    case "tiktok_campaigns":
    case "shopee_campaigns": return parseCampaigns(rows);
    case "tiktok_orders": return parseTikTokOrders(rows);
    case "tiktok_settlement": return parseTikTokSettlement(rows);
    case "product_card_traffic_stats": return parseTrafficSources(rows);
    case "tiktok_customers": return parseCustomers(rows);
    case "tiktok_promo_days": return parsePromoDays(rows);
    case "shopee_orders": return parseShopeeOrders(await readAllSheets(buf), file.name);
    case "tiktok_affiliate_orders": return parseAffiliateOrders(rows, todayVn());
    case "transaction_analysis_creator_list": return parseCreatorList(rows, file.name);
    case "tiktok_affiliate_videos": return parseAffiliateContent(rows, file.name, "video");
    case "tiktok_affiliate_lives": return parseAffiliateContent(rows, file.name, "live");
    case "shopee_promo_days": throw new Error("File đơn từng ngày Shopee thả ở mục File toàn shop.");
    case "shopee_affiliate_orders": throw new Error("File đơn affiliate Shopee thả ở mục File toàn shop.");
    case "shopee_kol": throw new Error("File KOL Shopee thả ở mục File toàn shop.");
  }
}

/**
 * File Ads TikTok: 1 file "Campaign overview data" (theo ngày), HOẶC 2 file "Live campaign data" + "Product campaign data"
 * bản theo ngày — app cộng 2 file theo ngày thành cùng khuôn file tổng (adsCampaignOverview.ts).
 */
export async function parseTikTokAdsFiles(files: File[]): Promise<{ parsed: ParsedDataRawImport; fileName: string }> {
  const read = await Promise.all(files.map(async (f) => ({ file: f, rows: await readSheetRows(await f.arrayBuffer()) })));
  const kinds = read.map((r) => detectTikTokCampaignDayFile(r.rows, r.file.name));
  if (read.length === 1 && !kinds[0]) return { parsed: parseAdsCampaignOverview(read[0].rows), fileName: read[0].file.name };
  const odd = read.filter((_, i) => !kinds[i]).map((r) => `"${r.file.name}"`);
  if (odd.length) {
    throw new Error(`${odd.join(", ")} không phải file "Live campaign data" / "Product campaign data" theo ngày. Thả 1 file "Campaign overview data", HOẶC cả 2 file Live + Product (bản có cột "Theo ngày") cùng lúc.`);
  }
  const parsed = mergeTikTokCampaignDayFiles(read.map((r, i) => ({ kind: kinds[i]!, rows: r.rows })));
  const ordered = [...read].sort((a, b) => (kinds[read.indexOf(a)] === "live" ? -1 : 1) - (kinds[read.indexOf(b)] === "live" ? -1 : 1));
  return { parsed, fileName: ordered.map((r) => r.file.name).join(" + ") };
}

/** File Ads Shopee: tự nhận 1 trong 3 loại theo tên cột rồi đọc — để thả cả 3 file vào một ô (Franklin có đủ 3 loại Ads). */
export async function parseShopeeAdsAuto(file: File): Promise<{ kind: ShopeeAdsKind; parsed: ParsedDataRawImport }> {
  const buf = await file.arrayBuffer();
  const rows = /\.csv$/i.test(file.name) ? parseCsvRows(new TextDecoder("utf-8").decode(buf)) : await readSheetRows(buf);
  const kind = detectShopeeAdsKind(rows);
  if (!kind) throw new Error(`"${file.name}" không phải 1 trong 3 file Ads Shopee (Livestream Ads, Shop+ Ads, Product Ads). Tải ở Seller Centre → Quảng cáo Shopee → xuất dữ liệu.`);
  const parsed = kind === "shopee_ads" ? parseShopeeAdsRows(rows) : kind === "shopee_shop_ads" ? parseShopeeShopAdsRows(rows) : parseShopeeProductAdsRows(rows);
  return { kind, parsed };
}

export type ShopeeUploadKind = ShopeeShopKind | "shopee_flash_sale" | "shopee_orders" | "shopee_affiliate_orders" | "shopee_kol" | "shopee_campaigns" | "shopee_promo_days";
/** File cả shop Shopee: tự nhận loại theo tên sheet / cột rồi đọc — thả mọi file vào một ô. `month`: tháng đang chọn, cho file KOL (file không ghi kỳ). */
export async function parseShopeeShopAuto(file: File, month: string): Promise<{ kind: ShopeeUploadKind; parsed: ParsedDataRawImport }> {
  if (/\.csv$/i.test(file.name)) {
    const rows = parseCsvRows(new TextDecoder("utf-8").decode(await file.arrayBuffer()));
    if (isShopeeAffOrders(rows)) return { kind: "shopee_affiliate_orders", parsed: parseShopeeAffiliateOrders(rows, todayVn(), file.name) };
    if (isShopeeKol(rows)) return { kind: "shopee_kol", parsed: parseShopeeKol(rows, month, todayVn(), file.name) };
    if (isShopeePromoDays(rows)) return { kind: "shopee_promo_days", parsed: parsePromoDays(rows, "shopee") };
    if (isCampaignFile(rows)) return { kind: "shopee_campaigns", parsed: parseCampaigns(rows) };
    throw new Error(`"${file.name}" là file .csv — file toàn shop là .xlsx, chỉ file Đơn affiliate, file KOL, file campaign sàn và file đơn từng ngày là .csv.`);
  }
  const raw = await readAllSheets(await file.arrayBuffer());
  if (isShopeeFlash(raw)) return { kind: "shopee_flash_sale", parsed: parseShopeeFlash(raw) };
  if (isShopeeOrderFile(raw)) return { kind: "shopee_orders", parsed: parseShopeeOrders(raw, file.name) };
  const sheets = translateShopeeSheets(raw);
  const kind = detectShopeeShopKind(sheets);
  if (!kind) throw new Error(`"${file.name}" không phải 1 trong ${SHOPEE_SHOP_KINDS.length} file toàn shop Shopee (Shop Stats, Voucher, Discount, Sales Composition, Sản phẩm toàn shop), file Flash Sale của shop hay file đơn hàng Order.all. File phải xuất từ Seller Centre (giao diện tiếng Việt hoặc tiếng Anh).`);
  return { kind, parsed: parseShopeeShopSheets(sheets, kind, file.name) };
}
