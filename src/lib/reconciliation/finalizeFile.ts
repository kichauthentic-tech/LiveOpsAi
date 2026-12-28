// Một file số liệu theo ca đi hết đường: đọc → nhận kênh → lưu Dữ Liệu Gốc → khớp ca → ghi vào ca. Chỉ bảng Chốt số ca
// gọi đường này: file theo ca không tải ở chỗ nào khác (27/12).
//
// Tự ghi, trừ ba trường hợp giữ lại và nói vì sao: tổng ca khác tổng file, file cũ hơn lần đã ghi, DB chưa lưu được số cũ (0271).

import type { LiveSession } from "../../types";
import { createOrReplaceDataRawImport, fetchDataRawImports, fetchDataRawRows, findExistingImportForMonth } from "../db/brandDataRaw";
import {
  applyReconciliation, fetchHandoverGmv, fetchReconWrites, fetchReconciliationBatches, fetchReconciliationPreview, fetchReconciliationRows, guessReconChannel,
  importReconciliationFromParsed, type ReconciliationBatch, type ReconciliationRow, type ReconShare
} from "../db/liveReconciliation";
import { parseDataRawExcel, type ParsedDataRawImport } from "../dataraw/parseDataRawExcel";
import { liveListNeedsMerge, mergeShopeeLiveList } from "../dataraw/shopeeFiles";
import { SNAPSHOT_FILE_TYPE, snapshotRowsFromParsed } from "../liveSnapshot/extractRooms";
import { platformOf, type ReportPlatform } from "../reportPlatform";
import { askItems, blocksWrite, fixShareLabels, olderThanWritten, pickChannel, shiftTotals, type AskItem, type ShiftTotal } from "./finalize";
import { checkReconGroups } from "./groupCheck";

export interface ReadFile {
  fileName: string;
  platform: ReportPlatform;
  parsed: ParsedDataRawImport;
  /** Kênh nhận ra từ mã phiên; null = phải hỏi. */
  brandId: string | null;
}

const PLATFORMS: ReportPlatform[] = ["TikTok", "Shopee"];

/** Đọc file và nhận kênh. File không phải Creator-Live-Performance / Live List thì báo lỗi, không đoán. */
export async function readFinalizeFile(file: File): Promise<ReadFile> {
  for (const platform of PLATFORMS) {
    let parsed: ParsedDataRawImport;
    let roomIds: string[];
    try {
      parsed = await parseDataRawExcel(file, SNAPSHOT_FILE_TYPE[platform]);
      roomIds = snapshotRowsFromParsed(parsed, platform).rows.map((r) => r.roomId);
    } catch {
      continue; // không phải file của sàn này, thử sàn kia
    }
    const shopId = typeof parsed.summary?.shopId === "string" ? parsed.summary.shopId : undefined;
    return { fileName: file.name, platform, parsed, brandId: pickChannel(await guessReconChannel(platform, roomIds, shopId), platform) };
  }
  throw new Error("Không phải file Creator-Live-Performance (TikTok) hoặc Live List (Shopee).");
}

/** TikTok: file không phủ hết kỳ bản đã lưu của tháng ⇒ ghép theo Room ID (phiên trùng lấy số file mới), không xoá phiên của bản cũ. */
export function mergeTikTokRooms(oldRows: Record<string, unknown>[], old: { periodStart?: string; periodEnd?: string }, next: ParsedDataRawImport): ParsedDataRawImport {
  const id = (r: Record<string, unknown>) => String(r["Room ID"] ?? "");
  const fresh = new Set(next.rows.map(id));
  const min = (a?: string, b?: string) => (a && b ? (a < b ? a : b) : a ?? b);
  const max = (a?: string, b?: string) => (a && b ? (a > b ? a : b) : a ?? b);
  const periodStart = min(old.periodStart, next.periodStart);
  const periodEnd = max(old.periodEnd, next.periodEnd);
  return { ...next, periodStart, periodEnd, periodLabel: `${periodStart} ~ ${periodEnd}`, rows: [...next.rows, ...oldRows.filter((r) => !fresh.has(id(r)))] };
}

/** Ghép bản đã lưu của tháng với file mới lệch kỳ, theo cách của từng sàn. */
export const MERGE_SHIFT_FILE: Record<ReportPlatform, (oldRows: Record<string, unknown>[], old: { periodStart?: string; periodEnd?: string }, next: ParsedDataRawImport) => ParsedDataRawImport> = {
  TikTok: mergeTikTokRooms,
  Shopee: (oldRows, _old, next) => mergeShopeeLiveList(oldRows, next)
};

