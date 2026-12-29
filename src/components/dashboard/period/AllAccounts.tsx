import React, { useMemo, useState } from "react";
import { ArrowUpRight, CheckCircle2, AlertTriangle, TrendingUp } from "lucide-react";
import type { Brand, LiveSession } from "../../../types";
import type { ChannelCard } from "../../../lib/performance/channelCard";
import { platformPace } from "../../../lib/performance/accountOverview";
import { lastDayOf, targetBridge, type LastDay, type TargetBridge } from "../../../lib/performance/targetBridge";
import { monthEndOf } from "../../../lib/performance/ceoBrief";
import type { ResolvedPeriod } from "../../../lib/performance/periodCompare";
import { platformOf, type ReportPlatform } from "../../../lib/reportPlatform";
import { platformText } from "../../../lib/metricGlossary";
import { BrandLogo } from "../../ui/BrandLogo";
import { PlatformChip } from "../../common/PlatformChip";
import { TONE_VAR, toneOfPct } from "../../runrate/parts";
import { chartColor, ddmm, money, pct } from "../shared";
import { BRIDGE_OWNER, bridgeItems, difficultyOf } from "./bridgeParts";
import { CumChart } from "./periodCharts";
import { InsightNote } from "../DashboardNotes";

// Trang "Tất cả account" — thiết kế Executive Bento Grid:
//   1. Thẻ tổng quan từng sàn (TikTok / Shopee riêng biệt, không cộng chéo) với số KPI lớn, thanh tiến độ rõ, không cắt chữ.
//   2. Thanh lọc nhanh (Tất cả / Cần chú ý < 85% / theo sàn) + Lưới thẻ Account 2 cột trực quan (Run-rate nổi bật, thanh tiến độ,
//      3 chỉ số cốt lõi, nguyên nhân thiếu dạng pill và sparkline 5 tháng hiện ngay trên laptop).
//   3. Biểu đồ luỹ kế từng sàn phía dưới.

interface Row {
  card: ChannelCard;
  bridge: TargetBridge | null;
  last: LastDay | null;
  rank: number;
}

const DOT_COLOR: Record<string, string> = {
  hours: "#38bdf8",
  target: "#f59e0b",
  exec: "#a78bfa",
  combined: "#f59e0b",
  waiting: "var(--text-faint)"
};

