import React from "react";
import { Clock, PackageCheck, Radio, Sparkles, Tag, X } from "lucide-react";
import { dm, mil, vn } from "../../../lib/timeline/dates";
import type { DayXRayData } from "../../../lib/timeline/diagnostics";
import type { TimelineSpec } from "../../../lib/timeline/spec";
import { barColor } from "./TimelineChart";

interface Props {
  data: DayXRayData;
  spec: TimelineSpec;
  onAskAi?: (question: string) => void;
  onClose: () => void;
}

const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

export const DayXRayPanel: React.FC<Props> = ({ data, spec, onAskAi, onClose }) => {
  const wd = WEEKDAY[new Date(`${data.date}T00:00:00Z`).getUTCDay()];
  const maxHourOrders = Math.max(...data.hourlyOrders, 1);
  const hasHourly = data.hourlyOrders.some((n) => n > 0);

  return (
    <section className="ov-card ov-xray" aria-label={`Giải phẫu ngày ${dm(data.date)}`}>
      <div className="ov-xray-head">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3>
              <Sparkles className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
              Giải phẫu ngày {wd}, {dm(data.date)}
            </h3>
            <span className={`ov-badge ${data.isCamp ? "up" : "nt"}`}>
              {data.isCamp ? "Ngày Campaign" : "Ngày Daily"}
            </span>
            {data.ratioToSameType != null && (
              <span className={`ov-badge ${data.ratioToSameType >= 1.15 ? "up" : data.ratioToSameType <= 0.85 ? "dn" : "nt"}`}>
                {data.ratioToSameType >= 1.15
                  ? `Cao gấp ${vn(data.ratioToSameType, 1)}× ngày cùng loại`
                  : data.ratioToSameType <= 0.85
                    ? `Thấp hơn ${vn((1 - data.ratioToSameType) * 100)}% ngày cùng loại`
                    : "Ngang mức ngày cùng loại"}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {spec.words.gmv}: <b className="text-[var(--text)]">{data.gmv != null ? mil(data.gmv) : "–"}</b>
            {data.sameTypeAvg != null && <> (trung bình cùng loại ngày: {mil(data.sameTypeAvg)})</>}
            {data.orders != null && <> · {vn(data.orders)} đơn</>}
            {data.traffic != null && <> · {vn(data.traffic)} {spec.words.visit}</>}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onAskAi && (
            <button
              type="button"
              onClick={() => onAskAi(`Giải phẫu ngày ${dm(data.date)}: vì sao ${spec.words.gmv} thay đổi và yếu tố nào tác động mạnh nhất?`)}
              className="tl-btn inline-flex items-center gap-1 text-[var(--accent)]"
            >
              <Sparkles className="w-3.5 h-3.5" /> Hỏi AI về ngày này
            </button>
          )}
          <button type="button" onClick={onClose} className="tl-btn inline-flex items-center gap-1">
            <X className="w-3.5 h-3.5" /> Đóng
          </button>
        </div>
      </div>

      <div className="ov-xray-grid">
        {/* 1. Cơ cấu GMV 5 kênh */}
        <div className="ov-xray-box">
          <h4>Cơ cấu {spec.words.gmv} theo kênh</h4>
          {data.segments.length ? (
            <div className="space-y-1.5">
              {data.segments.map((s) => (
                <div key={s.key} className="tl-kv">
                  <span className="flex items-center gap-1.5">
                    <i className="w-2 h-2 rounded-sm inline-block" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <b>
                    {mil(s.value)} <small className="font-normal text-[var(--text-muted)]">({vn(s.sharePct)}%)</small>
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Chưa có tách kênh cho ngày này.</p>
          )}
        </div>

        {/* 2. Brand Live & Mega Creator Live */}
        <div className="ov-xray-box">
          <h4><Radio className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />Livestream & Creator trong ngày</h4>
          <div className="space-y-1 text-xs">
            <div className="tl-kv">
              <span>Brand Live</span>
              <b>
                {data.liveHours > 0
                  ? `${vn(data.liveHours, 1)}h${data.brandLivePerHour != null ? ` · ${mil(data.brandLivePerHour)}/h` : ""}`
                  : "Không live"}
              </b>
            </div>
            {data.zeroHours > 0 && (
              <div className="tl-kv text-[var(--danger)]">
                <span>Giờ live 0 đơn</span>
                <b>{vn(data.zeroHours, 1)}h</b>
              </div>
            )}
            <div className="tl-kv">
              <span>Ads cost</span>
              <b>
                {data.ads != null ? mil(data.ads) : "–"}
                {data.cir != null && <small className="font-normal text-[var(--text-muted)]"> (CIR {vn(data.cir, 1)}%)</small>}
              </b>
            </div>
            {data.adsPrev7Avg != null && data.ads != null && (
              <div className="text-[11px] text-[var(--text-muted)]">
                7 ngày trước trung bình {mil(data.adsPrev7Avg)}/ngày
              </div>
            )}
          </div>
          {data.creatorLives.length > 0 && (
            <div className="mt-2 pt-2 border-t border-[var(--border)] space-y-1">
              <div className="text-[11px] font-bold text-[var(--text-muted)]">Creator Live nổi bật:</div>
              {data.creatorLives.slice(0, 4).map((c, i) => (
                <div key={`${c.who}-${i}`} className="tl-kv text-xs">
                  <span className="truncate" title={c.title}>@{c.who} ({c.startTime})</span>
                  <b>{mil(c.gmv)}</b>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3. Chương trình & Biến động Kho */}
        <div className="ov-xray-box">
          <h4><Tag className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />Khuyến mãi & Tồn kho trong ngày</h4>
          <div className="space-y-1.5 text-xs">
            {data.startedBars.slice(0, 3).map((b) => (
              <div key={`st-${b.id}`} className="tl-li">
                <i style={{ background: barColor(b) }} />
                <span>Bắt đầu: {b.name}</span>
              </div>
            ))}
            {data.endedBars.slice(0, 3).map((b) => (
              <div key={`en-${b.id}`} className="tl-li">
                <i style={{ background: "var(--tl-rest)" }} />
                <span>Vừa kết thúc: {b.name}</span>
              </div>
            ))}
            {data.stockIssues.slice(0, 3).map((b) => (
              <div key={`sk-${b.id}`} className="tl-li text-[var(--danger)]">
                <i style={{ background: "var(--danger)" }} />
                <span>{b.name}</span>
              </div>
            ))}
            {data.restocksToday.slice(0, 3).map((r, i) => (
              <div key={`rs-${i}`} className="tl-li text-[var(--success)]">
                <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Restock {r.product}: +{vn(r.qty)}</span>
              </div>
            ))}
            {data.startedBars.length === 0 &&
              data.endedBars.length === 0 &&
              data.stockIssues.length === 0 &&
              data.restocksToday.length === 0 && (
                <span className="text-[var(--text-muted)]">
                  Không có sự kiện bật/tắt lớn ({data.runningBars.length} chương trình đang chạy ổn định).
                </span>
              )}
          </div>
        </div>

        {/* 4. Nhịp đặt hàng theo giờ (24h) */}
        <div className="ov-xray-box">
          <h4>
            <Clock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
            Nhịp đơn theo giờ
            {data.peakHour && (
              <span className="font-normal text-[var(--text-muted)] ml-1.5">
                (cao nhất {data.peakHour.hour}h: {vn(data.peakHour.orders)} đơn)
              </span>
            )}
          </h4>
          {hasHourly ? (
            <div className="ov-hours" role="img" aria-label="Biểu đồ đơn hàng 24 giờ">
              {data.hourlyOrders.map((n, h) => (
                <div key={h} className="ov-hr-col" title={`${h}h: ${vn(n)} đơn`}>
                  <div
                    className="ov-hr-bar"
                    style={{
                      height: `${n > 0 ? Math.max(8, (n / maxHourOrders) * 100) : 2}%`,
                      background: data.peakHour?.hour === h ? "var(--accent)" : "var(--tl-card)",
                      opacity: n > 0 ? 1 : 0.2
                    }}
                  />
                  {h % 4 === 0 && <span>{h}h</span>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Chưa có file đơn hàng chi tiết theo giờ cho ngày này.</p>
          )}
        </div>
      </div>
    </section>
  );
};
