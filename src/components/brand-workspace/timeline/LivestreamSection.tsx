import React from "react";
import { Clock, Radio, Sparkles, Users } from "lucide-react";
import { mil, vn } from "../../../lib/timeline/dates";
import type { LivestreamAnalysis } from "../../../lib/timeline/diagnostics";

interface Props {
  analysis: LivestreamAnalysis;
  periodLabel: string;
  compareLabel: string | null;
  onAskAi?: (question: string) => void;
}

const fmtSignedPct = (v: number): string => `${v >= 0 ? "+" : "−"}${vn(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}%`;

export const LivestreamSection: React.FC<Props> = ({ analysis, periodLabel, compareLabel, onAskAi }) => {
  if (!analysis.hasSessions) return null;

  const maxSlotRate = Math.max(...analysis.slots.map((s) => s.gmvPerHour ?? 0), 1);

  return (
    <section className="ov-card ov-live-sec" aria-label="Phân tích riêng Livestream">
      <div className="ov-card-head">
        <div>
          <h3>
            <Radio className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
            Phân tích riêng Livestream · {periodLabel}
          </h3>
          <p>
            {analysis.headline}
            {compareLabel ? ` (${compareLabel})` : ""}
          </p>
        </div>
        {onAskAi && (
          <button
            type="button"
            className="tl-btn inline-flex items-center gap-1 text-[var(--accent)] shrink-0"
            onClick={() =>
              onAskAi(
                `Phân tích riêng mảng Livestream kỳ ${periodLabel}: yếu tố nào trong phòng live (Views/giờ, CTR, CTOR, khung giờ hay Host) tác động lớn nhất và cần tối ưu gì tuần tới?`
              )
            }
          >
            <Sparkles className="w-3.5 h-3.5" /> Hỏi AI về Live
          </button>
        )}
      </div>

      {/* 1. Dải 6 chỉ số Phễu phòng Live */}
      <div className="ov-kpis">
        {analysis.metrics.map((m) => {
          const tone =
            m.deltaPct == null
              ? "nt"
              : Math.abs(m.deltaPct) < 5
                ? "nt"
                : m.deltaPct > 0
                  ? "up"
                  : "dn";
          return (
            <div key={m.key} className="ov-kpi ov-kpi-subbox">
              <div className="ov-kpi-top">
                <span>{m.label}</span>
                {m.deltaPct != null && <b className={`ov-badge ${tone}`}>{fmtSignedPct(m.deltaPct)}</b>}
              </div>
              <div className="ov-kpi-val">{m.value}</div>
              <div className="ov-kpi-sub">{m.sub}</div>
            </div>
          );
        })}
      </div>

      {/* 2. Khung giờ live (Sáng/Chiều/Tối) & Top Host */}
      <div className="ov-grid2 mt-3.5">
        <div className="ov-xray-box">
          <h4>
            <Clock className="w-3.5 h-3.5 inline mr-1 -mt-0.5 text-[var(--accent)]" />
            Hiệu suất theo khung giờ
          </h4>
          {analysis.slots.length > 0 ? (
            <div className="ov-rows">
              {analysis.slots.map((s) => (
                <div key={s.key} className="ov-ch-row">
                  <div className="ov-ch-meta">
                    <span className="ov-ch-name">
                      {s.label}
                      <small className="font-normal text-[var(--text-muted)]">
                        {vn(s.hours, 1)}h ({vn(s.shareHoursPct)}%)
                      </small>
                    </span>
                    <span className="ov-ch-nums">
                      <b>{s.gmvPerHour != null ? `${mil(s.gmvPerHour)}/h` : "–"}</b>
                      <small>{mil(s.gmv)}</small>
                      {s.rateDeltaPct != null && (
                        <em className={`ov-tone ${Math.abs(s.rateDeltaPct) < 5 ? "nt" : s.rateDeltaPct > 0 ? "up" : "dn"}`}>
                          {fmtSignedPct(s.rateDeltaPct)}
                        </em>
                      )}
                    </span>
                  </div>
                  <div className="ov-bar-track">
                    <div
                      className="ov-bar-fill"
                      style={{
                        width: `${Math.max(3, ((s.gmvPerHour ?? 0) / maxSlotRate) * 100)}%`,
                        background: "var(--accent)"
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Chưa có dữ liệu khung giờ.</p>
          )}
        </div>

        <div className="ov-xray-box">
          <h4>
            <Users className="w-3.5 h-3.5 inline mr-1 -mt-0.5 text-[var(--accent)]" />
            Hiệu suất theo Host
          </h4>
          {analysis.hosts.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="ov-tbl">
                <thead>
                  <tr>
                    <th>Host</th>
                    <th className="num">Giờ</th>
                    <th className="num">Doanh số</th>
                    <th className="num">GMV/giờ</th>
                    <th className="num">Kỳ trước</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.hosts.map((h) => (
                    <tr key={h.key}>
                      <td><b>{h.name}</b></td>
                      <td className="num">{vn(h.hours, 1)}h</td>
                      <td className="num">{mil(h.gmv)}</td>
                      <td className="num"><b>{mil(h.gmvPerHour)}/h</b></td>
                      <td className="num">
                        {h.rateDeltaPct != null ? (
                          <em className={`ov-tone ${Math.abs(h.rateDeltaPct) < 5 ? "nt" : h.rateDeltaPct > 0 ? "up" : "dn"}`}>
                            {fmtSignedPct(h.rateDeltaPct)}
                          </em>
                        ) : (
                          <span className="text-[var(--text-muted)]">–</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Chưa có dữ liệu Host.</p>
          )}
        </div>
      </div>
    </section>
  );
};