export const AllAccounts: React.FC<{
  cards: ChannelCard[];
  platforms: ReportPlatform[];
  brands: Brand[];
  sessions: LiveSession[];
  loading: boolean;
  month: string;
  today: string;
  periodOf: (p: ReportPlatform) => ResolvedPeriod;
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}> = ({ cards, platforms, brands, sessions, loading, month, today, periodOf, onOpen }) => {
  const closed = today > monthEndOf(`${month}-01`);
  const [filter, setFilter] = useState<"all" | "warn" | ReportPlatform>("all");

  const rows: Row[] = useMemo(
    () =>
      cards
        .map((card): Row => {
          const ch = sessions.filter((s) => s.brandId === card.brandId && platformOf(s) === card.platform);
          const ok = card.rr && card.report && card.report.asOf;
          const rr = card.pace?.runRate ?? null;
          return {
            card,
            bridge: ok ? targetBridge(card.rr!, card.report!, ch) : null,
            last: card.report ? lastDayOf(card.report, ch) : null,
            rank: card.state === "off" ? 9 : rr == null ? 5 : rr
          };
        })
        .sort((a, b) => a.rank - b.rank),
    [cards, sessions]
  );

  const warnCount = useMemo(
    () => rows.filter((r) => r.card.state !== "off" && r.card.pace?.runRate != null && r.card.pace.runRate < 0.85).length,
    [rows]
  );

  const shownRows = useMemo(() => {
    if (filter === "all") return rows;
    if (filter === "warn") return rows.filter((r) => r.card.state !== "off" && r.card.pace?.runRate != null && r.card.pace.runRate < 0.85);
    return rows.filter((r) => r.card.platform === filter);
  }, [rows, filter]);

  const brandOf = new Map(brands.map((b) => [b.id, b]));
  const chip = (on: boolean) =>
    `px-3.5 py-1.5 rounded-full text-xs font-bold border min-h-[32px] transition-all ${
      on
        ? "seg-on border-transparent shadow-sm"
        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]"
    }`;

  return (
    <div className="space-y-6">
      {/* 1. Executive Platform Bento Cards */}
      <div className={`grid gap-4 ${platforms.length > 1 ? "lg:grid-cols-2" : ""} items-stretch`}>
        {platforms.map((p) => (
          <PlatformBento key={p} platform={p} cards={cards.filter((c) => c.platform === p)} closed={closed} />
        ))}
      </div>

      {/* 2. Account Bento Grid */}
      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-52 rounded-3xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-3.5">
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc danh sách account">
                <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")} className={chip(filter === "all")}>
                  Tất cả · {rows.length}
                </button>
                <button type="button" aria-pressed={filter === "warn"} onClick={() => setFilter("warn")} className={chip(filter === "warn")}>
                  Cần chú ý (&lt; 85%) · {warnCount}
                </button>
                {platforms.length > 1 &&
                  platforms.map((p) => (
                    <button key={p} type="button" aria-pressed={filter === p} onClick={() => setFilter(p)} className={chip(filter === p)}>
                      {p} · {rows.filter((r) => r.card.platform === p).length}
                    </button>
                  ))}
              </div>
              <span className="text-2xs text-[var(--text-faint)]">Ưu tiên từ thấp nhất lên cao · bấm thẻ để xem chi tiết</span>
            </div>
          )}

          {shownRows.length > 0 ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {shownRows.map((r) => (
                <AccountBentoCard key={r.card.key} r={r} brand={brandOf.get(r.card.brandId)} closed={closed} onOpen={onOpen} />
              ))}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-[var(--border)] p-10 text-center text-sm text-[var(--text-muted)]">
              {rows.length === 0 ? "Chưa có kênh nào. Thêm kênh cho brand ở CRM." : "Không có account nào khớp bộ lọc đang chọn."}
            </div>
          )}

          <InsightNote noteKey="all:table" label="các account" />
        </div>
      )}

      {/* 3. Cumulative Charts */}
      {!loading &&
        platforms.map((p) => {
          const cs = cards.filter((c) => c.platform === p && c.state !== "off");
          const ids = new Set(cs.map((c) => c.brandId));
          const xs = sessions.filter((s) => platformOf(s) === p && ids.has(s.brandId));
          return cs.length ? (
            <div key={p} className="space-y-2">
              <CumChart sessions={xs} P={periodOf(p)} cards={cs} title={`${platformText("GMV", p)} luỹ kế · các brand ${p}`} />
              <InsightNote noteKey={`all:cum:${p}`} label={`luỹ kế ${p}`} />
            </div>
          ) : null;
        })}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Platform Bento Hero Card (zero truncation, strong visual hierarchy)
// ---------------------------------------------------------------------------

const PLAT_ACCENT: Record<ReportPlatform, string> = { TikTok: "#06b6d4", Shopee: "#f97316" };