export async function saveFinalizeFile(brandId: string, platform: ReportPlatform, fileName: string, parsed: ParsedDataRawImport) {
  const type = SNAPSHOT_FILE_TYPE[platform];
  const target = findExistingImportForMonth(await fetchDataRawImports(brandId, type), { brandId, reportType: type }, parsed.periodStart);
  let toSave = parsed;
  if (target && liveListNeedsMerge(target, parsed)) {
    const old = (await fetchDataRawRows(target.id)).map((r) => r.raw);
    toSave = MERGE_SHIFT_FILE[platform](old, target, parsed);
  }
  return createOrReplaceDataRawImport(brandId, type, fileName, toSave, target?.id);
}

export interface BatchView {
  batch: ReconciliationBatch;
  rows: ReconciliationRow[];
  shares: ReconShare[];
  asks: AskItem[];
  /** Mỗi ca: GMV và giờ live theo file, kèm số lúc giao ca. */
  totals: ShiftTotal[];
}

/** Đọc một lần tải: phiên, cách chia, và những chỗ cần hỏi. `sessions` có thể là ca của mọi kênh. */
export async function loadBatchView(batch: ReconciliationBatch, sessions: LiveSession[], gmvLabel?: string): Promise<BatchView> {
  const [rows, preview] = await Promise.all([fetchReconciliationRows(batch.id), fetchReconciliationPreview(batch.id)]);
  const shares = preview && fixShareLabels(preview, rows);
  const own = sessions.filter((s) => s.brandId === batch.brandId && platformOf(s) === batch.platform);
  let map: Map<string, ReconShare[]> | null = null;
  if (shares) {
    map = new Map();
    for (const sh of shares) map.set(sh.rowId, [...(map.get(sh.rowId) ?? []), sh]);
  }
  const check = checkReconGroups({
    rows, shares: map, sessions: own, appliedAt: batch.appliedAt, periodStart: batch.periodStart, periodEnd: batch.periodEnd,
    batchCreatedAt: batch.createdAt
  });
  const totals = shiftTotals(shares ?? [], rows, own, await fetchHandoverGmv([...new Set((shares ?? []).map((s) => s.sessionId))]));
  return { batch, rows, shares: shares ?? [], totals, asks: askItems(check, rows, own, totals, gmvLabel) };
}

export type HoldReason = "mismatch" | "older" | "no_match" | "no_restore";
export interface FinalizeResult {
  written: number;
  hold?: HoldReason;
  gmvBefore?: number;
  gmvAfter?: number;
}

export const HOLD_TEXT: Record<HoldReason, string> = {
  mismatch: "Chưa ghi: tổng các ca khác tổng file.",
  older: "Chưa ghi: file này cũ hơn lần đã ghi, ghi vào sẽ làm giảm số liệu.",
  no_match: "Chưa ghi: không phiên nào trong file trùng giờ ca của kênh. Mở dòng kênh bên dưới để nhập ca từ file.",
  no_restore: "Chưa ghi: hệ thống chưa lưu được số cũ để khôi phục."
};

/** File cũ hơn lần đã ghi. Hỏi TRƯỚC khi lưu Dữ Liệu Gốc: lưu là ghép, phiên trùng lấy số file vừa tải nên file cũ cũng kéo số report xuống. */
export async function isOlderFile(brandId: string, platform: ReportPlatform, parsed: ParsedDataRawImport): Promise<boolean> {
  if (!parsed.periodStart || !parsed.periodEnd) return false;
  return olderThanWritten(parsed, await fetchReconciliationBatches(parsed.periodStart, parsed.periodEnd, { brandId, platform }));
}

/** Khớp file với ca của kênh rồi ghi. Không lưu Dữ Liệu Gốc ở đây (gọi saveFinalizeFile trước nếu là file mới tải). */
export async function writeFinalizeFile(brandId: string, platform: ReportPlatform, fileName: string | undefined, parsed: ParsedDataRawImport, sessions: LiveSession[], acceptOlder = false): Promise<FinalizeResult> {
  const from = parsed.periodStart ?? "";
  const to = parsed.periodEnd ?? "";
  const older = !acceptOlder && (await isOlderFile(brandId, platform, parsed));
  const id = await importReconciliationFromParsed(fileName, parsed, brandId, platform);
  const batch: ReconciliationBatch = { id, brandId, platform, periodStart: parsed.periodStart, periodEnd: parsed.periodEnd, rowCount: parsed.rows.length, createdAt: new Date().toISOString() };
  const view = await loadBatchView(batch, sessions);
  if (view.shares.length === 0) return { written: 0, hold: "no_match" };
  if (blocksWrite(view.asks)) return { written: 0, hold: "mismatch" };
  if (older) return { written: 0, hold: "older" };
  // Không có 0271 thì ghi là mất số cũ ⇒ để người bấm Ghi vào ca.
  if ((await fetchReconWrites(from, to)) === null) return { written: 0, hold: "no_restore" };
  const written = await applyReconciliation(id);
  const w = (await fetchReconWrites(from, to))?.find((x) => x.batchId === id);
  return { written, gmvBefore: w?.gmvBefore, gmvAfter: w?.gmvAfter };
}
