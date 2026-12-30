import React, { useEffect, useMemo, useRef, useState } from "react";
import { numLocale, t } from "../../../lib/displayLang";
import { addDays } from "../../../lib/dateUtils";
import type { Board, BoardDay } from "../../../lib/report/monthBoard";
import { dm } from "../../../lib/timeline/dates";
import { Html } from "./DemoBlocks";
import { fmtM, fmtP } from "./demoCharts";
import { BOARD_LEFT, BOARD_OTHER, BOARD_W, monthBoardHtml, type Lane, type StageBand } from "./monthBoardHtml";

// Bảng Diễn biến có tương tác di chuột / ghim ngày giống Analytics (MonthTimeline + TimelineChart),
// nhưng vẫn giữ nguyên SVG tĩnh từ monthBoardHtml để xuất HTML và PDF gửi brand không đổi.

interface Props {
  board: Board;
  stages: StageBand[];
  lanes: Lane[];
  salesName: string;
}

const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

interface ActiveEvent {
  lane: string;
  color: string;
  name: string;
  count?: number;
  unit?: string;
}

function activeOn(date: string, lanes: Lane[]): ActiveEvent[] {
  const out: ActiveEvent[] = [];
  for (const L of lanes) {
    for (const it of L.items) {
      const cellVal = it.cells?.[date];
      const inBar = it.bars.some((r) => date >= r.start && date <= r.end);
      if (cellVal != null && cellVal > 0) {
        out.push({ lane: L.label, color: L.color, name: it.name, count: cellVal, unit: it.unit ?? t("đơn", "orders") });
      } else if (inBar) {
        out.push({ lane: L.label, color: L.color, name: it.name });
      }
    }
  }
  return out;
}