const PlatformBento: React.FC<{ platform: ReportPlatform; cards: ChannelCard[]; closed: boolean }> = ({ platform, cards, closed }) => {
  const sp = platformPace(cards);
  const withRr = cards.filter((c) => c.state !== "off" && c.pace?.runRate != null);
  const below = withRr.filter((c) => (c.pace!.runRate ?? 0) < 0.85).length;
  const rr = sp.targetToDate > 0 ? sp.actual / sp.targetToDate : null;
  const rrColor = TONE_VAR[toneOfPct(rr)];
  const pTarget = sp.target > 0 ? sp.actual / sp.target : null;
  const gap = sp.targetToDate > 0 ? sp.actual - sp.targetToDate : null;
  const platAccent = PLAT_ACCENT[platform];

  return (
    <div className="relative rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm overflow-hidden flex flex-col justify-between gap-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-28 opacity-[0.09]"
        style={{ background: `radial-gradient(500px 140px at 0% 0%, ${platAccent}, transparent 75%)` }}
      />

      {/* Top header */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <PlatformChip platform={platform} />
          <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">{withRr.length} kênh đang chạy</span>
        </div>
        {withRr.length > 0 && (
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums"
            style={{
              color: below > 0 ? "var(--danger)" : "var(--success)",
              background: `color-mix(in srgb, ${below > 0 ? "var(--danger)" : "var(--success)"} 12%, transparent)`
            }}
          >
            {below > 0 ? <AlertTriangle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            {below > 0 ? `${below}/${withRr.length} dưới 85%` : `Cả ${withRr.length} kênh ổn`}
          </span>
        )}
      </div>

      {/* Main KPI Hero row */}
      <div className="relative grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4 items-end">
        <div className="space-y-2 min-w-0">
          <p className="text-xs font-semibold text-[var(--text-muted)]">Đã đạt / Target tháng</p>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <b className="text-3xl font-black tracking-tight text-[var(--text)] leading-none">{money(sp.actual)}</b>
            {sp.target > 0 && <span className="text-sm font-semibold text-[var(--text-faint)]">/ {money(sp.target)}</span>}
          </div>
          {pTarget != null && (
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-2 rounded-full bg-[var(--surface-base)] overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, pTarget * 100)}%`, background: platAccent }} />
              </div>
              <span className="text-xs font-extrabold tabular-nums text-[var(--text-muted)]">{pct(pTarget)}</span>
            </div>
          )}
        </div>

        <div
          className="rounded-2xl border px-4 py-3 text-left sm:text-right space-y-0.5"
          style={{
            borderColor: `color-mix(in srgb, ${rrColor} 30%, var(--border))`,
            background: `color-mix(in srgb, ${rrColor} 7%, var(--surface-base))`
          }}
        >
          <p className="text-2xs font-bold text-[var(--text-muted)]">Run-rate tới nay</p>
          <b className="block text-3xl font-black tracking-tight tabular-nums leading-none" style={{ color: rrColor }}>
            {pct(rr)}
          </b>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {sp.targetToDate > 0 ? `cần ${money(sp.targetToDate)}` : "chưa có kế hoạch chốt"}
          </p>
        </div>
      </div>

      {/* Bottom 2-column summary strip (spacious, never truncates) */}
      <div className="relative grid grid-cols-2 gap-3 pt-3 border-t border-[var(--border-muted)]">
        <div className="min-w-0">
          <p className="text-2xs font-semibold text-[var(--text-faint)]">{closed ? "Kết quả cả tháng" : "Dự báo cuối tháng"}</p>
          <div className="flex flex-wrap items-baseline gap-x-2 mt-0.5 tabular-nums">
            <b className="text-base font-black text-[var(--text)]">
              {!sp.target ? "—" : closed ? pct(sp.actual / sp.target) : `~${money(sp.forecast)}`}
            </b>
            {sp.target > 0 && !closed && (
              <span className="text-xs font-bold text-[var(--text-muted)]">{pct(sp.forecast / sp.target)} target</span>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-2xs font-semibold text-[var(--text-faint)]">Chênh so tiến độ tới nay</p>
          <div className="flex flex-wrap items-baseline gap-x-2 mt-0.5 tabular-nums">
            <b
              className="text-base font-black"
              style={{ color: gap == null ? "var(--text-faint)" : gap >= 0 ? "var(--success)" : "var(--danger)" }}
            >
              {gap == null ? "—" : `${gap >= 0 ? "+" : "−"}${money(Math.abs(gap))}`}
            </b>
          </div>
        </div>
      </div>

      <InsightNote noteKey={`all:strip:${platform}`} label={`tổng ${platform}`} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Account Executive Bento Card (2-column grid, scannable in 1 second)
// ---------------------------------------------------------------------------

const AccountBentoCard: React.FC<{
  r: Row;
  brand: Brand | undefined;
  closed: boolean;
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}> = ({ r, brand, closed, onOpen }) => {
  const c = r.card;
  const rr = c.pace?.runRate ?? null;
  const tone = c.state === "off" ? "none" : toneOfPct(rr);
  const color = TONE_VAR[tone];
  const off = c.state === "off";
  const noPlan = !off && !c.pace;
  const fc = c.forecast?.p50 ?? null;
  const h = c.commitment;
  const diff = difficultyOf(r.bridge);
  const items = r.bridge && r.bridge.gap > 0 ? bridgeItems(r.bridge).slice(0, 3) : [];

  return (
    <button
      type="button"
      onClick={() => onOpen(c.brandId, c.platform)}
      className={`group relative w-full text-left rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm hover:shadow-md hover:border-[var(--accent)]/60 hover:-translate-y-0.5 transition-all flex flex-col gap-4 ${off ? "opacity-60" : ""}`}
    >
      {/* Top status bar */}
      <span
        aria-hidden="true"
        className="absolute inset-x-6 top-0 h-[3px] rounded-b-full"
        style={{ background: color }}
      />

      {/* Row 1: Brand identity + Big Run-rate pill */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {brand ? <BrandLogo brand={brand} size="md" /> : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <b className="text-base font-black text-[var(--text)] truncate group-hover:text-[var(--accent-text)] transition-colors">
                {c.brandName}
              </b>
              <PlatformChip platform={c.platform} />
            </div>
            <p className="text-2xs text-[var(--text-faint)] mt-0.5 tabular-nums">
              {r.last ? `Mới nhất ${ddmm(r.last.date)}: ${money(r.last.gmv)} (${r.last.shifts} ca)` : "Chưa có ca có số liệu"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {off ? (
            <span className="px-2.5 py-1 rounded-xl text-xs font-semibold bg-[var(--surface-base)] text-[var(--text-faint)]">Tạm dừng</span>
          ) : noPlan ? (
            <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-500/15 text-amber-400">
              {c.planStatus === "draft" ? "Chưa chốt KH" : "Chưa lập KH"}
            </span>
          ) : (
            <div
              className="px-3 py-1.5 rounded-2xl text-right tabular-nums"
              style={{
                background: `color-mix(in srgb, ${color} 13%, transparent)`,
                color
              }}
            >
              <b className="block text-2xl font-black leading-none">{pct(rr)}</b>
              <span className="block text-2xs font-bold opacity-85 mt-0.5">run-rate</span>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Progress bar (Actual vs Target to date) */}
      {!off && !noPlan && c.pace && (
        <div className="space-y-1.5">
          <div className="relative h-2 rounded-full bg-[var(--surface-base)] overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-all"
              style={{ width: `${rr == null ? 0 : Math.min(100, (rr / 1.2) * 100)}%`, background: color }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-y-0 w-0.5 bg-[var(--text-muted)] opacity-60"
              style={{ left: `${100 / 1.2}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-2xs text-[var(--text-muted)] tabular-nums">
            <span>
              Đã đạt <b className="text-[var(--text)]">{money(c.pace.actual)}</b>
            </span>
            <span>
              Target tới nay <b className="text-[var(--text)]">{money(c.pace.targetToDate)}</b>
            </span>
          </div>
        </div>
      )}

      {/* Row 3: 3 Clean Metric Cells */}
      <div className="grid grid-cols-3 gap-2.5 rounded-2xl bg-[var(--surface-base)] p-3 border border-[var(--border-muted)]">
        <div className="min-w-0">
          <p className="text-2xs text-[var(--text-faint)]">{closed ? "Kết quả tháng" : "Dự báo cuối tháng"}</p>
          {!c.target ? (
            <b className="block text-sm font-bold text-[var(--text-faint)] mt-0.5">—</b>
          ) : closed ? (
            <>
              <b className="block text-sm font-black text-[var(--text)] tabular-nums mt-0.5">{pct((c.pace?.actual ?? c.monthActual) / c.target)}</b>
              <span className="block text-2xs text-[var(--text-faint)] tabular-nums">/{money(c.target)}</span>
            </>
          ) : fc != null ? (
            <>
              <b className="block text-sm font-black text-[var(--text)] tabular-nums mt-0.5">~{money(fc)}</b>
              <span className="block text-2xs text-[var(--text-faint)] tabular-nums">{pct(fc / c.target)} target</span>
            </>
          ) : (
            <b className="block text-sm font-bold text-[var(--text-muted)] mt-0.5">—</b>
          )}
        </div>

        <div className="min-w-0 border-l border-[var(--border-muted)] pl-2.5" title="GMV/giờ target cần so với GMV/giờ thực tế 28 ngày trước ngày 1.">
          <p className="text-2xs text-[var(--text-faint)]">Target vs năng suất</p>
          {diff == null ? (
            <b className="block text-sm font-bold text-[var(--text-faint)] mt-0.5">—</b>
          ) : (
            <>
              <b className={`block text-sm font-black tabular-nums mt-0.5 ${diff >= 0.3 ? "text-rose-500 dark:text-rose-400" : diff >= 0.1 ? "text-amber-600 dark:text-amber-300" : "text-[var(--text)]"}`}>
                {diff >= 0 ? "+" : "−"}{Math.round(Math.abs(diff) * 100)}%
              </b>
              <span className="block text-2xs text-[var(--text-faint)] tabular-nums">
                cần {money(r.bridge!.needRate)}/h
              </span>
            </>
          )}
        </div>

        <div className="min-w-0 border-l border-[var(--border-muted)] pl-2.5">
          <p className="text-2xs text-[var(--text-faint)]">Giờ live cam kết</p>
          {h ? (
            <>
              <b className="block text-sm font-black text-[var(--text)] tabular-nums mt-0.5">
                {Math.round(h.deliveredHours)}h <span className="font-semibold text-[var(--text-faint)]">/ {Math.round(h.committedHours)}h</span>
              </b>
              <span className="block text-2xs text-[var(--text-faint)] tabular-nums">+{Math.round(h.scheduledHours)}h đã xếp</span>
            </>
          ) : (
            <b className="block text-sm font-bold text-[var(--text-faint)] mt-0.5">—</b>
          )}
        </div>
      </div>

      {/* Row 4: Diagnostic Drivers + 5-month Sparkline */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 mt-auto">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          {off || noPlan || !r.bridge ? (
            <span className="text-2xs text-[var(--text-faint)]">Chưa đủ dữ liệu tách nguyên nhân</span>
          ) : r.bridge.gap <= 0 ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 tabular-nums">
              <TrendingUp className="w-3.5 h-3.5" />Vượt tiến độ +{money(-r.bridge.gap)}
            </span>
          ) : (
            items.map((x, i) => {
              const bad = x.value > 0;
              const lead = i === 0 && bad;
              return (
                <span
                  key={x.key}
                  title={`Chịu trách nhiệm: ${BRIDGE_OWNER[x.key]}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-2xs tabular-nums border ${
                    lead
                      ? "font-extrabold text-[var(--text)] border-[var(--border)] bg-[var(--surface-elevated)]"
                      : bad
                        ? "font-semibold text-[var(--text-muted)] border-transparent bg-[var(--surface-base)]"
                        : "font-bold text-emerald-600 dark:text-emerald-400 border-transparent bg-emerald-500/10"
                  }`}
                >
                  <i className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: bad ? DOT_COLOR[x.key] : "#10b981" }} aria-hidden="true" />
                  <span>{x.label}</span>
                  <b>{bad ? "−" : "+"}{money(Math.abs(x.value))}</b>
                </span>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Spark values={c.trend.map((t) => t.gmvPerHour)} color={chartColor(c.brandName)} />
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--border)] text-[var(--text-muted)] group-hover:border-[var(--accent)] group-hover:text-[var(--accent-text)] transition-colors">
            <ArrowUpRight className="w-4 h-4" />
          </span>
        </div>
      </div>
    </button>
  );
};

const Spark: React.FC<{ values: (number | null)[]; color: string }> = ({ values, color }) => {
  const xs = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (xs.length < 2) return null;
  const W = 72, H = 26, max = Math.max(...xs.map((p) => p[1])), min = Math.min(...xs.map((p) => p[1]));
  const X = (i: number) => (i / Math.max(1, values.length - 1)) * (W - 6) + 3;
  const Y = (v: number) => H - 4 - ((v - min) / Math.max(1, max - min)) * (H - 8);
  const last = xs[xs.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`GMV/giờ gần nhất ${money(last[1])}`}>
      <polyline fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" points={xs.map(([i, v]) => `${X(i)},${Y(v)}`).join(" ")} />
      <circle cx={X(last[0])} cy={Y(last[1])} r={2.5} fill={color} />
    </svg>
  );
};
