import { supabase } from "../supabaseClient";
import { fetchAllPages } from "./fetchAllPages";
import { assertAffected } from "./assertAffected";
import { BrandDataRawImport, BrandDataRawRow, DataRawReportType } from "../../types";
import { ParsedDataRawImport } from "../dataraw/parseDataRawExcel";
import { prefetchable } from "./prefetch";
import { fetchRowsPaged, invalidateRawRowsCache } from "../dataraw/fetchRowsPaged";
import { featureOffError } from "../featureOff";

// Module Dataraw Brand Workspace (migration 0052) — xem lib/dataraw/parseDataRawExcel.ts cho
// cách tách bảng dữ liệu từ 4 loại file Excel TikTok Shop. File chỉ lo CRUD import batch + rows.

interface DbImport {
  id: string;
  brand_id: string;
  report_type: string;
  period_label: string | null;
  period_start: string | null;
  period_end: string | null;
  file_name: string | null;
  columns: BrandDataRawImport["columns"];
  summary: Record<string, unknown> | null;
  row_count: number;
  imported_at: string;
}

function importFromDb(row: DbImport): BrandDataRawImport {
  return {
    id: row.id,
    brandId: row.brand_id,
    reportType: row.report_type as DataRawReportType,
    periodLabel: row.period_label ?? undefined,
    periodStart: row.period_start ?? undefined,
    periodEnd: row.period_end ?? undefined,
    fileName: row.file_name ?? undefined,
    columns: row.columns ?? [],
    summary: row.summary ?? undefined,
    rowCount: row.row_count,
    importedAt: row.imported_at
  };
}

// Không `select *`: `summary` của product_list chứa bản tổng hợp SKU (~vài chục KB/batch, xem
// lib/dataraw/productListAgg.ts) mà màn Dữ Liệu Gốc không dùng — chỉ lấy 2 khoá tổng quan của Shop
// Analytics rồi ráp lại đúng hình `summary` cũ.
const IMPORT_LIST_COLUMNS =
  "id, brand_id, report_type, period_label, period_start, period_end, file_name, columns, row_count, imported_at, summary_totals:summary->totals, summary_change:summary->changePct";

export async function fetchDataRawImports(brandId: string, reportType: DataRawReportType): Promise<BrandDataRawImport[]> {
  const { data, error } = await supabase
    .from("brand_dataraw_imports")
    .select(IMPORT_LIST_COLUMNS)
    .eq("brand_id", brandId)
    .eq("report_type", reportType)
    .order("imported_at", { ascending: false });
  if (error) throw error;
  type Listed = Omit<DbImport, "summary"> & { summary_totals: unknown; summary_change: unknown };
  return ((data as unknown as Listed[]) ?? []).map(({ summary_totals, summary_change, ...row }) =>
    importFromDb({
      ...row,
      summary: summary_totals != null || summary_change != null ? { totals: summary_totals, changePct: summary_change } : null
    })
  );
}

interface DbRow {
  id: string;
  import_id: string;
  row_index: number;
  raw: Record<string, unknown>;
}

