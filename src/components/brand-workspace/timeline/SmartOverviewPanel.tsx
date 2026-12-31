import React, { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Check, Copy, Layers, Loader2, MessageSquareText, ShieldAlert, Sparkles, Target, TrendingUp } from "lucide-react";
import { authedFetch } from "../../../lib/authedFetch";
import type { AnalyticsTab } from "../../../lib/routes";
import { mil, vn } from "../../../lib/timeline/dates";
import {
  formatOverviewCopyText,
  type AiBriefResult,
  type ImpactCard,
  type OverviewSummary,
  type WeekBucket
} from "../../../lib/timeline/overview";
import type { TimelineSpec } from "../../../lib/timeline/spec";

interface Props {
  brandName: string;
  platform: "TikTok" | "Shopee";
  periodLabel: string;
  periodKey: string;
  spec: TimelineSpec;
  weeks: WeekBucket[];
  selectedWeekId: string | null;
  onSelectWeek: (id: string | null) => void;
  summary: OverviewSummary;
  drivers: ImpactCard[];
  leaks: ImpactCard[];
  diagnosticsEvidence?: unknown;
  onOpenInvestigator?: (question?: string) => void;
  onFocusRange: (title: string, start: string, end: string) => void;
  onOpenTab: (tab: AnalyticsTab) => void;
}

const fmtSignedMil = (v: number): string => `${v >= 0 ? "+" : "−"}${mil(Math.abs(v))}`;
const fmtSignedPct = (v: number): string => `${v >= 0 ? "+" : "−"}${vn(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}%`;

