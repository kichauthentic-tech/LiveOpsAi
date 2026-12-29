import React, { useState } from "react";
import type { LiveSession } from "../../../types";
import type { ChannelCard } from "../../../lib/performance/channelCard";
import type { ResolvedPeriod } from "../../../lib/performance/periodCompare";
import { isCountable, sessionHours } from "../../../lib/performance/hostPerformance";
import { resolveCampBucketType, type CampDayBucket, campNames } from "../../../lib/campaignDays";
import { WAVE_NAME } from "../../../lib/performance/channelHealth";
import { eachDay } from "../../../lib/dateUtils";
import { monthEndOf } from "../../../lib/performance/ceoBrief";
import type { ReportPlatform } from "../../../lib/reportPlatform";
import { platformText } from "../../../lib/metricGlossary";
import { fmtMonth } from "../../../lib/format";
import { Card, ddmm, money, niceMax } from "../shared";
import { BlockHead, Chg, TD, Table, rangeLabel } from "./ui";

// Hai biểu đồ dùng chung của Dashboard: GMV luỹ kế MỘT sàn (trang Tất cả account, trang Account) và So công bằng theo loại ngày
// (trang Account, khung Đợt). Ca truyền vào đã lọc MỘT sàn — không cộng TikTok với Shopee.

// ---------------------------------------------------------------------------
// GMV luỹ kế cả sàn: kỳ này (nét liền) so kỳ so sánh (nét đứt, cùng thứ tự ngày); tháng đang chạy thêm target cộng dồn + dự kiến.
// ---------------------------------------------------------------------------