export const MonthBoardView: React.FC<Props> = ({ board, stages, lanes, salesName }) => {
  const svgHtml = useMemo(() => monthBoardHtml(board, stages, lanes, salesName), [board, stages, lanes, salesName]);

  const allDates = useMemo(() => {
    if (!board.days.length) return [];
    const first = board.days[0].date, last = board.days[board.days.length - 1].date;
    const out: string[] = [];
    for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
    return out;
  }, [board.days]);

  const dayMap = useMemo(() => new Map<string, BoardDay>(board.days.map((d) => [d.date, d])), [board.days]);
  const peakDate = useMemo(() => {
    if (!board.days.length) return null;
    return board.days.reduce((a, d) => (d.gmv > a.gmv ? d : a)).date;
  }, [board.days]);

  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPinned(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinned]);

  const shownDate = hover ?? pinned ?? peakDate;
  const shownDay = shownDate ? dayMap.get(shownDate) ?? null : null;
  const shownStage = useMemo(
    () => (shownDate ? stages.find((s) => shownDate >= s.start && shownDate <= s.end) ?? null : null),
    [shownDate, stages]
  );
  const events = useMemo(() => (shownDate ? activeOn(shownDate, lanes) : []), [shownDate, lanes]);

  const channelNames = useMemo(() => [
    ...board.parts.map((p) => ({ label: p.label, color: p.color })),
    ...(board.hasOther ? [{ label: board.parts.length ? t("Kênh khác", "Other channels") : t("Mọi kênh", "All channels"), color: BOARD_OTHER }] : [])
  ], [board.parts, board.hasOther]);

  const dw = allDates.length ? (BOARD_W - BOARD_LEFT) / allDates.length : 0;
  const dateAt = (clientX: number): string | null => {
    const el = wrapRef.current;
    if (!el || !allDates.length) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * BOARD_W;
    if (svgX < BOARD_LEFT || svgX > BOARD_W) return null;
    const idx = Math.floor((svgX - BOARD_LEFT) / dw);
    return allDates[idx] ?? null;
  };

  const highlightDate = hover ?? pinned;
  const highlightIdx = highlightDate ? allDates.indexOf(highlightDate) : -1;
  const highlightStyle = highlightIdx >= 0 ? {
    left: `${((BOARD_LEFT + highlightIdx * dw) / BOARD_W) * 100}%`,
    width: `${(dw / BOARD_W) * 100}%`
  } : null;

  const isPinnedView = !!pinned && (!hover || hover === pinned);
  const partsList = shownDay
    ? [...shownDay.parts, shownDay.other]
        .map((v, i) => ({ v, meta: channelNames[i] }))
        .filter((x) => x.meta && x.v > 0)
    : [];

  const cancelPct = shownDay && shownDay.placed && shownDay.placed > 0 ? (shownDay.cancelled / shownDay.placed) * 100 : null;
  const adsPct = shownDay && shownDay.ads != null && shownDay.gmv > 0 ? (shownDay.ads / shownDay.gmv) * 100 : null;

  return (
    <div className="mb-wrap">
      {shownDate && (
        <div className="mb-strip" data-export-hide aria-live="polite">
          <div className="mb-col mb-main">
            <div className="mb-hd">
              <span className="mb-dt">{dm(shownDate)}</span>
              {shownStage && <span className={`mb-tag${shownStage.camp ? " camp" : ""}`}>{shownStage.label}</span>}
              {isPinnedView && (
                <button type="button" className="mb-unpin" onClick={() => setPinned(null)} title={t("Bỏ ghim (Esc)", "Unpin (Esc)")}>
                  {t("Đang ghim ×", "Pinned ×")}
                </button>
              )}
            </div>
            <div className="mb-big">{shownDay ? fmtM(shownDay.gmv) : "—"}</div>
            <div className="mb-hint">
              {hover
                ? t("Bấm để ghim ngày này", "Click to pin this day")
                : pinned
                  ? t("Rê chuột xem ngày khác · Esc để bỏ ghim", "Hover other days · Esc to unpin")
                  : t("Đỉnh kỳ · rê chuột lên biểu đồ để xem từng ngày", "Peak day · hover chart to inspect each day")}
            </div>
          </div>

          <div className="mb-col mb-nums">
            <div className="mb-sub">{t("Tách kênh & chỉ số ngày", "Channels & daily metrics")}</div>
            {partsList.length > 0 && (
              <div className="mb-parts">
                {partsList.map(({ v, meta }) => (
                  <span key={meta.label} className="mb-kv">
                    <i style={{ background: meta.color }} />
                    <span>{meta.label}:</span>
                    <b>{fmtM(v)}</b>
                  </span>
                ))}
              </div>
            )}
            {shownDay && (
              <div className="mb-metrics">
                {shownDay.placed != null && (
                  <span className="mb-kv">
                    <span>{t("Đơn đặt", "Orders")}:</span>
                    <b>{nf(shownDay.placed)}</b>
                    {shownDay.cancelled > 0 && (
                      <small className="dn">
                        ({nf(shownDay.cancelled)} {t("huỷ", "cancelled")}{cancelPct != null ? ` · ${fmtP(cancelPct, 0, false)}` : ""})
                      </small>
                    )}
                  </span>
                )}
                {shownDay.paid != null && shownDay.paid > 0 && (
                  <span className="mb-kv">
                    <span>{t("Thực trả/đơn", "Paid/order")}:</span>
                    <b>{fmtM(shownDay.paid)}</b>
                  </span>
                )}
                {shownDay.ads != null && shownDay.ads > 0 && (
                  <span className="mb-kv">
                    <span>Ads:</span>
                    <b>{shownDay.ads < 1000 ? "<1K" : fmtM(shownDay.ads)}</b>
                    {adsPct != null && <small>({fmtP(adsPct, 1, false)})</small>}
                  </span>
                )}
                {shownDay.hours != null && shownDay.hours > 0 && (
                  <span className="mb-kv">
                    <span>{t("Giờ live", "Live hrs")}:</span>
                    <b>{nf(shownDay.hours, shownDay.hours < 10 && Math.abs(shownDay.hours - Math.round(shownDay.hours)) >= 0.05 ? 1 : 0)}h</b>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mb-col mb-evts">
            <div className="mb-sub">
              {t("Chương trình & tồn kho trong ngày", "Programmes & stock on this day")}
              {events.length > 0 && <span> ({events.length})</span>}
            </div>
            {events.length > 0 ? (
              <ul className="mb-list">
                {events.slice(0, 6).map((e, i) => (
                  <li key={`${e.lane}-${e.name}-${i}`}>
                    <i style={{ background: e.color }} />
                    <span className="mb-en" title={`${e.lane}: ${e.name}`}>{e.name}</span>
                    {e.count != null && <b>{nf(e.count)} {e.unit}</b>}
                  </li>
                ))}
                {events.length > 6 && (
                  <li className="mb-more">+{events.length - 6} {t("mục khác", "more")}</li>
                )}
              </ul>
            ) : (
              <div className="mb-empty">{t("Không có chương trình hay biến động tồn kho nổi bật.", "No notable programmes or stock changes.")}</div>
            )}
          </div>
        </div>
      )}

      <div className="mb-scroll">
        <div
          ref={wrapRef}
          className="mb-svg"
          onPointerMove={(e) => {
            if (e.pointerType === "touch") return;
            setHover(dateAt(e.clientX));
          }}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            const d = dateAt(e.clientX);
            if (d) setPinned((prev) => (prev === d ? null : d));
          }}
        >
          <Html html={svgHtml} />
          {highlightStyle && (
            <div
              className={`mb-cur${pinned && highlightDate === pinned ? " pinned" : ""}`}
              style={highlightStyle}
              data-export-hide
              aria-hidden="true"
            />
          )}
        </div>
      </div>
    </div>
  );
};
