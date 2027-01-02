// HCNS — bảng giờ công tháng (02/01/2027). KHÔNG có công thức riêng: giờ của từng người đi qua `payLines` (cùng luật với
// lương ở pnl.ts, sheet chấm công và tab Tôi), giờ của ca qua `billableSessionHours`. Chỉ GIỜ, không có tiền — tiền ở Kế Toán / P&L.
import type { BrandMonthlyCommitment, LiveSession, Talent } from "../../types";
import { billableSessionHours } from "../pnl";
import { isUnconfirmedPast } from "../sessionStatus";
import { isScheduleOnly } from "../reportPlatform";
import { payLines } from "../shiftLog/sheetRows";
import { feedReport, feedSegments, feedSession, talentMap } from "../shiftLog/history";

/** Giờ live TikTok đo từ sàn lệch giờ công của ca từ mức này thì đưa vào danh sách cần kiểm. */
export const CHECK_DIFF_MIN = 30;

/** Giờ live lưu theo ca có đủ tin để so không. Shopee: Live List không có mã phiên, đo 12/2026 ra 17/17 báo nhầm. */
const LIVE_MINUTES_TRUSTED: Record<LiveSession["platform"], boolean> = { TikTok: true, Shopee: false, Website: false };

export interface HrLine {
  sessionId: string;
  /** brand × sàn, cùng khoá với HrAccount.key. */
  accountKey: string;
  date: string;
  start: string;
  end: string;
  brandName: string;
  platform: string;
  role: "host" | "co_host";
  /** Phút theo lịch (hoặc đoạn) trước khi cộng trừ khai báo. */
  base: number;
  minutes: number;
  night: number;
  ot: number;
  early: number;
  late: number;
}

export interface HrPerson {
  talentId: string;
  name: string;
  fullName: string;
  shifts: number;
  minutes: number;
  hostMinutes: number;
  coHostMinutes: number;
  night: number;
  ot: number;
  early: number;
  late: number;
  days: number[]; // [0] = ngày 1, phút
  lines: HrLine[];
}

export interface HrAccount {
  key: string;
  brandName: string;
  platform: string;
  shifts: number;
  caMinutes: number;
  hostMinutes: number;
  coHostMinutes: number;
  noAssistant: number;
  committedHours: number | null;
}

export interface HrCheck {
  sessionId: string;
  date: string;
  start: string;
  end: string;
  brandName: string;
  platform: string;
  people: string;
  reason: string;
}

export interface HrMonth {
  people: HrPerson[];
  accounts: HrAccount[];
  checks: HrCheck[];
}

/** Từ mức này trong một ngày thì tô nổi để HCNS hỏi lại. */
export const HEAVY_DAY_MIN = 12 * 60;

export const accountMinutes = (p: HrPerson, key: string) => p.lines.reduce((sum, l) => (l.accountKey === key ? sum + l.minutes : sum), 0);

const hours = (min: number) => Math.round((min / 60) * 10) / 10;

export function buildHrMonth(input: { month: string; sessions: LiveSession[]; talents: Talent[]; commitments: BrandMonthlyCommitment[] }): HrMonth {
  const { month, sessions, talents } = input;
  const names = talentMap(talents);
  const [y, m] = month.split("-").map(Number);
  const dayCount = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const people = new Map<string, HrPerson>();
  const accounts = new Map<string, HrAccount>();
  const checks: HrCheck[] = [];

  const ordered = sessions
    .filter((s) => s.date.startsWith(month) && s.status !== "Cancelled" && !s.isBackfill)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  for (const s of ordered) {
    const platform = s.platform || "TikTok";
    const flag = (reason: string) =>
      checks.push({
        sessionId: s.id, date: s.date, start: s.startTime.slice(0, 5), end: s.endTime.slice(0, 5), brandName: s.brandName, platform,
        people: [s.hostName, s.coHostName].filter(Boolean).join(" / "), reason
      });
    if (isUnconfirmedPast(s)) {
      flag("Qua giờ nhưng chưa có dữ liệu đã live — chưa tính công");
      continue;
    }
    const lines = payLines(feedSession(s), feedReport(s), feedSegments(s), names);
    if (s.status !== "Completed") continue;

    const caMinutes = Math.round(billableSessionHours(s) * 60);
    if (!s.report && !isScheduleOnly(s)) flag("Chưa giao ca — công đang tính đủ theo lịch");
    if (!lines.some((l) => l.role === "host")) flag("Chưa có host");
    const live = LIVE_MINUTES_TRUSTED[s.platform || "TikTok"] ? s.liveDurationMinutes ?? 0 : 0;
    if (live > 0 && Math.abs(live - caMinutes) >= CHECK_DIFF_MIN) flag(`Giờ trên sàn ${hours(live)}h, giờ công của ca ${hours(caMinutes)}h`);

    const key = `${s.brandId}|${platform}`;
    let a = accounts.get(key);
    if (!a) {
      const committed = input.commitments
        .filter((c) => c.brandId === s.brandId && c.platform === platform && c.periodMonth.startsWith(month))
        .reduce((sum, c) => sum + (c.committedHours ?? 0), 0);
      a = { key, brandName: s.brandName, platform, shifts: 0, caMinutes: 0, hostMinutes: 0, coHostMinutes: 0, noAssistant: 0, committedHours: committed > 0 ? committed : null };
      accounts.set(key, a);
    }
    a.shifts += 1;
    a.caMinutes += caMinutes;
    if (!lines.some((l) => l.role === "co_host")) a.noAssistant += 1;

    const seen = new Set<string>();
    for (const l of lines) {
      if (l.role === "host") a.hostMinutes += l.minutes;
      else a.coHostMinutes += l.minutes;
      let p = people.get(l.pid);
      if (!p) {
        p = { talentId: l.pid, name: l.name, fullName: l.fullName, shifts: 0, minutes: 0, hostMinutes: 0, coHostMinutes: 0, night: 0, ot: 0, early: 0, late: 0, days: Array.from({ length: dayCount }, () => 0), lines: [] };
        people.set(l.pid, p);
      }
      if (!seen.has(l.pid)) {
        seen.add(l.pid);
        p.shifts += 1;
      }
      p.minutes += l.minutes;
      if (l.role === "host") p.hostMinutes += l.minutes;
      else p.coHostMinutes += l.minutes;
      p.night += l.nightMinutes;
      p.ot += l.otMinutes;
      p.early += l.earlyMinutes;
      p.late += l.lateMinutes;
      p.days[Number(s.date.slice(8, 10)) - 1] += l.minutes;
      p.lines.push({
        sessionId: s.id, accountKey: key, date: s.date, start: s.startTime.slice(0, 5), end: s.endTime.slice(0, 5), brandName: s.brandName, platform,
        role: l.role, base: l.baseMinutes, minutes: l.minutes, night: l.nightMinutes, ot: l.otMinutes, early: l.earlyMinutes, late: l.lateMinutes
      });
    }
  }

  return {
    people: [...people.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "vi")),
    accounts: [...accounts.values()].sort((a, b) => a.brandName.localeCompare(b.brandName) || a.platform.localeCompare(b.platform)),
    checks
  };
}
