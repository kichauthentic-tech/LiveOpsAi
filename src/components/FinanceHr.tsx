import { platformText } from "../lib/metricGlossary";
import React, { useMemo, useState } from "react";
import { defaultViewMonth } from "../lib/defaultMonth";
import type { TermsPeriod } from "../lib/commercial/terms";
import {
  LiveSession,
  Talent,
  SessionFinance,
  SystemUser,
  Brand,
  BrandPlatformRate,
  TalentRateHistoryEntry,
  BrandPlatformRateHistoryEntry
} from "../types";
import { DollarSign, TrendingUp, CheckCircle2, XCircle, Clock, ChevronRight } from "lucide-react";
import { PNL_MISSING_LABEL, PnlMissingInput, computeSessionPnl, isPnlSession } from "../lib/pnl";
import { sessionAdsCost } from "../lib/metrics/adsCost";
import { DataSourceBadge, DataSourceLegend } from "./common/DataSourceBadge";
import { dataQuality } from "../lib/performance/hostPerformance";
import { errorMessage } from "../lib/errorMessage";
import { todayVn } from "../lib/performance/brandCommitment";
import { useToast } from "../hooks/useToast";
import { isUnconfirmedPast } from "../lib/sessionStatus";

import { fmtDateVn, fmtMonth, fmtFixed } from "../lib/format";
import { MonthPicker } from "./common/MonthPicker";
import { PageHeader } from "./common/PageHeader";
import { PlatformChip } from "./common/PlatformChip";
import { isScheduleOnly, schedulePlatformOf, SCHEDULE_PLATFORMS, type SchedulePlatform } from "../lib/reportPlatform";
import { InfoDot } from "./common/InfoDot";
import { buildOpsProfit } from "../lib/opsProfit";
import { OpsProfitPanel } from "./OpsProfitPanel";
interface FinanceHrProps {
  sessions: LiveSession[];
  talents: Talent[];
  financeRecords: SessionFinance[];
  users: SystemUser[];
  brands: Brand[];
  brandPlatformRates: BrandPlatformRate[];
  talentRateHistory: TalentRateHistoryEntry[];
  brandPlatformRateHistory: BrandPlatformRateHistoryEntry[];
  /** Điều khoản hợp tác (0191) — ca nằm trong một giai đoạn điều khoản thì doanh thu tính theo đó. */
  termPeriods?: TermsPeriod[];
  onUpdateFinance: (
    sessionId: string,
    patch: Partial<Pick<SessionFinance, "studioCost" | "notes">>
  ) => Promise<void>;
  onSetFinanceApproval: (sessionId: string, status: SessionFinance["approvalStatus"]) => Promise<void>;
  /** Trainer (0176) xem Finance để xếp người theo chi phí — chỉ đọc; ghi session_finance vẫn ceo/admin ở RLS. */
  readOnly?: boolean;
}

const money = (n: number) => Math.round(n).toLocaleString("vi-VN");

// Nhãn ngắn để gộp các mục thiếu của một ca thành MỘT nhãn trong bảng (10/10: trước đó mỗi mục
// một nhãn dài, 70/70 ca thiếu 2–3 mục → mỗi dòng cao 3–4 hàng). Nhãn đầy đủ nằm ở `title`.
const MISSING_SHORT: Record<PnlMissingInput, string> = {
  host_rate: "rate host",
  cohost_rate: "rate trợ live",
  brand_rate: "rate brand",
  commission_default: "% hoa hồng"
};

