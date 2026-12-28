// Luật của bảng Chốt số ca (27/12). Hàm thuần, không đọc DB, không đổi số.
//
// Một ca được coi là ĐÃ CHỐT khi số lấy từ file sàn tải sau khi ca kết thúc ≥ 7 ngày. Đo trên file tháng 11 của 6 kênh: phiên 1–3 ngày
// tuổi còn tăng 12% GMV, 3–7 ngày còn 4,7%, từ 7 ngày trở lên 0,2% ⇒ mỗi tuần tải một lần là đủ, không cần tải lại mãi.

import type { LiveSession } from "../../types";
import { dataSourceTier } from "../dataSource";
import { isScheduleOnly, platformOf, sessionBrandMonthKey, type ReportPlatform } from "../reportPlatform";
import { sessionWindowMs } from "../sessionStatus";
import { sessionMinutes } from "../staffSegments";
import { fmtVndFull } from "../format";
import type { ReconciliationRow, ReconShare } from "../db/liveReconciliation";
import type { CheckIssue, ReconCheck } from "./groupCheck";

export const FINAL_AGE_DAYS = 7;
/** File sàn thấp hơn số lúc giao ca quá mức này (cả tỷ lệ lẫn số tiền) thì hỏi. */
export const GMV_DROP_PCT = 2;
export const GMV_DROP_MIN = 200_000;
/** File sàn cao hơn số lúc giao ca quá mức này thì hỏi (đo T11: tăng 3–11% là bình thường). */
export const GMV_RISE_PCT = 30;
export const GMV_RISE_MIN = 1_000_000;
/** Giờ live của ca ít hơn giờ lịch quá số phút này thì hỏi. */
export const SHORT_MIN = 30;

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
// Chỗ phải hỏi người: mỗi ca chỉ so GMV và giờ live. Mọi thứ khác app tự ghi.
// ---------------------------------------------------------------------------

export type AskKind = "sum_mismatch" | "split_changed" | "no_room" | "gmv_gap" | "short_hours";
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

export interface ShiftTotal {
  sessionId: string;
  /** GMV theo file sàn. */
  gmv: number;
  liveMin: number;
  /** GMV lúc giao ca; không có = ca không có file giao ca. */
  handover?: number;
}

/** Cộng phần của từng ca trên mọi phiên. Giờ live: phiên của riêng một ca tính trọn thời lượng, phiên chung nhiều ca tính phần nằm trong ca. */
export function shiftTotals(shares: ReconShare[], rows: ReconciliationRow[], sessions: LiveSession[], handover: Map<string, number>): ShiftTotal[] {
  const byRow = new Map(rows.map((r) => [r.id, r]));
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const perRow = new Map<string, number>();
  for (const sh of shares) perRow.set(sh.rowId, (perRow.get(sh.rowId) ?? 0) + 1);
  const m = new Map<string, ShiftTotal>();
  for (const sh of shares) {
    const t = m.get(sh.sessionId) ?? { sessionId: sh.sessionId, gmv: 0, liveMin: 0, handover: handover.get(sh.sessionId) };
    const r = byRow.get(sh.rowId);
    const s = byId.get(sh.sessionId);
    t.gmv += sh.gmv;
    if (r && s && (perRow.get(sh.rowId) ?? 0) > 1 && r.startedAt && r.endedAt) {
      const [from, to] = sessionWindowMs(s);
      t.liveMin += Math.max(0, Math.min(to, Date.parse(r.endedAt)) - Math.max(from, Date.parse(r.startedAt))) / 60_000;
    } else t.liveMin += r?.durationMinutes ?? 0;
    m.set(sh.sessionId, t);
  }
  return [...m.values()];
}

const hhmm = (min: number) => `${Math.floor(min / 60)}h${String(Math.round(min) % 60).padStart(2, "0")}`;
const vnTime = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(11, 16);

