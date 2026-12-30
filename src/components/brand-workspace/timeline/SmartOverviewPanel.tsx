import React from "react";
import { ArrowDownRight, ArrowUpRight, Layers, ShieldAlert, TrendingUp } from "lucide-react";
import type { AnalyticsTab } from "../../../lib/routes";
import { mil, vn } from "../../../lib/timeline/dates";
import type { ImpactCard, OverviewSummary, WeekBucket } from "../../../lib/timeline/overview";
import type { TimelineSpec } from "../../../lib/timeline/spec";

interface Props {
  spec: TimelineSpec;
  weeks: WeekBucket[];
  selectedWeekId: string | null;
  onSelectWeek: (id: string | null) => void;
  summary: OverviewSummary;
  drivers: ImpactCard[];
  leaks: ImpactCard[];
  onFocusRange: (title: string, start: string, end: string) => void;
  onOpenTab: (tab: AnalyticsTab) => void;
}

const fmtSignedMil = (v: number): string => `${v >= 0 ? "+" : "−"}${mil(Math.abs(v))}`;
const fmtSignedPct = (v: number): string => `${v >= 0 ? "+" : "−"}${vn(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}%`;

export const SmartOverviewPanel: React.FC<Props> = ({
  spec,
  weeks,
  selectedWeekId,
  onSelectWeek,
  summary,
  drivers,
  leaks,
  onFocusRange,
  onOpenTab
}) => {
  const showWeeks = weeks.length >= 2 && weeks.length <= 6;
  const maxChVal = Math.max(...summary.channelBridge.map((c) => Math.max(c.cur, c.prev)), 1);
  const maxFunnelAbs = Math.max(...summary.funnelBridge.map((f) => Math.abs(f.moneyImpact)), 1);
  const hasPrev = summary.prevGmv != null;

  const triggerCard = (card: ImpactCard) => {
    if (card.action.type === "focus") onFocusRange(card.title, card.action.start, card.action.end);
    else onOpenTab(card.action.tab);
  };

  return (
    <div className="space-y-4 ov">
      {/* 1. Bộ lọc Tuần trong tháng (đọc nhanh nhịp từng tuần W1 -> W4/W5) */}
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
              {summary.compareLabel ? summary.compareLabel : "Tổng hợp mọi tuần"}
            </div>
          </button>
          {weeks.map((w) => {
            const on = selectedWeekId === w.id;
            const tone =
              w.vsPrevPct == null
                ? "nt"
                : Math.abs(w.vsPrevPct) < 5
                  ? "nt"
                  : w.vsPrevPct > 0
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
                    <span className={`ov-tone ${tone}`}>{fmtSignedPct(w.vsPrevPct)} so với tuần trước</span>
                  ) : (
                    <span>Tổng {mil(w.gmv)}</span>
                  )}
                  {w.campDays > 0 && <em className="ov-camp-dot">{w.campDays} ngày Campaign</em>}
                </div>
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