export const FinanceHr: React.FC<FinanceHrProps> = ({
  sessions,
  talents,
  financeRecords,
  users,
  brands,
  brandPlatformRates,
  talentRateHistory,
  brandPlatformRateHistory,
  termPeriods,
  onUpdateFinance,
  onSetFinanceApproval,
  readOnly = false
}) => {
  const { showToast } = useToast();
  const [savingId, setSavingId] = useState<string | null>(null);

  const financeBySessionId = useMemo(() => {
    const map: Record<string, SessionFinance> = {};
    for (const f of financeRecords) map[f.sessionId] = f;
    return map;
  }, [financeRecords]);

  const talentById = useMemo(() => {
    const map: Record<string, Talent> = {};
    for (const t of talents) map[t.id] = t;
    return map;
  }, [talents]);

  const brandById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brands) map[b.id] = b;
    return map;
  }, [brands]);

  const userNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const u of users) map[u.id] = u.name;
    return map;
  }, [users]);

  // Audit Module 3 (2026-09-18): trước đây là MỘT danh sách mọi ca Completed từ đầu tới giờ, tổng
  // cộng dồn cả đời — vài tháng nữa là vô nghĩa. Lọc theo tháng, mặc định tháng hiện tại (VN).
  const [month, setMonth] = useState(() => defaultViewMonth(todayVn(), sessions)); // tháng gần nhất có ca (lib/defaultMonth.ts)

  // Real P&L is only meaningful for sessions that actually ran and closed with real GMV/orders.
  // Ca backfill (sinh từ file để nạp bù tháng cũ, 0086) bỏ ra: rate card tháng đó không chuẩn.
  const completedSessions = useMemo(
    () =>
      sessions
        .filter((s) => isPnlSession(s, { includeBackfill: false }) && s.date.startsWith(month))
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [sessions, month]
  );
  // Ca nạp bù cùng tháng: không tính ở đây nhưng PHẢI nói ra — trước audit 2026-09-28 tháng 9 (47 ca, toàn nạp bù)
  // hiện "Không có phiên Completed nào" trong khi Bản Tin CEO (có tính ca nạp bù) báo 47 ca.
  const backfillCount = useMemo(
    () => sessions.filter((s) => isPnlSession(s, { includeBackfill: true }) && s.isBackfill && s.date.startsWith(month)).length,
    [sessions, month]
  );
  // #5 (audit workflow 2026-10-04): ca quá giờ tự thành "đã xong" kể cả khi không ai live. Không có bằng chứng
  // (số/report/giờ live) thì KHÔNG vào tiền — nhưng phải nói ra, không thì lương tháng thiếu mà không ai biết.
  const unconfirmed = useMemo(
    () => sessions.filter((s) => s.date.startsWith(month) && !s.isBackfill && isUnconfirmedPast(s)).sort((a, b) => (a.date < b.date ? -1 : 1)),
    [sessions, month]
  );
  // Độ tin cậy của con số tiền: tổng P&L cộng từ GMV, mà GMV thì có 3 bậc nguồn. Màn tiền phải
  // nói rõ bao nhiêu phần là số chốt — ký duyệt trên số tự khai và số đã đối soát là hai việc khác.
  const quality = useMemo(() => dataQuality(completedSessions.filter((s) => !isScheduleOnly(s))), [completedSessions]);

  const rows = useMemo(() => {
    return completedSessions.map((s) =>
      computeSessionPnl(s, financeBySessionId, talentById, brandById, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods ?? [])
    );
  }, [completedSessions, financeBySessionId, talentById, brandById, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods]);

  // Lãi ca live theo account (05/12): ca đã live của tháng + ca còn trong lịch (dự kiến) + 30 ngày gần nhất (GMV/giờ dự kiến).
  const today = todayVn();
  const ops = useMemo(() => {
    const calc = (s: LiveSession) =>
      computeSessionPnl(s, financeBySessionId, talentById, brandById, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods ?? []);
    const from = new Date(`${today}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 30);
    const fromIso = from.toISOString().slice(0, 10);
    const recent = sessions.filter((s) => s.date >= fromIso && s.date < today && isPnlSession(s, { includeBackfill: false })).map(calc);
    const upcoming = sessions.filter((s) => s.date.startsWith(month) && s.status === "Upcoming" && s.date >= today).map(calc);
    return buildOpsProfit({
      month,
      today,
      done: rows,
      recent,
      upcoming,
      termPeriods: termPeriods ?? [],
      returnRateOf: (brandId, platform) => brandPlatformRates.find((r) => r.brandId === brandId && r.platform === platform)?.returnRate ?? 0
    });
  }, [sessions, month, today, rows, financeBySessionId, talentById, brandById, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods]);

  // Luật tiền (WORKSPACE §4.5): chỉ CỘNG ca đủ dữ liệu (missingInputs rỗng) và luôn ghi "tính được X/Y ca". Trước đây tổng
  // cộng cả ca đang tính bằng rate 0 / % hoa hồng mặc định 15% trong code ⇒ 17/10 hiện "576.190.636 (100,0%)" trong khi
  // Dashboard ghi "Chưa tính được · 0/164 ca đủ dữ liệu tiền". Từng ca bên dưới vẫn hiện số tạm kèm nhãn "Thiếu …".
  const completeRows = useMemo(() => rows.filter((r) => r.missingInputs.length === 0), [rows]);
  // Bảng ca gập theo kênh brand × sàn (09/11). Tiền của nhóm chỉ cộng ca đủ dữ liệu (luật §4.5), ghi "x/y ca" khi thiếu.
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const rowGroups = useMemo(() => {
    const m = new Map<string, { key: string; brandName: string; platform: SchedulePlatform; rows: typeof rows; profit: number; complete: number; pending: number }>();
    for (const r of rows) {
      const p = schedulePlatformOf(r.session);
      const k = `${r.session.brandId}|${p}`;
      const g = m.get(k) ?? { key: k, brandName: r.session.brandName, platform: p, rows: [], profit: 0, complete: 0, pending: 0 };
      g.rows.push(r);
      if (r.missingInputs.length === 0) { g.profit += r.netProfit; g.complete += 1; }
      if (r.finance.approvalStatus !== "approved" && r.finance.approvalStatus !== "rejected") g.pending += 1;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => a.brandName.localeCompare(b.brandName) || a.platform.localeCompare(b.platform));
  }, [rows]);
  // Bố cục 18/10: mọi ca cùng thiếu đúng một bộ (đo T10: 215/215 ca "Thiếu rate host · rate trợ live · % commission") thì nhãn
  // từng dòng chỉ lặp lại khối cảnh báo phía trên 215 lần — ẩn đi; ca thiếu khác nhau thì ghi chữ vàng trên dòng (không còn
  // viên đỏ đặc).
  const uniformMissing = useMemo(() => {
    if (rows.length === 0 || rows.some((r) => r.missingInputs.length === 0)) return false;
    const key = (r: (typeof rows)[number]) => [...r.missingInputs].sort().join("|");
    const first = key(rows[0]);
    return rows.every((r) => key(r) === first);
  }, [rows]);
  const totals = useMemo(
    () =>
      completeRows.reduce(
        (acc, r) => ({
          grossAgencyRev: acc.grossAgencyRev + r.grossAgencyRev,
          hostPayout: acc.hostPayout + r.hostPayout + r.coHostPayout,
          netProfit: acc.netProfit + r.netProfit
        }),
        // Chỉ cộng TIỀN (cộng được qua sàn). Không có tổng GMV: user chốt 07/10 không cộng GMV TikTok với Shopee.
        { grossAgencyRev: 0, hostPayout: 0, netProfit: 0 }
      ),
    [completeRows]
  );
  // Lãi/lỗ THEO KÊNH (Bước 4 đa sàn, 07/10): tiền của agency cộng được qua mọi kênh (user chốt) — một bảng toàn agency, mỗi dòng
  // một kênh brand × sàn. Không có cột GMV: GMV hai sàn không cộng.
  const byChannel = useMemo(() => {
    const m = new Map<string, { brandName: string; platform: SchedulePlatform; n: number; nAll: number; rev: number; pay: number; profit: number }>();
    for (const r of rows) {
      const p = schedulePlatformOf(r.session);
      const k = `${r.session.brandId}|${p}`;
      const e = m.get(k) ?? { brandName: r.session.brandName, platform: p, n: 0, nAll: 0, rev: 0, pay: 0, profit: 0 };
      e.nAll += 1;
      m.set(k, e);
      if (r.missingInputs.length > 0) continue;
      e.n += 1;
      e.rev += r.grossAgencyRev;
      e.pay += r.hostPayout + r.coHostPayout;
      e.profit += r.netProfit;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => SCHEDULE_PLATFORMS.indexOf(a.platform) - SCHEDULE_PLATFORMS.indexOf(b.platform) || a.brandName.localeCompare(b.brandName));
  }, [rows]);

  const totalMargin = totals.grossAgencyRev > 0 ? fmtFixed(((totals.netProfit / totals.grossAgencyRev) * 100), 1) : "0";

  // Đ3: phiên nào đang được tính bằng rate = 0 / % mặc định. Số 0 vì "chưa nhập rate" và số 0 vì
  // "thật sự không tốn tiền" cho ra cùng một Net Profit, nên màn tiền phải tự nói ra — chứ không
  // phải để người đọc tự đoán. Đếm theo từng loại thiếu để câu cảnh báo chỉ đúng chỗ cần sửa.
  const missingSummary = useMemo(() => {
    const byKind = new Map<PnlMissingInput, number>();
    let rowsAffected = 0;
    for (const r of rows) {
      if (r.missingInputs.length === 0) continue;
      rowsAffected += 1;
      for (const m of r.missingInputs) byKind.set(m, (byKind.get(m) ?? 0) + 1);
    }
    return { rowsAffected, byKind: [...byKind.entries()] };
  }, [rows]);

  async function handleFieldChange(
    sessionId: string,
    field: "studioCost",
    value: number
  ) {
    setSavingId(sessionId);
    try {
      await onUpdateFinance(sessionId, { [field]: value });
    } catch (e) {
      showToast(errorMessage(e, "Không lưu được số liệu tài chính."));
    } finally {
      setSavingId(null);
    }
  }

  async function handleApprove(sessionId: string, status: SessionFinance["approvalStatus"]) {
    setSavingId(sessionId);
    try {
      await onSetFinanceApproval(sessionId, status);
    } catch (e) {
      showToast(errorMessage(e, "Không cập nhật được trạng thái duyệt. Có thể bạn không có quyền CEO."));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={DollarSign}
        title="Finance & P&L"
        description={`P&L theo từng ca đã kết thúc trong tháng: ${platformText("GMV", "all")}, hoa hồng agency, chi phí host, studio và ads.`}
        actions={<MonthPicker value={month} onChange={setMonth} size="sm" />}
      />

      {ops.accounts.length > 0 && <OpsProfitPanel data={ops} monthLabel={fmtMonth(month)} hasUpcoming={ops.accounts.some((a) => a.upcoming.sessions > 0)} />}

      {/* Real P&L report per completed session */}
      <div className="bg-[var(--surface)] p-6 rounded-2xl border border-[var(--border)] shadow-sm space-y-4">
        <div className="border-b border-[var(--border)] pb-3 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="font-bold text-[var(--text)] text-base flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[var(--accent-text)]" /> P&amp;L từng ca
            </h3>
            <InfoDot label="Số ở đây lấy từ đâu">
              {platformText("GMV", "all")} lấy từ số của ca; tiền trả host/trợ live theo rate ở Talent Pool; doanh thu agency theo giá của brand trong CRM.
              Chi phí studio nhập ngay màn này, Ads theo ca lấy từ report ca. Chỉ CEO duyệt.
            </InfoDot>
          </div>
          <div className="text-right text-xs bg-[var(--surface-elevated)]/50 border border-[var(--border)] rounded-xl px-4 py-2">
            <div className="text-[var(--text-muted)]">
              Tổng {rows.length} ca{backfillCount > 0 && rows.length > 0 ? ` (không tính ${backfillCount} ca nạp bù)` : ""} · P&amp;L
              {missingSummary.rowsAffected > 0 && (
                <span className="text-amber-300 font-bold"> · {rows.length - missingSummary.rowsAffected}/{rows.length} ca đủ rate</span>
              )}
            </div>
            {completeRows.length > 0 ? (
              <div className={`text-lg font-black ${totals.netProfit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {money(totals.netProfit)} <span className="text-xs font-bold text-[var(--text-muted)]">({totalMargin}% · tính được {completeRows.length}/{rows.length} ca)</span>
              </div>
            ) : (
              <div className="text-lg font-black text-[var(--text-faint)]">Chưa tính được</div>
            )}
          </div>
        </div>

        {/* Đ3 (2026-09-24): trước bản này màn P&L in ra con số chắc nịch dựng trên rate = 0 và %
            commission mặc định trong code, không một chữ cảnh báo — trong khi Report Tháng thì đã
            cảnh báo đúng kiểu này cho tỷ lệ hoàn huỷ. Đây là cùng một câu, đặt đúng chỗ.
            10/10: 3 dải cảnh báo (thiếu rate / ca chưa xác nhận / nguồn {platformText("GMV", "all")}) gộp thành MỘT khối,
            mỗi lý do một dòng có chấm màu — trước đó 3 hộp màu chồng nhau đẩy bảng xuống ~230px. */}
        {(missingSummary.rowsAffected > 0 || unconfirmed.length > 0 || (rows.length > 0 && quality.reconciled < quality.total)) && (
          <div className="text-2xs rounded-xl border border-[var(--border)] bg-[var(--surface-base)] divide-y divide-[var(--border-muted)]">
            <p className="px-3 py-1.5 font-semibold text-[var(--text-muted)]">Số liệu trên trang này chưa chốt vì</p>
            {missingSummary.rowsAffected > 0 && (
              <div className="px-3 py-2 flex gap-2">
                <span className="mt-1 w-2 h-2 rounded-full bg-rose-500 shrink-0" aria-hidden />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-rose-200">
                    <b>{missingSummary.rowsAffected}/{rows.length} ca thiếu rate/giá</b> — không cộng vào tổng
                    <InfoDot label="Số từng ca tính thế nào">Số từng ca bên dưới tính phần chưa nhập là 0 nên chỉ để tham khảo.</InfoDot>
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {missingSummary.byKind.map(([kind, n], i) => (
                      <span key={kind}>
                        {i > 0 && " · "}
                        {PNL_MISSING_LABEL[kind]}: {n} phiên
                      </span>
                    ))}
                    . Nhập rate ở Talent Pool, giá brand ở CRM.
                  </p>
                </div>
              </div>
            )}
            {unconfirmed.length > 0 && (
              <div className="px-3 py-2 flex gap-2">
                <span className="mt-1 w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-amber-200">
                    <b>{unconfirmed.length} ca đã qua giờ nhưng chưa có bằng chứng diễn ra</b> — chưa tính lương và doanh thu
                    <InfoDot label="Ca nào vào nhóm này">Ca không có số, không report, không giờ live. Ca có chạy thì giao ca; ca không diễn ra thì huỷ ca.</InfoDot>
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {unconfirmed.slice(0, 8).map((s) => `${s.brandName} ${s.date.slice(8)}/${s.date.slice(5, 7)} ${s.startTime} (${s.hostName || "chưa gán"})`).join(" · ")}
                    {unconfirmed.length > 8 ? ` · +${unconfirmed.length - 8} ca` : ""}
                  </p>
                </div>
              </div>
            )}
            {rows.length > 0 && quality.reconciled < quality.total && (
              <div className="px-3 py-2 flex gap-2">
                <span className="mt-1 w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden />
                <p className="text-amber-200 min-w-0">
                  Nguồn {platformText("GMV", "all")} của {quality.total} phiên: <b>{quality.reconciled}</b> đã đối soát
                  {quality.snapshot > 0 && <>, <b>{quality.snapshot}</b> số lúc giao ca (sàn còn cập nhật đơn/hoàn/huỷ sau đó)</>}
                  {quality.manual > 0 && <>, <b>{quality.manual}</b> talent tự khai (chưa được xác thực)</>}.
                  <span className="text-[var(--text-muted)]"> Tiền của phiên chưa đối soát là tạm tính.</span>
                </p>
              </div>
            )}
          </div>
        )}

        {byChannel.length > 1 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-2xs font-semibold text-[var(--text-faint)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3">Kênh</th>
                  <th className="py-2 pr-3 text-right">Ca</th>
                  <th className="py-2 pr-3 text-right">Doanh thu agency</th>
                  <th className="py-2 pr-3 text-right">Trả host / trợ live</th>
                  <th className="py-2 pr-3 text-right">P&amp;L</th>
                  <th className="py-2 pr-3 text-right">Biên</th>
                </tr>
              </thead>
              <tbody>
                {byChannel.map((c) => (
                  <tr key={`${c.brandName}|${c.platform}`} className="border-b border-[var(--border-muted)]">
                    <td className="py-2 pr-3 font-bold text-[var(--text)] whitespace-nowrap">{c.brandName} <PlatformChip platform={c.platform} /></td>
                    <td className="py-2 pr-3 text-right font-mono">{c.n < c.nAll ? <span title="ca đủ dữ liệu / tổng ca">{c.n}/{c.nAll}</span> : c.nAll}</td>
                    <td className="py-2 pr-3 text-right font-mono">{c.n > 0 ? money(c.rev) : "—"}</td>
                    <td className="py-2 pr-3 text-right font-mono">{c.n > 0 ? money(c.pay) : "—"}</td>
                    <td className={`py-2 pr-3 text-right font-mono font-bold ${c.profit >= 0 ? "text-emerald-400" : "text-red-400"}`}>{c.n > 0 ? money(c.profit) : "—"}</td>
                    <td className="py-2 pr-3 text-right font-mono">{c.n > 0 && c.rev > 0 ? `${fmtFixed((c.profit / c.rev) * 100, 1)}%` : "—"}</td>
                  </tr>
                ))}
                <tr className="bg-[var(--surface-elevated)]/40 font-bold">
                  <td className="py-2 pr-3 text-[var(--text)]">Toàn agency</td>
                  <td className="py-2 pr-3 text-right font-mono">{completeRows.length < rows.length ? `${completeRows.length}/${rows.length}` : rows.length}</td>
                  <td className="py-2 pr-3 text-right font-mono">{completeRows.length > 0 ? money(totals.grossAgencyRev) : "—"}</td>
                  <td className="py-2 pr-3 text-right font-mono">{completeRows.length > 0 ? money(totals.hostPayout) : "—"}</td>
                  <td className={`py-2 pr-3 text-right font-mono ${totals.netProfit >= 0 ? "text-emerald-400" : "text-red-400"}`}>{completeRows.length > 0 ? money(totals.netProfit) : "—"}</td>
                  <td className="py-2 pr-3 text-right font-mono">{completeRows.length > 0 ? `${totalMargin}%` : "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {rows.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] italic py-6 text-center">
            {backfillCount > 0
              ? `Tháng ${fmtMonth(month)} chỉ có ${backfillCount} ca nạp bù từ file — Finance & P&L không tính ca nạp bù.`
              : `Không có ca nào đã xong trong tháng ${fmtMonth(month)} để tính P&L.`}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <DataSourceLegend className="mb-2" />
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)]">
                  <th className="py-2 pr-3">Ca</th>
                  <th className="py-2 pr-3">{platformText("GMV", "all")}</th>
                  <th className="py-2 pr-3">Doanh thu agency</th>
                  <th className="py-2 pr-3">Chi phí studio</th>
                  <th className="py-2 pr-3">Chi phí ads (report ca)</th>
                  <th className="py-2 pr-3">Trả host / trợ live</th>
                  <th className="py-2 pr-3">P&amp;L</th>
                  <th className="py-2 pr-3">Duyệt</th>
                </tr>
              </thead>
              <tbody>
                {/* Cửa sổ gọn 09/11 (demo user duyệt): bảng ca gập theo kênh (đo 08/11: 11,3 màn, nhãn "Số lúc giao ca" ×95) — dòng tổng
                    từng kênh, bấm mới mở từng ca; nguồn số thành chấm màu, chú giải một lần trên bảng. */}
                {rowGroups.map((g) => {
                  const open = openGroups.has(g.key);
                  return (
                    <React.Fragment key={g.key}>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-elevated)]/40">
                        <td colSpan={8} className="p-0">
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => setOpenGroups((cur) => { const n = new Set(cur); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
                            className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 py-2 px-1 text-left hover:bg-[var(--surface-elevated)]"
                          >
                            <ChevronRight className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
                            <b className="text-[var(--text)]">{g.brandName}</b> <PlatformChip platform={g.platform} />
                            <span className="text-[var(--text-muted)]">{g.rows.length} ca</span>
                            <span className={`font-mono font-bold ${g.complete === 0 ? "text-[var(--text-faint)]" : g.profit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                              P&amp;L {g.complete > 0 ? money(g.profit) : "—"}
                              {g.complete < g.rows.length && <span className="font-normal text-2xs text-[var(--text-faint)]"> ({g.complete}/{g.rows.length} ca đủ dữ liệu)</span>}
                            </span>
                            {g.pending > 0 && <span className="text-2xs text-[var(--text-muted)]">{g.pending} chờ duyệt</span>}
                            <span className="inline-flex gap-0.5">{g.rows.slice(0, 40).map((r) => <DataSourceBadge key={r.session.id} variant="dot" dataSource={r.session.dataSource} platform={r.session.platform} />)}</span>
                          </button>
                        </td>
                      </tr>
                      {open && g.rows.map(({ session: s, finance, talent, isHourly, agencyCommissionRate, grossAgencyRev, hostPayout, netProfit, hostPaidHourly, billableHours, otMinutes, earlyLeaveMinutes, lateMinutes, coHost, coHostPayout, coHostPaidHourly, coHostUsesAssistantRate, missingInputs, excluded, payouts, segmented }) => {
                  return (
                  <tr key={s.id} className="border-b border-[var(--border)]/60 align-middle">
                    <td className="py-2 pr-3">
                      <div className="font-bold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                        {s.title}
                        {excluded && (
                          <span className="text-2xs font-bold bg-[var(--surface-elevated)] text-[var(--text-muted)] border border-[var(--border)] px-1.5 py-0.5 rounded-full" title={s.excludedReason ? `Lý do loại: ${s.excludedReason}` : undefined}>
                            Đã loại khỏi báo cáo — chỉ tính công, không tính {platformText("GMV", "all")}/doanh thu
                          </span>
                        )}
                        {missingInputs.length > 0 && !uniformMissing && (
                          <span className="text-2xs font-semibold text-amber-300" title={missingInputs.map((m) => PNL_MISSING_LABEL[m]).join("\n")}>
                            Thiếu {missingInputs.map((m) => MISSING_SHORT[m]).join(" · ")}
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--text-muted)]">{s.brandName} · {fmtDateVn(s.date, false)} · Host {talent?.name ?? s.hostName}</div>
                    </td>
                    <td className="py-2 pr-3">
                      <div className={`font-bold text-[var(--text-muted)] ${excluded ? "line-through" : ""}`}>{money(s.actualGmv)}</div>
                      <DataSourceBadge variant="dot" dataSource={s.dataSource} platform={s.platform} className="mt-0.5" />
                    </td>
                    <td className="py-2 pr-3">
                      {isHourly ? (
                        <div>
                          <span className="text-2xs font-bold bg-blue-950 text-blue-300 border border-blue-800 px-1.5 py-0.5 rounded-full">
                            Theo giờ live
                          </span>
                          <div className="font-bold text-[var(--text)] mt-0.5">{money(grossAgencyRev)}</div>
                        </div>
                      ) : (
                        // % hoa hồng theo brand × sàn ở CRM (gộp cấu hình 06/10) — không sửa từng ca ở đây.
                        <div>
                          <span className="text-2xs font-bold text-[var(--text-muted)]">{agencyCommissionRate}% NMV</span>
                          <div className="font-bold text-[var(--text)] mt-0.5">{money(grossAgencyRev)}</div>
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        type="number"
                        defaultValue={finance.studioCost}
                        disabled={readOnly || savingId === s.id}
                        onBlur={(e) => handleFieldChange(s.id, "studioCost", Number(e.target.value))}
                        className="w-24 p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] font-bold disabled:opacity-40"
                      />
                    </td>
                    <td className="py-2 pr-3">
                      {/* Một nguồn: số trợ live nhập ở report ca (gộp 06/10 — bỏ ô sửa thứ hai ở đây). */}
                      <div className="font-bold text-[var(--text-muted)]">{money(sessionAdsCost(s))}</div>
                    </td>
                    {/* Giai đoạn 3 — nói rõ con số ra từ đâu: talent ăn theo giờ thì hiện giờ
                        công thực tế + phần OT/kết thúc sớm host đã khai, để ops đối chiếu khi duyệt. */}
                    <td className="py-2 pr-3">
                      <div className="text-amber-400 font-bold">{money(hostPayout)}</div>
                      {/* Đổi người giữa ca (0138): mỗi người một dòng — công theo giờ của chính họ. */}
                      {segmented && (
                        <div className="text-2xs text-[var(--text-muted)] mt-0.5 space-y-0.5">
                          {payouts.map((p) => (
                            <div key={`${p.role}-${p.talentId}`}>
                              {p.role === "host" ? "Host" : "Trợ"} {p.name}: {fmtFixed(p.hours, 2)}h · <b>{p.missingRate ? "chưa có rate" : money(p.payout)}</b>
                            </div>
                          ))}
                        </div>
                      )}
                      {!segmented && hostPaidHourly && (
                        <div className="text-2xs text-[var(--text-muted)] mt-0.5">
                          {fmtFixed(billableHours, 2)}h × rate/giờ
                          {otMinutes > 0 && <span className="text-emerald-400 font-bold"> · OT +{otMinutes}p</span>}
                          {earlyLeaveMinutes > 0 && <span className="text-amber-400 font-bold"> · kết thúc sớm −{earlyLeaveMinutes} phút</span>}
                          {lateMinutes > 0 && <span className="text-amber-400 font-bold"> · trễ −{lateMinutes} phút</span>}
                        </div>
                      )}
                      {/* Trợ live có công (user chốt 2026-09-18) — hiện tách dòng để ops thấy Net
                          Profit trừ những ai. Ca có co_host_id nhưng talent đã bị xoá thì không
                          tính được, phải nói ra chứ không im lặng ra 0. */}
                      {segmented ? null : coHost ? (
                        <div className="text-2xs text-amber-300/80 mt-1">
                          Trợ live {coHost.name}: <b>{money(coHostPayout)}</b>
                          {coHostPaidHourly && <span className="text-[var(--text-muted)]"> ({fmtFixed(billableHours, 2)}h × {coHostUsesAssistantRate ? "rate trợ/giờ" : "rate host/giờ — chưa đặt rate trợ"})</span>}
                        </div>
                      ) : s.coHostId ? (
                        <div className="text-2xs text-red-300 mt-1">Trợ live {s.coHostName || "—"} không còn hồ sơ talent — chưa tính công</div>
                      ) : null}
                    </td>
                    <td className={`py-2 pr-3 font-black ${netProfit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                      {money(netProfit)}
                    </td>
                    <td className="py-2 pr-3">
                      {finance.approvalStatus === "approved" ? (
                        <button
                          onClick={() => handleApprove(s.id, "pending")}
                          disabled={readOnly || savingId === s.id}
                          className="flex items-center gap-1 text-emerald-400 font-bold hover:underline disabled:opacity-40"
                          title={finance.approvedByUserId ? `Duyệt bởi ${userNameById[finance.approvedByUserId] ?? finance.approvedByUserId}` : undefined}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Đã duyệt
                        </button>
                      ) : finance.approvalStatus === "rejected" ? (
                        <button
                          onClick={() => handleApprove(s.id, "pending")}
                          disabled={readOnly || savingId === s.id}
                          className="flex items-center gap-1 text-red-400 font-bold hover:underline disabled:opacity-40"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Từ chối
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleApprove(s.id, "approved")}
                            disabled={readOnly || savingId === s.id}
                            className="text-emerald-400 hover:bg-emerald-950/80 p-1 rounded-lg disabled:opacity-40"
                            title="Duyệt bảng lương"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleApprove(s.id, "rejected")}
                            disabled={readOnly || savingId === s.id}
                            className="text-red-400 hover:bg-red-950/80 p-1 rounded-lg disabled:opacity-40"
                            title="Từ chối"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                          <span className="flex items-center gap-1 text-[var(--text-muted)]"><Clock className="w-3 h-3" /> Chờ duyệt</span>
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
