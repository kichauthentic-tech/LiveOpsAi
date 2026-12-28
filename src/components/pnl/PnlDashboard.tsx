import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LineChart } from "lucide-react";
import type { Brand, BrandMonthPlan, BrandPlatformRate, BrandPlatformRateHistoryEntry, LiveSession, SessionFinance, Talent, TalentRateHistoryEntry } from "../../types";
import type { TermsPeriod } from "../../lib/commercial/terms";
import { PNL_MISSING_LABEL, computeSessionPnl } from "../../lib/pnl";
import { buildPnlData, filterRows, marginOf, perHourOf, pnlGapsOf, pnlKpis, pnlMonths, prevMonthOf, type CampFilter, type PnlFilter } from "../../lib/pnlDashboard";
import { CAMP_DAY_BUCKET_ORDER } from "../../lib/campaignDays";
import { planStatusesRead } from "../../lib/db/monthPlans";
import { todayVn } from "../../lib/performance/brandCommitment";
import { PageHeader } from "../common/PageHeader";
import { MonthPicker } from "../common/MonthPicker";
import { StatTile } from "../common/StatTile";
import { money } from "../dashboard/shared";
import { Delta, Dot, Seg, accColor, accFull, pctText, seg, tone } from "./ui";
import { FORECAST_ERR, PnlOverview } from "./PnlOverview";
import { PnlCastRatio } from "./PnlCastRatio";
import { PnlCalendar } from "./PnlCalendar";
import { PnlSessions } from "./PnlSessions";
import { PnlSlots } from "./PnlSlots";
import { PnlAnalysis } from "./PnlAnalysis";
import { fmtNum } from "../../lib/format";
import { estimateOf, monthOverheads, overheadOn, type CostEstimate } from "../../lib/pnlOverhead";
import { fetchCostEstimates } from "../../lib/db/companyCosts";
import { PnlCostPanel } from "./PnlCostPanel";
import { FeatureOffNote } from "../common/FeatureOffNote";

// MENU P&L (06/12, CEO + admin): một chỗ theo dõi LÃI GỘP (doanh thu agency − công host + trợ). Thay khối "Lãi ca live" ở
// Finance và tab P&L ở Kế Toán; 07/12 gỡ hẳn menu Finance (bảng theo kênh/từng ca trùng P&L, nút Duyệt 0/458 ca T11–T12,
// chi phí studio chưa ai nhập) — hai cảnh báo của Finance (thiếu rate theo loại, ca chưa có bằng chứng) nằm ở dòng "ca vào tiền". Tổng quan + 5 tab đào sâu dùng chung bộ lọc tháng · account · campaign.

