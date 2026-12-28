// Luật của bảng Chốt số ca (27/12). Hàm thuần, không đọc DB, không đổi số.
//
// Một ca được coi là ĐÃ CHỐT khi số lấy từ file sàn tải sau khi ca kết thúc ≥ 7 ngày. Đo trên file tháng 11 của 6 kênh: phiên 1–3 ngày
// tuổi còn tăng 12% GMV, 3–7 ngày còn 4,7%, từ 7 ngày trở lên 0,2% ⇒ mỗi tuần tải một lần là đủ, không cần tải lại mãi.

import type { LiveSession } from "../../types";
import { dataSourceTier } from "../dataSource";
import { isScheduleOnly, platformOf, sessionBrandMonthKey, type ReportPlatform } from "../reportPlatform";
import { sessionWindowMs } from "../sessionStatus";
import type { ReconciliationRow, ReconShare } from "../db/liveReconciliation";
import type { CheckIssue, ReconCheck } from "./groupCheck";
import { classifyOutsideRow } from "./outsideRows";

export const FINAL_AGE_DAYS = 7;
/** Phiên bật sớm / tắt muộn hơn ca quá mức này mới hỏi (dưới đó là chuyện thường ngày). */
export const OFF_HOURS_MIN = 30;
/** Phiên sát giờ ca mà không thuộc ca nào: chỉ hỏi khi có tiền thật. */
export const NEAR_GMV_MIN = 1_000_000;

const DAY = 86_400_000;

/** final = đã chốt · growing = đã có số file sàn nhưng ca còn mới · due = quá 7 ngày chưa chốt · waiting = ca mới, chưa có số file sàn. */
export type FinalState = "final" | "growing" | "due" | "waiting";

/** null = ca không cần chốt (huỷ, chưa xong, sàn chỉ có lịch). `closed` = tháng đã phát hành report, sổ đã đóng. */
export function finalState(s: LiveSession, nowMs: number, closed = false): FinalState | null {
  if (s.status === "Cancelled" || isScheduleOnly(s)) return null;
  const end = sessionWindowMs(s)[1];
  if (end > nowMs) return null;
  const fromFile = dataSourceTier(s) === "reconciled";
  // Ca nhập bổ sung sinh ra từ chính file sàn nên không có gì để chốt lại.
  if (closed || (fromFile && s.isBackfill)) return "final";
  const at = s.reconciledAt ? Date.parse(s.reconciledAt) : NaN;
  if (fromFile && (!Number.isFinite(at) || at - end >= FINAL_AGE_DAYS * DAY)) return "final";
  if (nowMs - end >= FINAL_AGE_DAYS * DAY) return "due";
  return fromFile ? "growing" : "waiting";
}

export interface ChannelMonth {
  key: string;
  month: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  closed: boolean;
  total: number;
  counts: Record<FinalState, number>;
  gmv: number;
  /** GMV đang nằm trên các ca quá 7 ngày chưa chốt. */
  dueGmv: number;
  /** Lần gần nhất kênh nhận số file sàn (mọi tháng). */
  lastWriteMs: number | null;
  /** Đến lúc tải file: có ca quá hạn và 7 ngày qua chưa ghi lần nào. */
  needsFile: boolean;
}

export const channelKey = (brandId: string, platform: string) => `${brandId}|${platform}`;