export const SmartOverviewPanel: React.FC<Props> = ({
  brandName,
  platform,
  periodLabel,
  periodKey,
  spec,
  weeks,
  selectedWeekId,
  onSelectWeek,
  summary,
  drivers,
  leaks,
  diagnosticsEvidence,
  onOpenInvestigator,
  onFocusRange,
  onOpenTab
}) => {
  const [aiBrief, setAiBrief] = useState<AiBriefResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Đổi kỳ hoặc đổi tuần thì reset bản tóm tắt AI cũ để không hiển thị nhầm số kỳ khác.
  useEffect(() => {
    setAiBrief(null);
    setAiError(null);
  }, [periodKey]);

  const showWeeks = weeks.length >= 2 && weeks.length <= 6;
  const maxChVal = Math.max(...summary.channelBridge.map((c) => Math.max(c.cur, c.prev)), 1);
  const maxFunnelAbs = Math.max(...summary.funnelBridge.map((f) => Math.abs(f.moneyImpact)), 1);
  const hasPrev = summary.prevGmv != null;

  const triggerCard = (card: ImpactCard) => {
    if (card.action.type === "focus") onFocusRange(card.title, card.action.start, card.action.end);
    else onOpenTab(card.action.tab);
  };

  const handleGenerateBrief = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await authedFetch("/api/gemini/analytics-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName,
          platform,
          periodLabel,
          compareLabel: summary.compareLabel,
          kpis: summary.kpis,
          channelBridge: summary.channelBridge.map((c) => ({
            channel: c.label,
            current: mil(c.cur),
            previous: hasPrev ? mil(c.prev) : null,
            delta: hasPrev ? fmtSignedMil(c.delta) : null,
            sharePct: `${vn(c.sharePct)}%`
          })),
          funnelBridge: summary.funnelBridge.map((f) => ({
            factor: f.label,
            previous: f.prevText,
            current: f.curText,
            pctChange: fmtSignedPct(f.pctChange),
            moneyImpact: fmtSignedMil(f.moneyImpact)
          })),
          forecast: summary.forecast
            ? {
                target: mil(summary.forecast.targetGmv),
                actual: mil(summary.forecast.actualGmv),
                actualPct: `${vn(summary.forecast.actualPct)}%`,
                projected: mil(summary.forecast.projectedGmv),
                projectedPct: `${vn(summary.forecast.projectedPct)}%`,
                gap: fmtSignedMil(summary.forecast.gapToTarget),
                remainingDays: summary.forecast.remainingDays,
                needPerDay: mil(summary.forecast.needPerDay)
              }
            : null,
          drivers: drivers.map((d) => ({ tag: d.tag, title: d.title, detail: d.body })),
          leaks: leaks.map((l) => ({ tag: l.tag, title: l.title, detail: l.body })),
          diagnostics: diagnosticsEvidence ?? null
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success || !json?.brief) {
        setAiError(json?.error ?? "Không tạo được bản tóm tắt AI lúc này.");
        return;
      }
      setAiBrief(json.brief as AiBriefResult);
    } catch {
      setAiError("Không kết nối được tới máy chủ AI — thử lại sau ít phút.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleCopy = async () => {
    const text = formatOverviewCopyText({
      brandName,
      platform,
      periodLabel,
      summary,
      drivers,
      leaks,
      aiBrief
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback không làm crash nếu trình duyệt chặn clipboard
    }
  };

  const fc = summary.forecast;

  return (
    <div className="space-y-4 ov">
      {/* 0. Thanh thao tác nhanh: Tóm tắt AI & Copy báo cáo 1 chạm */}
      <div className="ov-toolbar">
        <div className="text-xs text-[var(--text-muted)]">
          Kỳ đang đọc: <b className="text-[var(--text)]">{periodLabel}</b>
          {summary.compareLabel && <> · {summary.compareLabel}</>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleGenerateBrief()}
            className="ov-ai-btn"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {aiLoading ? "Đang tóm tắt…" : aiBrief ? "Tạo lại tóm tắt AI" : "Tóm tắt AI"}
          </button>
          {onOpenInvestigator && (
            <button type="button" onClick={() => onOpenInvestigator()} className="ov-copy-btn">
              <MessageSquareText className="w-3.5 h-3.5 text-[var(--accent)]" />
              Hỏi AI điều tra
            </button>
          )}
          <button type="button" onClick={() => void handleCopy()} className="ov-copy-btn">
            {copied ? <Check className="w-3.5 h-3.5 text-[var(--success)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Đã copy" : "Copy tóm tắt"}
          </button>
        </div>
      </div>

      {aiError && (
        <div className="ov-ai-err">{aiError}</div>
      )}

      {aiBrief && (
        <section className="ov-card ov-brief">
          <div className="ov-card-head">
            <div>
              <h3>
                <Sparkles className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
                Tóm tắt điều hành AI · {periodLabel}
              </h3>
              <p className="ov-verdict">{aiBrief.verdict}</p>
            </div>
          </div>
          <div className="ov-brief-grid">
            {aiBrief.highlights.length > 0 && (
              <div>
                <h4 className="ov-brief-sub">Điểm chính</h4>
                <ul className="ov-brief-list">
                  {aiBrief.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}
            {aiBrief.actions.length > 0 && (
              <div>
                <h4 className="ov-brief-sub">Hành động ưu tiên</h4>
                <div className="ov-brief-acts">
                  {aiBrief.actions.map((a, i) => (
                    <div key={i} className="ov-brief-act">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className={`ov-badge ${/cao/i.test(a.priority) ? "dn" : "nt"}`}>{a.priority}</span>
                        <b>{a.title}</b>
                      </div>
                      <p>{a.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 1. Bộ lọc Tuần trong tháng (tách nền Daily vs Campaign để không bị ảo giác ngày sale) */}
      {showWeeks && (
        <div className="ov-weeks" role="group" aria-label="Xem nhanh theo tuần">
          <button
            type="button"
            aria-pressed={selectedWeekId === null}
            onClick={() => onSelectWeek(null)}
            className={`ov-wk ${selectedWeekId === null ? "on" : ""}`}
          >
            <div className="ov-wk-top">
              <b>Toàn tháng</b>
              <span>{summary.knownDays} ngày có số</span>
            </div>
            <div className="ov-wk-val">{summary.totalGmv > 0 ? mil(summary.totalGmv) : "–"}</div>
            <div className="ov-wk-sub">
              {summary.dailyBasis.curPerDay != null ? (
                <span>
                  Daily {mil(summary.dailyBasis.curPerDay)}/ngày
                  {summary.dailyBasis.deltaPct != null && (
                    <> (<em className={`ov-tone ${Math.abs(summary.dailyBasis.deltaPct) < 5 ? "nt" : summary.dailyBasis.deltaPct > 0 ? "up" : "dn"}`}>{fmtSignedPct(summary.dailyBasis.deltaPct)}</em>)</>
                  )}
                </span>
              ) : (
                <span>Tổng hợp mọi tuần</span>
              )}
            </div>
          </button>
          {weeks.map((w, idx) => {
            const on = selectedWeekId === w.id;
            const prevW = idx > 0 ? weeks[idx - 1] : null;
            const showDailyLine = (w.campDays > 0 || (prevW?.campDays ?? 0) > 0) && w.dailyGmvPerDay != null;
            const tone =
              w.vsPrevPct == null
                ? "nt"
                : Math.abs(w.vsPrevPct) < 5
                  ? "nt"
                  : w.vsPrevPct > 0
                    ? "up"
                    : "dn";
            const dTone =
              w.vsPrevDailyPct == null
                ? "nt"
                : Math.abs(w.vsPrevDailyPct) < 5
                  ? "nt"
                  : w.vsPrevDailyPct > 0
                    ? "up"
                    : "dn";
            return (
              <button
                key={w.id}
                type="button"
                aria-pressed={on}
                onClick={() => onSelectWeek(on ? null : w.id)}
                className={`ov-wk ${on ? "on" : ""}`}
              >
                <div className="ov-wk-top">
                  <b>{w.label}</b>
                  <span>{w.rangeLabel}</span>
                </div>
                <div className="ov-wk-val">
                  {w.gmvPerDay != null ? `${mil(w.gmvPerDay)}/ngày` : "Chưa có số"}
                </div>
                <div className="ov-wk-sub">
                  {w.vsPrevPct != null ? (
                    <span className={`ov-tone ${tone}`}>{fmtSignedPct(w.vsPrevPct)} tổng</span>
                  ) : (
                    <span>Tổng {mil(w.gmv)}</span>
                  )}
                  {w.campDays > 0 && <em className="ov-camp-dot">{w.campDays} ngày Campaign</em>}
                </div>
                {showDailyLine && (
                  <div className="ov-wk-daily">
                    Daily {mil(w.dailyGmvPerDay!)}/ngày
                    {w.vsPrevDailyPct != null && (
                      <> · <em className={`ov-tone ${dTone}`}>{fmtSignedPct(w.vsPrevDailyPct)}</em></>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* 2. Dải 6 KPI cốt lõi tác động trực tiếp đến GMV */}
      <div className="ov-kpis">
        {summary.kpis.map((k) => (
          <div key={k.key} className="ov-kpi">
            <div className="ov-kpi-top">
              <span>{k.label}</span>
              {k.delta && <b className={`ov-badge ${k.delta.tone}`}>{k.delta.text}</b>}
            </div>
            <div className="ov-kpi-val">{k.value}</div>
            <div className="ov-kpi-sub">{k.sub}</div>
            {k.targetNote && <div className="ov-kpi-tgt">{k.targetNote}</div>}
          </div>
        ))}
      </div>

      {/* 2b. Dự báo chốt tháng (Landing Forecast) — chỉ hiện khi tháng đang chạy và có Target */}
      {fc && (
        <section className="ov-card ov-fc">
          <div className="ov-fc-top">
            <div className="flex items-center gap-2 flex-wrap">
              <Target className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <b>Dự báo chốt tháng: {mil(fc.projectedGmv)}</b>
              <span className={`ov-badge ${fc.gapToTarget >= 0 ? "up" : "dn"}`}>
                {fc.gapToTarget >= 0
                  ? `Dự báo vượt ${mil(fc.gapToTarget)} (${vn(fc.projectedPct)}%)`
                  : `Dự báo thiếu ${mil(Math.abs(fc.gapToTarget))} (${vn(fc.projectedPct)}%)`}
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Còn <b className="text-[var(--text)]">{fc.remainingDays} ngày</b>
              {fc.remainingCampDays > 0 && <> ({fc.remainingCampDays} ngày Campaign)</>} · Cần đạt{" "}
              <b className="text-[var(--text)]">{mil(fc.needPerDay)}/ngày</b> (Daily hiện tại {mil(fc.currentDailyAvg)}/ngày)
            </div>
          </div>
          <div className="ov-fc-track" role="img" aria-label={`Đã đạt ${vn(fc.actualPct)}% target, dự báo ${vn(fc.projectedPct)}%`}>
            <div
              className="ov-fc-proj"
              style={{ width: `${Math.min(100, fc.projectedPct)}%` }}
            />
            <div
              className="ov-fc-act"
              style={{ width: `${Math.min(100, fc.actualPct)}%` }}
            />
          </div>
          <div className="ov-fc-leg">
            <span>Đã đạt: <b>{mil(fc.actualGmv)}</b> ({vn(fc.actualPct)}%)</span>
            <span>Target tháng: <b>{mil(fc.targetGmv)}</b></span>
          </div>
        </section>
      )}

      {/* 3. Phân rã biến động GMV: Theo Kênh & Theo Phễu (Traffic × CR × AOV) */}
      {(summary.channelBridge.length > 0 || summary.funnelBridge.length > 0) && (
        <div className="ov-grid2">
          {summary.channelBridge.length > 0 && (
            <section className="ov-card">
              <div className="ov-card-head">
                <div>
                  <h3>
                    <Layers className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
                    Cơ cấu & Biến động theo Kênh
                  </h3>
                  <p>
                    {summary.compareLabel
                      ? `Mỗi kênh đóng góp bao nhiêu vào ${spec.words.gmv} (${summary.compareLabel}).`
                      : `Tỷ trọng từng kênh trong tổng ${spec.words.gmv} của kỳ.`}
                  </p>
                </div>
                {summary.gmvDelta != null && (
                  <b className={`ov-badge ${summary.gmvDelta >= 0 ? "up" : "dn"}`}>
                    {fmtSignedMil(summary.gmvDelta)}
                  </b>
                )}
              </div>
              <div className="ov-rows">
                {summary.channelBridge.map((r) => (
                  <div key={r.key} className="ov-ch-row">
                    <div className="ov-ch-meta">
                      <span className="ov-ch-name">
                        <i style={{ background: r.color }} />
                        {r.label}
                      </span>
                      <span className="ov-ch-nums">
                        <b>{mil(r.cur)}</b>
                        <small>{vn(r.sharePct)}%</small>
                        {hasPrev && (
                          <em className={`ov-tone ${Math.abs(r.delta) < 1e5 ? "nt" : r.delta > 0 ? "up" : "dn"}`}>
                            {fmtSignedMil(r.delta)}
                          </em>
                        )}
                      </span>
                    </div>
                    <div className="ov-bar-track">
                      <div
                        className="ov-bar-fill"
                        style={{ width: `${Math.max(2, (r.cur / maxChVal) * 100)}%`, background: r.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="ov-card">
            <div className="ov-card-head">
              <div>
                <h3>
                  <TrendingUp className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
                  Nguyên nhân tăng giảm ({spec.words.gmv} = Traffic × CR × AOV)
                </h3>
                <p>
                  {summary.funnelBridge.length > 0
                    ? `Quy đổi biến động từng yếu tố phễu ra tiền (${summary.compareLabel ?? "so với kỳ trước"}).`
                    : "Cần đủ dữ liệu Traffic và kỳ liền trước để tách tác động từng yếu tố phễu."}
                </p>
              </div>
            </div>
            {summary.funnelBridge.length > 0 ? (
              <div className="ov-rows">
                {summary.funnelBridge.map((f) => {
                  const up = f.moneyImpact >= 0;
                  const pctWidth = Math.max(4, (Math.abs(f.moneyImpact) / maxFunnelAbs) * 100);
                  return (
                    <div key={f.key} className="ov-fn-row">
                      <div className="ov-ch-meta">
                        <span className="ov-ch-name">{f.label}</span>
                        <span className="ov-ch-nums">
                          <small>
                            {f.prevText} → <b>{f.curText}</b> ({fmtSignedPct(f.pctChange)})
                          </small>
                          <em className={`ov-tone ${Math.abs(f.moneyImpact) < 1e5 ? "nt" : up ? "up" : "dn"}`}>
                            {fmtSignedMil(f.moneyImpact)}
                          </em>
                        </span>
                      </div>
                      <div className="ov-bar-track">
                        <div
                          className="ov-bar-fill"
                          style={{
                            width: `${pctWidth}%`,
                            background: up ? "var(--success)" : "var(--danger)"
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)] py-4">
                Chưa đủ dữ liệu kỳ trước cùng số ngày (hoặc thiếu lượt truy cập) để quy đổi phễu ra tiền.
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. Hai cột Động lực kéo GMV vs Điểm rò rỉ GMV (xếp theo mức ảnh hưởng tiền) */}
      {(drivers.length > 0 || leaks.length > 0) && (
        <div className="ov-grid2">
          <section className="ov-card ov-drivers">
            <div className="ov-card-head">
              <h3>
                <ArrowUpRight className="w-4 h-4 inline mr-1 -mt-0.5 text-[var(--success)]" />
                Động lực kéo {spec.words.gmv}
              </h3>
              <span className="text-xs text-[var(--text-muted)]">Xếp theo mức đóng góp</span>
            </div>
            {drivers.length > 0 ? (
              <div className="ov-list">
                {drivers.map((c) => (
                  <button key={c.id} type="button" className="ov-item" onClick={() => triggerCard(c)}>
                    <div className="ov-item-top">
                      <span className="ov-tag">{c.tag}</span>
                      {c.badge && <b className="ov-badge up">{c.badge}</b>}
                    </div>
                    <h4>{c.title}</h4>
                    <p>{c.body}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] py-2">Chưa có yếu tố tăng trưởng nổi bật trong kỳ.</p>
            )}
          </section>

          <section className="ov-card ov-leaks">
            <div className="ov-card-head">
              <h3>
                <ShieldAlert className="w-4 h-4 inline mr-1 -mt-0.5 text-[var(--danger)]" />
                Điểm rò rỉ & Cảnh báo {spec.words.gmv}
              </h3>
              <span className="text-xs text-[var(--text-muted)]">Ưu tiên xử lý trước</span>
            </div>
            {leaks.length > 0 ? (
              <div className="ov-list">
                {leaks.map((c) => (
                  <button key={c.id} type="button" className="ov-item" onClick={() => triggerCard(c)}>
                    <div className="ov-item-top">
                      <span className="ov-tag">{c.tag}</span>
                      {c.badge && (
                        <b className="ov-badge dn">
                          <ArrowDownRight className="w-3 h-3 inline -mt-0.5 mr-0.5" />
                          {c.badge}
                        </b>
                      )}
                    </div>
                    <h4>{c.title}</h4>
                    <p>{c.body}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)] py-2">Không ghi nhận điểm rò rỉ lớn nào trong kỳ.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