type Tab = "ov" | "cast" | "cal" | "ca" | "slot" | "an";
const TABS: [Tab, string][] = [["ov", "Tổng quan"], ["cast", "Công / doanh thu"], ["cal", "Lịch"], ["ca", "Từng ca"], ["slot", "Khung giờ & campaign"], ["an", "Phân tích"]];
const CAMP_SHORT: Record<CampFilter, string> = { all: "Mọi ngày", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day", daily: "Daily" };

interface PnlDashboardProps {
  sessions: LiveSession[];
  talents: Talent[];
  financeRecords: SessionFinance[];
  brands: Brand[];
  brandPlatformRates: BrandPlatformRate[];
  talentRateHistory: TalentRateHistoryEntry[];
  brandPlatformRateHistory: BrandPlatformRateHistoryEntry[];
  termPeriods?: TermsPeriod[];
}

export const PnlDashboard: React.FC<PnlDashboardProps> = ({ sessions, talents, financeRecords, brands, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods }) => {
  const today = todayVn();
  const months = useMemo(() => pnlMonths(sessions, today), [sessions, today]);
  const [plans, setPlans] = useState<Map<string, Map<string, BrandMonthPlan>>>();
  useEffect(() => {
    let off = false;
    // Kế Hoạch Tháng: target GMV (kế hoạch so với thực tế) + khung camp. Đọc lỗi thì màn vẫn chạy, chỉ thiếu phần kế hoạch.
    Promise.all(months.map((m) => planStatusesRead.take(m).then((p) => [m, p] as const)))
      .then((all) => !off && setPlans(new Map(all)))
      .catch(() => undefined);
    return () => { off = true; };
  }, [months]);

  // Phí quản lý account (bảng 0250, lib/pnlOverhead). undefined = đang đọc, null = DB chưa chạy 0250 hoặc đọc lỗi.
  const [costs, setCosts] = useState<CostEstimate[] | null>();
  const [costsOpen, setCostsOpen] = useState(false);
  const loadCosts = useCallback(() => fetchCostEstimates().then(setCosts).catch(() => setCosts(null)), []);
  useEffect(() => { void loadCosts(); }, [loadCosts]);

  const base = useMemo(() => {
    const fin: Record<string, SessionFinance> = {};
    for (const f of financeRecords) fin[f.sessionId] = f;
    const tb: Record<string, Talent> = Object.fromEntries(talents.map((t) => [t.id, t]));
    const bb: Record<string, Brand> = Object.fromEntries(brands.map((b) => [b.id, b]));
    return buildPnlData({
      months,
      today,
      sessions,
      calc: (s) => computeSessionPnl(s, fin, tb, bb, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods ?? []),
      termPeriods: termPeriods ?? [],
      returnRateOf: (brandId, platform) => brandPlatformRates.find((r) => r.brandId === brandId && r.platform === platform)?.returnRate ?? 0,
      plans
    });
  }, [months, today, sessions, financeRecords, talents, brands, brandPlatformRates, talentRateHistory, brandPlatformRateHistory, termPeriods, plans]);
  const data = useMemo(() => (costs?.length ? { ...base, overheads: monthOverheads(sessions, costs, base.months) } : base), [base, costs, sessions]);

  const [monthPick, setMonth] = useState(data.liveMonth);
  const month = months.includes(monthPick) ? monthPick : data.liveMonth;
  const [key, setKey] = useState<string | null>(null);
  const [camp, setCamp] = useState<CampFilter>("all");
  const [tab, setTab] = useState<Tab>("ov");
  const [day, setDay] = useState(Math.max(1, data.cutDay || 1));
  const [selected, setSelected] = useState<string | null>(null);
  const [gapsOpen, setGapsOpen] = useState(false);
  const f: PnlFilter = useMemo(() => ({ month, key, camp }), [month, key, camp]);

  const monthKeys = useMemo(() => {
    const ks = [...new Set(filterRows(data.rows, { month, key: null, camp: "all" }).map((r) => r.key))];
    return ks.sort((a, b) => (data.accounts.get(a)?.brandName ?? "").localeCompare(data.accounts.get(b)?.brandName ?? "") || a.localeCompare(b));
  }, [data, month]);
  const pickMonth = (m: string) => {
    setMonth(m);
    setSelected(null);
    setDay(m === data.liveMonth ? Math.max(1, data.cutDay) : 1);
    if (key && !data.rows.some((r) => r.key === key && r.date.startsWith(m))) setKey(null);
  };
  const pickKey = (k: string | null) => {
    setKey(k);
    setSelected(null);
  };

  const k = useMemo(() => pnlKpis(data, f), [data, f]);
  const live = k.live;
  const pm = prevMonthOf(month);
  const note = k.prev ? (live ? `so T${+pm.slice(5)} cùng ${data.cutDay} ngày` : `so T${+pm.slice(5)}`) : "";
  const ops = data.byMonth.get(month)?.ops;
  const gaps = pnlGapsOf(data.byMonth.get(month), key);
  const miss = gaps.missingSessions;
  const hasGaps = miss > 0 || gaps.unconfirmed.length > 0;
  const counted = (ops?.accounts ?? []).filter((a) => key == null || a.key === key).reduce((t, a) => t + a.sessions, 0);
  const mg = marginOf(k.cur);
  const mg0 = k.prev ? marginOf(k.prev) : null;
  const overhead = data.overheads?.get(month);
  const mine = overhead ? filterRows(data.rows, f) : [];
  const net = k.cur.profit - overheadOn(mine.filter((r) => r.state === "done"), data.overheads);
  const netForecast = k.forecast != null ? k.forecast - overheadOn(mine, data.overheads) : null;
  // Account trong ô nhập phí: có ca trong tháng (P&L) hoặc đang gánh phí (lịch tháng), mỗi account một dòng.
  const feeAccounts = [...new Set([...monthKeys, ...(overhead?.accounts.keys() ?? [])])]
    .map((k) => ({ key: k, name: data.accounts.get(k) ? accFull(data.accounts.get(k)) : k }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const hint = (d: React.ReactNode) => (d ? <>{d} {note && <span className="text-[var(--text-faint)]">{note}</span>}</> : "—");

  if (!months.length || !ops) {
    return (
      <div className="space-y-4">
        <PageHeader icon={LineChart} title="P&L" />
        <p className="text-sm text-[var(--text-faint)]">Chưa có ca đã live tính được tiền.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={LineChart}
        title="P&L"
        description={
          <>
            Lãi gộp = doanh thu agency − công host + trợ, tính theo từng ca (giá CRM, rate người làm). "Sau phí quản lý" trừ thêm phí quản lý account
            (mỗi account một khoản cố định mỗi tháng, đã gồm chi phí công ty), chia theo giờ lịch của account. Ca chưa live trong lịch là dự báo; ca huỷ là lãi mất ước tính. Ca thiếu rate chưa được tính.
          </>
        }
        tabs={
          <div className="flex gap-1 rounded-xl border border-[var(--border)] p-1 overflow-x-auto max-w-full" role="tablist" aria-label="Phần của P&L">
            {TABS.map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={seg(tab === v)}>
                {l}
              </button>
            ))}
          </div>
        }
        actions={<MonthPicker value={month} onChange={pickMonth} min={months[0]} max={months[months.length - 1]} ariaLabel="Tháng P&L" />}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Seg
          label="Account"
          value={key ?? "all"}
          onChange={(v) => pickKey(v === "all" ? null : v)}
          options={[
            ["all", "Mọi account"],
            ...monthKeys.map((x) => {
              const a = data.accounts.get(x);
              return [x, <span key={x} className="inline-flex items-center gap-1.5"><Dot color={accColor(a)} />{a?.brandName} {a?.platform}</span>] as const;
            })
          ]}
        />
        <Seg label="Campaign" value={camp} onChange={setCamp} options={(["all", ...CAMP_DAY_BUCKET_ORDER] as CampFilter[]).map((c) => [c, CAMP_SHORT[c]] as const)} />
        {(() => {
          const cls = `text-2xs font-bold px-2 py-0.5 rounded-full border ${hasGaps ? "border-[var(--danger)] text-[var(--danger)]" : "border-[var(--border)] text-[var(--text-muted)]"}`;
          const text = (
            <>
              {live ? `đến ${String(data.cutDay).padStart(2, "0")}/${month.slice(5)} · ` : ""}
              {counted}/{counted + miss} ca đã tính tiền{miss ? ` · ${miss} thiếu rate` : ""}
              {gaps.unconfirmed.length ? ` · ${gaps.unconfirmed.length} ca chưa xác nhận đã live` : ""}
            </>
          );
          return hasGaps ? (
            <button type="button" className={`${cls} hover:bg-[var(--surface-elevated)]`} aria-expanded={gapsOpen} onClick={() => setGapsOpen((o) => !o)}>
              {text} {gapsOpen ? "▴" : "▾"}
            </button>
          ) : (
            <span className={cls}>{text}</span>
          );
        })()}
      </div>

      {costs !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          {costs === null ? (
            <FeatureOffNote what="nhập phí quản lý account" />
          ) : (
            <button type="button" aria-expanded={costsOpen} onClick={() => setCostsOpen((o) => !o)} className="text-2xs font-bold px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]">
              {overhead ? `Phí quản lý account: mặc định ${money(overhead.defaultFee)} · ${overhead.accounts.size} account ${money(overhead.total)}/tháng` : "Nhập phí quản lý account"} {costsOpen ? "▴" : "▾"}
            </button>
          )}
        </div>
      )}
      {costs && costsOpen && <PnlCostPanel key={month} month={month} current={estimateOf(costs, month)} overhead={overhead} accounts={feeAccounts} onSaved={() => { setCostsOpen(false); void loadCosts(); }} />}

      {hasGaps && gapsOpen && (
        <div className="text-xs rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border-muted)]" data-testid="pnl-gaps">
          {miss > 0 && (
            <p className="px-3 py-2">
              <b className="text-[var(--danger)]">{miss} ca thiếu rate/giá — chưa được tính.</b>{" "}
              <span className="text-[var(--text-muted)]">
                {gaps.byKind.map(([kind, n]) => `${PNL_MISSING_LABEL[kind]}: ${n} ca`).join(" · ")}. Nhập rate ở Talent Pool, giá brand ở CRM.
              </span>
            </p>
          )}
          {gaps.unconfirmed.length > 0 && (
            <p className="px-3 py-2">
              <b className="text-[var(--warning)]">{gaps.unconfirmed.length} ca đã qua giờ nhưng chưa có dữ liệu xác nhận đã live — chưa tính công và doanh thu.</b>{" "}
              <span className="text-[var(--text-muted)]">
                {gaps.unconfirmed.slice(0, 8).map((u) => `${u.brandName} ${u.date.slice(8)}/${u.date.slice(5, 7)} ${u.start} (${u.hostName || "chưa gán"})`).join(" · ")}
                {gaps.unconfirmed.length > 8 ? ` · +${gaps.unconfirmed.length - 8} ca` : ""}. Ca có chạy thì giao ca; ca không diễn ra thì huỷ ca.
              </span>
            </p>
          )}
        </div>
      )}

      <div className={`grid gap-2 grid-cols-2 md:grid-cols-3 ${overhead ? "md:grid-cols-4 xl:grid-cols-7" : "xl:grid-cols-6"}`}>
        <StatTile frame="card" label="Doanh thu agency" value={money(k.cur.revenue)} hint={hint(k.prev && <Delta cur={k.cur.revenue} prev={k.prev.revenue} />)} />
        <StatTile frame="card" label="Công host + trợ" value={money(k.cur.cost)} hint={hint(k.prev && <Delta cur={k.cur.cost} prev={k.prev.cost} goodUp={false} />)} />
        <StatTile frame="card" label="Lãi gộp" value={money(k.cur.profit)} tone={tone(k.cur.profit)} hint={hint(k.prev && <Delta cur={k.cur.profit} prev={k.prev.profit} />)} />
        {overhead && (
          <StatTile
            frame="card"
            label="Sau phí quản lý"
            value={money(net)}
            tone={tone(net)}
            hint={netForecast != null ? <>cả tháng ~<b className={tone(netForecast)}>{money(netForecast)}</b></> : "ước tính"}
          />
        )}
        <StatTile
          frame="card"
          label="Biên lãi"
          value={pctText(mg, 1)}
          hint={hint(mg != null && mg0 != null && <span className={`font-bold ${mg >= mg0 ? "text-[var(--success)]" : "text-[var(--danger)]"}`}>{mg >= mg0 ? "▲" : "▼"} {fmtNum(Math.abs(mg - mg0) * 100, 1)} điểm</span>)}
        />
        <StatTile frame="card" label="Lãi mỗi giờ" value={money(perHourOf(k.cur))} hint={hint(k.prev && <Delta cur={perHourOf(k.cur)} prev={perHourOf(k.prev)} />)} />
        {live && k.forecast != null ? (
          <StatTile
            frame="card"
            label="Dự báo cả tháng"
            value={money(k.forecast)}
            tone="text-[var(--success)]"
            hint={<>{money(k.forecast * (1 - FORECAST_ERR))}–{money(k.forecast * (1 + FORECAST_ERR))} {k.prevFullProfit != null && <Delta cur={k.forecast} prev={k.prevFullProfit} />}</>}
          />
        ) : (
          <StatTile frame="card" label="Ca huỷ" value={k.cancelled.sessions} hint={k.cancelled.sessions ? `lãi mất ~${money(k.cancelled.profit)}` : "—"} />
        )}
      </div>

      {tab === "ov" && <PnlOverview data={data} f={f} onPick={pickKey} />}
      {tab === "cast" && <PnlCastRatio data={data} f={f} />}
      {tab === "cal" && <PnlCalendar data={data} f={f} day={day} onDay={setDay} selected={selected} onSelect={setSelected} />}
      {tab === "ca" && <PnlSessions data={data} f={f} selected={selected} onSelect={setSelected} />}
      {tab === "slot" && <PnlSlots data={data} f={f} />}
      {tab === "an" && <PnlAnalysis data={data} f={f} />}
    </div>
  );
};

export default PnlDashboard;