/** Mỗi kênh có ca đã chạy trong tháng là một dòng. Kênh cần tải file lên đầu, rồi tới kênh nhiều GMV. */
export function channelMonths(sessions: LiveSession[], month: string, nowMs: number, isClosed: (s: LiveSession) => boolean): ChannelMonth[] {
  const last = new Map<string, number>();
  for (const s of sessions) {
    if (dataSourceTier(s) !== "reconciled" || !s.reconciledAt || s.isBackfill) continue;
    const k = channelKey(s.brandId, platformOf(s));
    last.set(k, Math.max(last.get(k) ?? 0, Date.parse(s.reconciledAt)));
  }
  const out = new Map<string, ChannelMonth>();
  for (const s of sessions) {
    if (!s.date.startsWith(month)) continue;
    const closed = isClosed(s);
    const st = finalState(s, nowMs, closed);
    if (!st) continue;
    const key = channelKey(s.brandId, platformOf(s));
    const c = out.get(key) ?? {
      key, month, brandId: s.brandId, brandName: s.brandName, platform: platformOf(s), closed, total: 0,
      counts: { final: 0, growing: 0, due: 0, waiting: 0 }, gmv: 0, dueGmv: 0, lastWriteMs: last.get(key) ?? null, needsFile: false
    };
    c.total++;
    c.counts[st]++;
    c.gmv += s.actualGmv ?? 0;
    if (st === "due") c.dueGmv += s.actualGmv ?? 0;
    out.set(key, c);
  }
  for (const c of out.values()) c.needsFile = c.counts.due > 0 && (c.lastWriteMs == null || nowMs - c.lastWriteMs >= FINAL_AGE_DAYS * DAY);
  return [...out.values()].sort((a, b) => Number(b.needsFile) - Number(a.needsFile) || b.gmv - a.gmv);
}

/** Kênh có file trong tháng nhưng chưa có ca nào (mọi phiên phải nhập bổ sung): vẫn cần một dòng để mở ra nhập ca. */
export function fileOnlyChannels(channels: ChannelMonth[], files: { brandId: string; platform: ReportPlatform }[], month: string, nameOf: (brandId: string) => string): ChannelMonth[] {
  const has = new Set(channels.map((c) => c.key));
  return files.filter((f) => !has.has(channelKey(f.brandId, f.platform))).map((f) => ({
    key: channelKey(f.brandId, f.platform), month, brandId: f.brandId, brandName: nameOf(f.brandId), platform: f.platform, closed: false, total: 0,
    counts: { final: 0, growing: 0, due: 0, waiting: 0 }, gmv: 0, dueGmv: 0, lastWriteMs: null, needsFile: false
  }));
}

/** Tháng còn ca quá hạn của kênh, chỉ xét tháng này và tháng trước (tháng cũ hơn không nhắc). */
export function dueByChannel(sessions: LiveSession[], months: string[], nowMs: number, closedKeys: { has(key: string): boolean }): ChannelMonth[] {
  return months.flatMap((m) => channelMonths(sessions, m, nowMs, (s) => closedKeys.has(sessionBrandMonthKey(s)))).filter((c) => c.needsFile);
}

// ---------------------------------------------------------------------------
// Năm trường hợp phải hỏi người. Mọi thứ khác app tự ghi.
// ---------------------------------------------------------------------------

export type AskKind = "sum_mismatch" | "no_room" | "off_hours" | "near_shift" | "split_changed";
export interface AskLine {
  text: string;
  sessionId?: string;
  rowId?: string;
}
export interface AskItem {
  kind: AskKind;
  title: string;
  hint: string;
  lines: AskLine[];
}

const ASK_ORDER: AskKind[] = ["sum_mismatch", "split_changed", "no_room", "off_hours", "near_shift"];