export async function fetchDataRawRows(importId: string): Promise<BrandDataRawRow[]> {
  // Một đợt nhập thường hơn 1.000 dòng (đo 2026-10-01: 4/24 đợt ở mức 1.080–1.181), mà PostgREST
  // cắt ở 1.000 và KHÔNG báo lỗi — phải cuộn trang, xem src/lib/db/fetchAllPages.ts.
  const rows = await fetchAllPages<DbRow>((from, to) =>
    supabase
      .from("brand_dataraw_rows")
      .select("*")
      .eq("import_id", importId)
      .order("row_index", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  return rows.map((r) => ({ id: r.id, importId: r.import_id, rowIndex: r.row_index, raw: r.raw ?? {} }));
}

/** Bảng xem dòng ở Dữ Liệu Gốc (02/12): đi qua cache dòng thô (bộ nhớ + bản trên máy, có hỏi dấu đợt) thay vì kéo lại
 *  trọn đợt mỗi lần mở (CROCS product_list T11 ≈ 6,5 MB). CHỈ để XEM — lúc ghi đè/gộp/đối soát sau khi lưu vẫn dùng
 *  fetchDataRawRows (đọc thẳng DB) vì cần đúng bản đang có ngay lúc đó. id dòng = "<import>:<thứ tự>" (chỉ làm key React). */
export async function fetchDataRawRowsForView(importId: string): Promise<BrandDataRawRow[]> {
  const rows = (await fetchRowsPaged([importId])).get(importId) ?? [];
  return rows.map((raw, i) => ({ id: `${importId}:${i}`, importId, rowIndex: i, raw }));
}

const ROW_INSERT_CHUNK = 500;

// "YYYY-MM-DD" -> "YYYY-MM". TikTok export period luôn bắt đầu từ đầu tháng ("Ngày phân tích: 01/08~...")
// nên dùng tháng của periodStart làm khoá gộp — 1 tháng chỉ có đúng 1 batch/report type/brand.
function monthKey(periodStart?: string): string | undefined {
  return periodStart ? periodStart.slice(0, 7) : undefined;
}

/** Mục đang mở: brand + loại file. Bản bị thay phải thuộc đúng mục này. */
export interface DataRawScope {
  brandId: string;
  reportType: DataRawReportType;
}

// Tìm import cùng tháng, CÙNG brand + loại file (27/12: trước đây tin call site đã lọc sẵn, mà danh sách của mục
// trước còn nằm trên màn vài giây sau khi đổi mục) để quyết định ghi đè thay vì tạo batch mới — dùng khi ops upload lại report trong tháng đang chạy (TikTok export luôn
// cộng dồn từ đầu tháng nên bản sau là superset của bản trước, không nên cộng dồn dòng trùng).
export function findExistingImportForMonth(imports: BrandDataRawImport[], scope: DataRawScope, periodStart?: string): BrandDataRawImport | undefined {
  const key = monthKey(periodStart);
  if (!key) return undefined;
  return imports.find((i) => i.brandId === scope.brandId && i.reportType === scope.reportType && monthKey(i.periodStart) === key);
}

/** Chọn bản bị thay lúc sắp lưu. `imports` = null khi danh sách của mục đang mở CHƯA về: `ready: false`, màn phải khoá
 *  nút lưu — không được coi "chưa biết" là "chưa có bản nào". Tính lại mỗi lần render, đừng giữ kết quả trong state. */
export function resolveReplaceTarget(
  imports: BrandDataRawImport[] | null | undefined,
  scope: DataRawScope,
  periodStart?: string
): { ready: boolean; target?: BrandDataRawImport } {
  if (!imports) return { ready: false };
  return { ready: true, target: findExistingImportForMonth(imports, scope, periodStart) };
}

/** Lớp chặn cuối trước khi xoá dòng cũ: hỏi thẳng DB bản sắp bị thay có đúng brand, loại, tháng không. */
async function assertReplaceable(importId: string, scope: DataRawScope, periodStart?: string): Promise<void> {
  const { data, error } = await supabase
    .from("brand_dataraw_imports")
    .select("brand_id, report_type, period_start")
    .eq("id", importId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Bản cũ của tháng này không còn (có thể vừa bị xoá). Chưa lưu gì. Tải lại trang rồi thử lại.");
  const row = data as Pick<DbImport, "brand_id" | "report_type" | "period_start">;
  const same =
    row.brand_id === scope.brandId &&
    row.report_type === scope.reportType &&
    monthKey(row.period_start ?? undefined) === monthKey(periodStart);
  if (!same) throw new Error("Bản sắp bị thay thuộc brand, loại file hoặc tháng khác. Chưa lưu gì. Tải lại trang rồi thử lại.");
}

async function insertRowsChunked(importId: string, rows: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += ROW_INSERT_CHUNK) {
    const chunk = rows.slice(i, i + ROW_INSERT_CHUNK).map((raw, idx) => ({
      import_id: importId,
      row_index: i + idx,
      raw
    }));
    const { error } = await supabase.from("brand_dataraw_rows").insert(chunk);
    if (error) throw error;
  }
}

// replaceImportId: nếu có nghĩa là ghi đè batch tháng đã tồn tại (xoá rows cũ, update metadata,
// insert rows mới) thay vì tạo batch mới — quyết định replace-hay-tạo-mới do UI làm qua
// resolveReplaceTarget() trước khi gọi, để còn cảnh báo ops trước khi ghi đè.
export async function createOrReplaceDataRawImport(
  brandId: string,
  reportType: DataRawReportType,
  fileName: string,
  parsed: ParsedDataRawImport,
  replaceImportId?: string
): Promise<BrandDataRawImport> {
  if (replaceImportId) {
    await assertReplaceable(replaceImportId, { brandId, reportType }, parsed.periodStart);
    invalidateRawRowsCache(replaceImportId);
    const { error: delRowsError } = await supabase.from("brand_dataraw_rows").delete().eq("import_id", replaceImportId);
    if (delRowsError) throw delRowsError;

    const { data: batchData, error: batchError } = await supabase
      .from("brand_dataraw_imports")
      .update({
        period_label: parsed.periodLabel ?? null,
        period_start: parsed.periodStart ?? null,
        period_end: parsed.periodEnd ?? null,
        file_name: fileName,
        columns: parsed.columns,
        summary: parsed.summary ?? null,
        row_count: parsed.rows.length,
        imported_at: new Date().toISOString()
      })
      .eq("id", replaceImportId)
      .select()
      .single();
    if (batchError) throw batchError;
    const batch = importFromDb(batchData as DbImport);
    await insertRowsChunked(batch.id, parsed.rows);
    invalidateRawRowsCache(batch.id); // lần nữa: có lượt đọc chen giữa lúc đang xoá/ghi lại sẽ nạp dòng dở dang
    return batch;
  }

  const { data: batchData, error: batchError } = await supabase
    .from("brand_dataraw_imports")
    .insert({
      brand_id: brandId,
      report_type: reportType,
      period_label: parsed.periodLabel ?? null,
      period_start: parsed.periodStart ?? null,
      period_end: parsed.periodEnd ?? null,
      file_name: fileName,
      columns: parsed.columns,
      summary: parsed.summary ?? null,
      row_count: parsed.rows.length
    })
    .select()
    .single();
  if (batchError) {
    // unique_violation trên idx_brand_dataraw_imports_brand_type_month (migration 0077) — 2 request
    // upload cùng brand+loại+tháng chạy gần như đồng thời (double-click, hoặc người khác vừa upload
    // xong). Không phải lỗi hệ thống, chỉ cần tải lại danh sách import để thấy bản mới nhất.
    if (batchError.code === "23505") {
      throw new Error("Đã có báo cáo cùng loại cho tháng này (có thể do bấm xác nhận 2 lần, hoặc người khác vừa tải lên xong) — tải lại trang rồi chọn ghi đè bản đó nếu cần.");
    }
    // check_violation trên report_type: loại file mới (vd ads_campaign_overview, 0137) mà DB chưa chạy migration mở loại đó.
    if (batchError.code === "23514" && /report_type/.test(batchError.message ?? "")) {
      throw featureOffError("nhận loại file này", "DB chưa mở report_type — migration 0137 Ads TikTok, 0139 Shopee, 0142 Ads Shopee, 0192 Shop+/Product Ads, 0193 file toàn shop Shopee, 0264 tồn kho TikTok, 0265 đơn hàng, 0266 đơn affiliate");
    }
    throw batchError;
  }
  const batch = importFromDb(batchData as DbImport);
  await insertRowsChunked(batch.id, parsed.rows);
  invalidateRawRowsCache(batch.id);
  return batch;
}

export async function deleteDataRawImport(importId: string): Promise<void> {
  const { data, error } = await supabase.from("brand_dataraw_imports").delete().eq("id", importId).select("id");
  if (error) throw error;
  invalidateRawRowsCache(importId);
  assertAffected(data, "xoá file Dữ Liệu Gốc");
}

// Danh sách batch rút gọn tối đa (không `columns`/`summary`) — dùng làm "dấu" nhận biết file nào đã
// up/ghi đè/xoá kể từ lần chốt số Report Tháng (lib/report/monthlySnapshot.ts). Vài trăm byte/batch.
export interface DataRawImportStamp {
  id: string;
  reportType: DataRawReportType;
  periodStart?: string;
  periodEnd?: string;
  importedAt: string;
}

export async function fetchDataRawImportStamps(brandId: string): Promise<DataRawImportStamp[]> {
  const { data, error } = await supabase
    .from("brand_dataraw_imports")
    .select("id, report_type, period_start, period_end, imported_at")
    .eq("brand_id", brandId);
  if (error) throw error;
  return ((data as { id: string; report_type: string; period_start: string | null; period_end: string | null; imported_at: string }[]) ?? []).map((r) => ({
    id: r.id,
    reportType: r.report_type as DataRawReportType,
    periodStart: r.period_start ?? undefined,
    periodEnd: r.period_end ?? undefined,
    importedAt: r.imported_at
  }));
}

// Lượt đọc nạp-trước-được (lib/db/prefetch.ts) — màn Dữ Liệu Gốc.
export const dataRawImportsRead = prefetchable("dataRawImports", fetchDataRawImports);