export const CumChart: React.FC<{ sessions: LiveSession[]; P: ResolvedPeriod; cards: ChannelCard[]; title: string; height?: number }> = ({ sessions, P, cards, title, height = 240 }) => {
  const [mode, setMode] = useState<"cum" | "day">("cum");
  const curDays = eachDay(P.start, P.end);
  const xEnd = P.isCurrentMonth ? monthEndOf(P.start) : P.end;
  const axis = eachDay(P.start, xEnd);
  const prevDays = P.noBase ? [] : P.isCurrentMonth ? eachDay(P.prevStart, monthEndOf(P.prevStart)) : eachDay(P.prevStart, P.prevEnd);
  const byDay = (days: string[]) => {
    const m = new Map<string, number>();
    for (const s of sessions) if (isCountable(s)) m.set(s.date, (m.get(s.date) ?? 0) + (s.actualGmv || 0));
    return days.map((d) => m.get(d) ?? 0);
  };
  const cd = byDay(curDays), pd = byDay(prevDays);
  const cum = (xs: number[]) => xs.reduce<number[]>((acc, v, i) => (acc.push((acc[i - 1] ?? 0) + v), acc), []);
  const ca = mode === "cum" ? cum(cd) : cd, pa = mode === "cum" ? cum(pd) : pd;
  // Target cộng dồn theo ca đã xếp (Σ các thẻ) + dự kiến cuối tháng (Σ dự báo thẻ kênh).
  const tgtDaily = axis.map((d) => cards.reduce((a, c) => a + (c.report?.days.find((x) => x.date === d)?.target ?? 0), 0));
  const tgtCum = cum(tgtDaily);
  const tgtTotal = cards.reduce((a, c) => a + (c.target ?? 0), 0);
  const fcTotal = cards.filter((c) => c.target).reduce((a, c) => a + (c.forecast?.p50 ?? c.pace?.actual ?? c.monthActual), 0);
  const showTgt = mode === "cum" && P.isCurrentMonth && tgtTotal > 0;
  const W = 760, H = height, L = 52, R = showTgt ? 120 : 16, T = 18, B = 24, iw = W - L - R, ih = H - T - B;
  const n = Math.max(axis.length, pa.length, 1);
  const X = (i: number) => L + (iw * (i + 0.5)) / n;
  const top = Math.max(...ca, ...pa, showTgt ? Math.max(tgtTotal, fcTotal, tgtCum[tgtCum.length - 1] ?? 0) : 0, 1);
  const ymax = niceMax(top * 1.04), Y = (v: number) => T + ih - (ih * v) / ymax;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const path = (xs: number[]) => xs.map((v, i) => `${i ? "L" : "M"}${r1(X(i))} ${r1(Y(v))}`).join("");
  const last = ca.length - 1;
  return (
    <Card>
      <BlockHead
        title={title}
        sub={`${rangeLabel(P.start, P.end)} (nét liền) so với ${P.noBase ? "—" : rangeLabel(P.prevStart, P.prevEnd)} (nét đứt)${P.isCurrentMonth ? " · nét đứt chạy hết tháng trước để thấy tháng trước kết thúc ở đâu" : ""}`}
        right={
          <div className="inline-flex p-0.5 rounded-lg border border-[var(--border)]" role="group" aria-label="Kiểu biểu đồ">
            {(["cum", "day"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`px-2.5 py-1 rounded-md text-xs font-bold min-h-[28px] ${mode === m ? "seg-on" : "text-[var(--text-muted)]"}`}>{m === "cum" ? "Luỹ kế" : "Theo ngày"}</button>)}
          </div>
        }
      />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={title}>
        {[0, 1, 2, 3, 4].map((j) => { const v = (ymax * j) / 4; return <g key={j}><line x1={L} x2={L + iw} y1={Y(v)} y2={Y(v)} stroke="var(--border)" strokeDasharray={j ? "2 4" : undefined} /><text x={L - 6} y={Y(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--text-faint)">{money(v)}</text></g>; })}
        {axis.map((d, i) => (i % Math.ceil(n / 7) === 0 ? <text key={d} x={X(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--text-faint)">{ddmm(d)}</text> : null))}
        {mode === "day" ? (
          <>
            {pa.map((v, i) => <rect key={`p${i}`} x={X(i) - iw / n / 2 + 1} y={Y(v)} width={Math.max(1, iw / n / 2 - 1)} height={Y(0) - Y(v)} fill="var(--text-faint)" opacity=".45" />)}
            {ca.map((v, i) => <rect key={`c${i}`} x={X(i)} y={Y(v)} width={Math.max(1, iw / n / 2 - 1)} height={Y(0) - Y(v)} fill="var(--accent)" opacity=".85" />)}
          </>
        ) : (
          <>
            {pa.length > 0 && <path d={path(pa)} fill="none" stroke="var(--text-faint)" strokeWidth="1.5" strokeDasharray="5 4" />}
            {showTgt && <path d={path(tgtCum)} fill="none" stroke="var(--warning)" strokeWidth="1.3" strokeDasharray="5 4" opacity=".7" />}
            {ca.length > 0 && <path d={`${path(ca)}L${X(last)} ${Y(0)}L${X(0)} ${Y(0)}Z`} fill="var(--accent)" opacity=".12" />}
            {ca.length > 0 && <path d={path(ca)} fill="none" stroke="var(--accent)" strokeWidth="2.2" />}
            {ca.length > 0 && <circle cx={X(last)} cy={Y(ca[last])} r="4" fill="var(--accent)" />}
            {ca.length > 0 && <text x={X(last) - 6} y={Y(ca[last]) - 9} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--text)">{money(ca[last])}</text>}
            {showTgt && <path d={`M${X(last)} ${Y(ca[last] ?? 0)}L${X(axis.length - 1)} ${Y(fcTotal)}`} fill="none" stroke="var(--text-muted)" strokeWidth="1.8" strokeDasharray="2 3" />}
            {showTgt && <text x={L + iw + 6} y={Y(tgtTotal) + 3.5} fontSize="10.5" fontWeight="600" fill="var(--warning)">Target {money(tgtTotal)}</text>}
            {showTgt && <text x={L + iw + 6} y={Y(fcTotal) + (Math.abs(Y(fcTotal) - Y(tgtTotal)) < 14 ? 17 : 3.5)} fontSize="10.5" fontWeight="600" fill="var(--text-muted)">~{money(fcTotal)} dự báo</text>}
          </>
        )}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-2xs text-[var(--text-faint)]">
        <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-[var(--accent)]" />{rangeLabel(P.start, P.end)}</span>
        {!P.noBase && <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-[var(--text-faint)]" />{P.isCurrentMonth ? fmtMonth(P.prevStart.slice(0, 7)) : rangeLabel(P.prevStart, P.prevEnd)}</span>}
        {showTgt && <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-[var(--warning)]" />Target luỹ kế</span>}
        {showTgt && <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dotted border-[var(--text-muted)]" />Tới dự báo cuối tháng (thẻ kênh)</span>}
      </div>
    </Card>
  );
};

// ---------------------------------------------------------------------------
// So công bằng theo loại ngày: ngày sale chỉ so với ngày sale cùng loại.
// ---------------------------------------------------------------------------

const BUCKETS: CampDayBucket[] = ["dday", "midmonth", "payday", "daily"];
export const CampTable: React.FC<{ platform: ReportPlatform; sessions: LiveSession[]; P: ResolvedPeriod }> = ({ platform, sessions, P }) => {
  const group = (a: string, b: string) => {
    const m = new Map<CampDayBucket, { days: Set<string>; gmv: number; hours: number }>();
    for (const s of sessions) {
      if (s.date < a || s.date > b || !isCountable(s)) continue;
      const k = resolveCampBucketType(s.date, platform);
      const o = m.get(k) ?? { days: new Set<string>(), gmv: 0, hours: 0 };
      o.days.add(s.date); o.gmv += s.actualGmv || 0; o.hours += sessionHours(s);
      m.set(k, o);
    }
    return m;
  };
  const cm = group(P.start, P.end), pm = P.noBase ? new Map() : group(P.prevStart, P.prevEnd);
  const dayList = (s: Set<string>, k: CampDayBucket) => (k === "daily" ? `${s.size} ngày` : [...s].sort().map(ddmm).join(", "));
  const rows = BUCKETS.filter((k) => cm.has(k) || pm.has(k));
  return (
    <Card>
      <BlockHead title="So công bằng theo loại ngày" sub={`${rangeLabel(P.start, P.end)} so với ${P.noBase ? "—" : rangeLabel(P.prevStart, P.prevEnd)} · ${platformText("GMV", platform)} trung bình mỗi ngày có ca, theo từng loại ngày`} />
      <Table head={["Loại ngày", "Kỳ này", "Kỳ so sánh", `${platformText("GMV", platform)}/ngày`, "so kỳ trước", `${platformText("GMV/giờ", platform)}`, "so kỳ trước"]} empty={rows.length ? undefined : "Kỳ này chưa có ca có số liệu."}>
        {rows.map((k) => {
          const x = cm.get(k), y = pm.get(k);
          const gd = x ? x.gmv / x.days.size : null, gdB = y ? y.gmv / y.days.size : null;
          const gh = x && x.hours ? x.gmv / x.hours : null, ghB = y && y.hours ? y.gmv / y.hours : null;
          return (
            <tr key={k}>
              <td className={`${TD} font-semibold text-[var(--text)]`}>{k === "daily" ? "Daily" : campNames(WAVE_NAME, P.start.slice(0, 7), platform)[k]}</td>
              <td className={`${TD} text-[var(--text-muted)]`}>{x ? dayList(x.days, k) : "—"}</td>
              <td className={`${TD} text-[var(--text-faint)]`}>{y ? dayList(y.days, k) : "—"}</td>
              <td className={TD}>{money(gd)}</td>
              <td className={TD}><Chg cur={gd} prev={gdB} />{gdB != null && <span className="text-[var(--text-faint)]"> so với {money(gdB)}</span>}</td>
              <td className={TD}>{money(gh)}</td>
              <td className={TD}><Chg cur={gh} prev={ghB} /></td>
            </tr>
          );
        })}
      </Table>
    </Card>
  );
};