export function askItems(check: ReconCheck, rows: ReconciliationRow[], sessions: LiveSession[], gmvLabel = "GMV"): AskItem[] {
  const by = (kind: CheckIssue["kind"]) => check.issues.filter((i) => i.kind === kind);
  const line = (i: CheckIssue): AskLine => ({ text: i.text, sessionId: i.sessionId, rowId: i.rowId });
  const near = rows
    .filter((r) => r.bucket === "unassigned" && r.gmv >= NEAR_GMV_MIN && classifyOutsideRow(r, sessions) === "near_shift")
    .map((r): AskLine => ({ text: r.roomTitle || r.roomId, rowId: r.id }));
  const items: Record<AskKind, AskItem> = {
    sum_mismatch: { kind: "sum_mismatch", title: "Tổng các ca khác tổng file", hint: "Chưa ghi vào ca. Xem lại giờ ca hoặc số đã nhập tay.", lines: by("sum_mismatch").map(line) },
    split_changed: { kind: "split_changed", title: "Ca đã ghi nhưng cách chia vừa đổi", hint: "Tổng không đổi. Bấm Ghi lại để lấy cách chia mới.", lines: by("chip_stale").map(line) },
    no_room: { kind: "no_room", title: "Ca đã live nhưng file không có phiên", hint: "Ca có live thật không, hay file tải thiếu ngày?", lines: by("no_room").map(line) },
    off_hours: { kind: "off_hours", title: `Phiên lệch giờ ca trên ${OFF_HOURS_MIN} phút`, hint: `${gmvLabel} phần lệch vẫn tính cho ca. Xem lại giờ ca nếu host đã live bù.`, lines: by("outside_shift").map(line) },
    near_shift: { kind: "near_shift", title: "Phiên sát giờ ca nhưng không thuộc ca nào", hint: "Có thể ca bị lệch giờ hoặc thiếu ca trên lịch.", lines: near }
  };
  return ASK_ORDER.map((k) => items[k]).filter((i) => i.lines.length > 0);
}

/** Phiên chỉ khớp một ca thì ca đó nhận trọn số file, không có gì để ước tính. DB vẫn trả nhãn "time" khi file giao ca chụp lúc GMV còn 0
 *  (27/12: 3 ca FUJIWA T12 bị ghi "ước tính theo giờ"). Chỉ sửa nhãn, không đụng số. */
export function fixShareLabels(shares: ReconShare[], rows: ReconciliationRow[]): ReconShare[] {
  const single = new Set(rows.filter((r) => new Set(r.matchedSessionIds).size === 1).map((r) => r.id));
  return shares.map((s) => (s.method === "time" && single.has(s.rowId) ? { ...s, method: "whole" } : s));
}

/** Chỉ trường hợp này không được ghi: ghi vào là ghi sai tiền. */
export const blocksWrite = (items: AskItem[]) => items.some((i) => i.kind === "sum_mismatch");

// ---------------------------------------------------------------------------
// File là của kênh nào
// ---------------------------------------------------------------------------

export interface ChannelHit {
  brandId: string;
  hits: number;
  sameShop: boolean;
}

/** Trùng từ mấy phiên thì tin là của kênh đó. */
const MIN_HITS: Record<ReportPlatform, number> = { TikTok: 1, Shopee: 3 };

/** Kênh chắc chắn của file, hoặc null để hỏi. Mã phiên TikTok là duy nhất nên trùng một mã là đủ; mã phiên Shopee đặt theo ngày giờ nên
 *  cần đúng mã shop, hoặc trùng từ 3 phiên trở lên. Hai kênh cùng trùng thì kênh thắng phải chiếm ≥ 90%. */
export function pickChannel(hits: ChannelHit[], platform: ReportPlatform): string | null {
  const shops = hits.filter((h) => h.sameShop);
  if (shops.length === 1) return shops[0].brandId;
  const pool = (shops.length > 1 ? shops : hits).slice().sort((a, b) => b.hits - a.hits);
  const total = pool.reduce((s, h) => s + h.hits, 0);
  const top = pool[0];
  if (!top || top.hits === 0 || top.hits / total < 0.9) return null;
  return top.hits >= MIN_HITS[platform] ? top.brandId : null;
}

/** File kết thúc sớm hơn lần đã ghi mà vẫn trùng kỳ ⇒ rất có thể là file cũ tải lại; ghi vào sẽ kéo số xuống. */
export function olderThanWritten(file: { periodStart?: string; periodEnd?: string }, written: { periodStart?: string; periodEnd?: string; appliedAt?: string }[]): boolean {
  if (!file.periodStart || !file.periodEnd) return false;
  return written.some((w) => w.appliedAt && w.periodStart && w.periodEnd && w.periodEnd > file.periodEnd! && w.periodStart <= file.periodEnd!);
}