/** Phiên ngoài ca cách ca không quá 30 phút: chỉ nhắc kèm ca đang thiếu giờ hoặc không có phiên. */
function nearbyOutside(s: LiveSession | undefined, rows: ReconciliationRow[]): string {
  if (!s) return "";
  const [from, to] = sessionWindowMs(s);
  const near = rows.filter((r) => r.bucket === "unassigned" && r.startedAt && r.endedAt && Date.parse(r.startedAt) < to + 30 * 60_000 && Date.parse(r.endedAt) > from - 30 * 60_000);
  return near.length ? `. Phiên ngoài ca sát giờ: ${near.map((r) => `${vnTime(r.startedAt!)}–${vnTime(r.endedAt!)} (${fmtVndFull(r.gmv)})`).join(", ")}` : "";
}

const ASK_ORDER: AskKind[] = ["sum_mismatch", "split_changed", "no_room", "gmv_gap", "short_hours"];

export function askItems(check: ReconCheck, rows: ReconciliationRow[], sessions: LiveSession[], totals: ShiftTotal[], gmvLabel = "GMV"): AskItem[] {
  const by = (kind: CheckIssue["kind"]) => check.issues.filter((i) => i.kind === kind);
  const line = (i: CheckIssue): AskLine => ({ text: i.text, sessionId: i.sessionId, rowId: i.rowId });
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const gaps = totals.flatMap((t) => {
    if (!t.handover) return [];
    const d = t.gmv - t.handover;
    const off = (d < 0 && -d >= GMV_DROP_MIN && -d > (t.handover * GMV_DROP_PCT) / 100) || (d >= GMV_RISE_MIN && d > (t.handover * GMV_RISE_PCT) / 100);
    return off ? [{ d: Math.abs(d), line: { sessionId: t.sessionId, text: `Lúc giao ca ${fmtVndFull(t.handover)}, theo file ${fmtVndFull(t.gmv)} (${d > 0 ? "+" : "-"}${fmtVndFull(Math.abs(d))})` } }] : [];
  });
  const short = totals.flatMap((t) => {
    const s = byId.get(t.sessionId);
    if (!s || t.liveMin <= 0) return [];
    const plan = sessionMinutes(s);
    const miss = plan - t.liveMin;
    return miss > SHORT_MIN ? [{ d: miss, line: { sessionId: t.sessionId, text: `Live ${hhmm(t.liveMin)} trên ca ${hhmm(plan)}${nearbyOutside(s, rows)}` } }] : [];
  });
  const sorted = (x: { d: number; line: AskLine }[]) => x.sort((a, b) => b.d - a.d).map((g) => g.line);
  const items: Record<AskKind, AskItem> = {
    sum_mismatch: { kind: "sum_mismatch", title: "Tổng các ca khác tổng file", hint: "Chưa ghi vào ca. Xem lại giờ ca hoặc số đã nhập tay.", lines: by("sum_mismatch").map(line) },
    split_changed: { kind: "split_changed", title: "Ca đã ghi nhưng cách chia vừa đổi", hint: "Tổng không đổi. Bấm Ghi lại để lấy cách chia mới.", lines: by("chip_stale").map(line) },
    no_room: { kind: "no_room", title: "Ca đã live nhưng file không có phiên", hint: "Ca có live thật không, hay file tải thiếu ngày?", lines: by("no_room").map((i) => ({ ...line(i), text: i.text + nearbyOutside(i.sessionId ? byId.get(i.sessionId) : undefined, rows) })) },
    gmv_gap: { kind: "gmv_gap", title: `${gmvLabel} file sàn lệch nhiều so với lúc giao ca`, hint: "Giảm thường do huỷ đơn. Tăng nhiều thì xem ca có thiếu phòng lúc giao ca không.", lines: sorted(gaps) },
    short_hours: { kind: "short_hours", title: `Giờ live thiếu hơn ${SHORT_MIN} phút so với giờ ca`, hint: "Ca tắt sớm, hoặc còn phiên chưa được tính cho ca.", lines: sorted(short) }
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
