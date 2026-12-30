import React, { useEffect, useMemo, useRef, useState } from "react";
import { numLocale, t } from "../../../lib/displayLang";
import { addDays } from "../../../lib/dateUtils";
import { METRIC } from "../../../lib/metricGlossary";
import type { Board, BoardDay, DailyLiveMetrics } from "../../../lib/report/monthBoard";
import type { ChangeDay } from "../../../lib/report/monthChanges";
import { dm } from "../../../lib/timeline/dates";
import { Html } from "./DemoBlocks";
import { fmtM, fmtP } from "./demoCharts";
import { BOARD_LEFT, BOARD_OTHER, BOARD_W, monthBoardHtml, type Lane, type StageBand } from "./monthBoardHtml";

// Bảng Diễn biến có tương tác di chuột / ghim ngày giống Analytics (MonthTimeline + TimelineChart),
// đồng thời highlight Key Metrics livestream theo ngày để thuyết trình ngay trên trang Diễn biến.
// Vẫn giữ nguyên SVG tĩnh từ monthBoardHtml để xuất HTML và PDF gửi brand không đổi.

interface Props {
  board: Board;
  stages: StageBand[];
  lanes: Lane[];
  salesName: string;
  /** Số đơn & khách vào shop / lượt nhấp từng ngày (từ ChangeDay). */
  changeDays?: ChangeDay[];
  /** Nhãn lượt truy cập ("khách vào shop" cho TikTok, "lượt nhấp" cho Shopee). */
  visitLabel?: string;
  /** % sàn trợ giá từng ngày (nếu có từ file đơn hàng). */
  platformSubsidy?: Map<string, number>;
  /** Nhãn dòng trợ giá sàn ("TikTok trả thêm" / "Sàn trợ giá"). */
  subsidyLabel?: string;
  /** Key Metrics livestream theo ngày (GMV/giờ, Lượt xem/giờ, ERR, LIVE CTR, CTOR, AOV). */
  liveMetrics?: Map<string, DailyLiveMetrics>;
}

const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

const weekdayOf = (date: string): string => {
  const names = [
    t("Chủ nhật", "Sun"),
    t("Thứ hai", "Mon"),
    t("Thứ ba", "Tue"),
    t("Thứ tư", "Wed"),
    t("Thứ năm", "Thu"),
    t("Thứ sáu", "Fri"),
    t("Thứ bảy", "Sat")
  ];
  return names[new Date(`${date}T00:00:00Z`).getUTCDay()];
};

interface ActiveEvent {
  lane: string;
  color: string;
  name: string;
  count?: number;
  unit?: string;
}

interface DayChangeItem {
  color: string;
  text: string;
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

function changesOn(date: string, firstDate: string, stages: StageBand[], lanes: Lane[]): DayChangeItem[] {
  const out: DayChangeItem[] = [];
  const seen = new Set<string>();
  const push = (color: string, text: string) => {
    if (seen.has(text)) return;
    seen.add(text);
    out.push({ color, text });
  };

  for (const s of stages) {
    if (!s.camp) continue;
    if (s.start === date && s.start !== firstDate) push("var(--gold)", `${t("Bắt đầu", "Starts")} ${s.label}`);
    if (addDays(s.end, 1) === date) push("var(--muted)", `${t("Kết thúc", "Ends")} ${s.label}`);
  }

  for (const L of lanes) {
    const isStock = L.color === "var(--red)" || L.color === "var(--green)";
    for (const it of L.items) {
      for (const r of it.bars) {
        if (r.start === date && r.start !== firstDate) {
          push(L.color, isStock ? `${L.label}: ${it.name}` : `${t("Bắt đầu", "Starts")} ${it.name}`);
        }
        if (!isStock && addDays(r.end, 1) === date) {
          push("var(--muted)", `${t("Kết thúc", "Ends")} ${it.name}`);
        }
      }
    }
  }
  return out;
}

export const MonthBoardView: React.FC<Props> = ({
  board,
  stages,
  lanes,
  salesName,
  changeDays,
  visitLabel,
  platformSubsidy,
  subsidyLabel,
  liveMetrics
}) => {
  const svgHtml = useMemo(() => monthBoardHtml(board, stages, lanes, salesName), [board, stages, lanes, salesName]);

  const allDates = useMemo(() => {
    if (!board.days.length) return [];
    const first = board.days[0].date, last = board.days[board.days.length - 1].date;
    const out: string[] = [];
    for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
    return out;
  }, [board.days]);

  const dayMap = useMemo(() => new Map<string, BoardDay>(board.days.map((d) => [d.date, d])), [board.days]);
  const metaMap = useMemo(() => new Map<string, ChangeDay>((changeDays ?? []).map((d) => [d.date, d])), [changeDays]);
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
  const shownMeta = shownDate ? metaMap.get(shownDate) ?? null : null;
  const shownLive = shownDate ? liveMetrics?.get(shownDate) ?? null : null;
  const shownSubsidy = shownDate ? platformSubsidy?.get(shownDate) ?? null : null;

  const shownStage = useMemo(
    () => (shownDate ? stages.find((s) => shownDate >= s.start && shownDate <= s.end) ?? null : null),
    [shownDate, stages]
  );

  const prev7Ratio = useMemo(() => {
    if (!shownDate || !shownDay) return null;
    const from = addDays(shownDate, -7), to = addDays(shownDate, -1);
    const prev = board.days.filter((d) => d.date >= from && d.date <= to);
    if (!prev.length) return null;
    const avg = prev.reduce((a, d) => a + d.gmv, 0) / prev.length;
    return avg > 0 ? shownDay.gmv / avg : null;
  }, [shownDate, shownDay, board.days]);

  const dayChanges = useMemo(
    () => (shownDate && allDates.length ? changesOn(shownDate, allDates[0], stages, lanes) : []),
    [shownDate, allDates, stages, lanes]
  );
  const events = useMemo(() => (shownDate ? activeOn(shownDate, lanes) : []), [shownDate, lanes]);

  const channelNames = useMemo(() => [
    ...board.parts.map((p) => ({ key: p.key, label: p.label, color: p.color })),
    ...(board.hasOther ? [{ key: "other", label: board.parts.length ? t("Kênh khác", "Other channels") : t("Mọi kênh", "All channels"), color: BOARD_OTHER }] : [])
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

  const hoursFmt = (h: number) => nf(h, h < 10 && Math.abs(h - Math.round(h)) >= 0.05 ? 1 : 0);
  const hasLivePart = partsList.some((x) => x.meta.key === "live");
  const cancelPct = shownDay && shownDay.placed && shownDay.placed > 0 ? (shownDay.cancelled / shownDay.placed) * 100 : null;
  const adsPct = shownDay && shownDay.ads != null && shownDay.gmv > 0 ? (shownDay.ads / shownDay.gmv) * 100 : null;

  // Xây danh sách dòng cho cột "Số khác" (giống Analytics DayStrip, chia 2 cột khi > 4 mục).
  const otherRows: { label: string; value: React.ReactNode; color?: string }[] = [];
  for (const { v, meta } of partsList) {
    const withHours = meta.key === "live" && shownDay && shownDay.hours > 0;
    otherRows.push({
      label: meta.label,
      color: meta.color,
      value: withHours ? `${fmtM(v)}, ${hoursFmt(shownDay.hours)} ${t("giờ", "h")}` : fmtM(v)
    });
  }
  if (!hasLivePart && shownDay && shownDay.hours > 0) {
    otherRows.push({ label: t("Giờ live", "Live hrs"), value: `${hoursFmt(shownDay.hours)} ${t("giờ", "h")}` });
  }
  if (shownSubsidy != null && shownSubsidy > 0) {
    otherRows.push({
      label: subsidyLabel ?? t("TikTok trả thêm", "Platform subsidy"),
      value: `${nf(shownSubsidy, shownSubsidy < 10 ? 1 : 0)}%`
    });
  }
  if (shownDay && shownDay.ads != null && shownDay.ads > 0) {
    otherRows.push({
      label: "Ads",
      value: (
        <>
          {shownDay.ads < 1000 ? "<1K" : fmtM(shownDay.ads)}
          {adsPct != null && <small> ({fmtP(adsPct, 1, false)})</small>}
        </>
      )
    });
  }
  if (shownDay && shownDay.placed != null) {
    otherRows.push({
      label: t("Đơn đặt", "Orders"),
      value: (
        <>
          {nf(shownDay.placed)}
          {shownDay.cancelled > 0 && (
            <small className="dn"> ({nf(shownDay.cancelled)} {t("huỷ", "canc.")}{cancelPct != null ? ` · ${fmtP(cancelPct, 0, false)}` : ""})</small>
          )}
        </>
      )
    });
  }
  if (shownDay && shownDay.paid != null && shownDay.paid > 0) {
    otherRows.push({ label: t("Khách trả mỗi đơn", "Paid/order"), value: fmtM(shownDay.paid) });
  }

  // Các Key Metrics Livestream của ngày đang xem (khớp số thuyết trình Trang 2).
  const kmPills: { label: string; value: string }[] = [];
  if (shownLive && shownLive.hours > 0) {
    if (shownLive.gmvPerHour != null) kmPills.push({ label: METRIC.gmvPerHour, value: fmtM(shownLive.gmvPerHour) });
    if (shownLive.viewsPerHour != null) kmPills.push({ label: METRIC.viewsPerHour, value: nf(Math.round(shownLive.viewsPerHour)) });
    if (shownLive.err != null) kmPills.push({ label: METRIC.err, value: fmtP(shownLive.err, 2, false) });
    if (shownLive.liveCtr != null) kmPills.push({ label: METRIC.liveCtr, value: fmtP(shownLive.liveCtr, 1, false) });
    if (shownLive.ctor != null) kmPills.push({ label: METRIC.ctor, value: fmtP(shownLive.ctor, 2, false) });
    if (shownLive.aov != null) kmPills.push({ label: METRIC.aov, value: shownLive.aov < 1e6 ? fmtM(shownLive.aov) : `${nf(shownLive.aov / 1e6, 2)}M` });
  }

  return (
    <div className="mb-wrap">
      {shownDate && (
        <div className="mb-strip" data-export-hide aria-live="polite">
          <div className="mb-top">
            <div className="mb-col mb-main">
              <div className="mb-hd">
                <span className="mb-dt">{weekdayOf(shownDate)}, {dm(shownDate)}</span>
                {shownStage && <span className={`mb-tag${shownStage.camp ? " camp" : ""}`}>{shownStage.label}</span>}
                {isPinnedView && (
                  <button type="button" className="mb-unpin" onClick={() => setPinned(null)} title={t("Bỏ ghim (Esc)", "Unpin (Esc)")}>
                    {t("Đang ghim ×", "Pinned ×")}
                  </button>
                )}
              </div>
              <div className="mb-big">{shownDay ? fmtM(shownDay.gmv) : "—"}</div>
              {prev7Ratio != null && (
                <div className="mb-cmp">
                  {prev7Ratio >= 1.15 ? (
                    <span className="up">{t(`Cao hơn 7 ngày trước ${nf(prev7Ratio, 1)} lần`, `${nf(prev7Ratio, 1)}× vs prev 7 days`)}</span>
                  ) : prev7Ratio <= 0.85 ? (
                    <span className="dn">{t(`Thấp hơn 7 ngày trước ${nf((1 - prev7Ratio) * 100)}%`, `${nf((1 - prev7Ratio) * 100)}% below prev 7 days`)}</span>
                  ) : (
                    <span>{t("Ngang 7 ngày trước", "In line with prev 7 days")}</span>
                  )}
                </div>
              )}
              {shownMeta && (shownMeta.orders > 0 || shownMeta.visits != null) && (
                <div className="mb-meta">
                  {nf(shownMeta.orders)} {t("đơn", "orders")}
                  {shownMeta.visits != null && `, ${nf(shownMeta.visits)} ${visitLabel ?? t("khách vào shop", "shop visitors")}`}
                </div>
              )}
              <div className="mb-hint">
                {hover
                  ? t("Bấm để ghim ngày này", "Click to pin this day")
                  : pinned
                    ? t("Rê chuột xem ngày khác · Esc để bỏ ghim", "Hover other days · Esc to unpin")
                    : t("Đỉnh kỳ · rê chuột lên biểu đồ để xem từng ngày", "Peak day · hover chart to inspect each day")}
              </div>
            </div>

            <div className="mb-col mb-chg">
              <div className="mb-sub">{t("Thay đổi trong ngày", "Changes on this day")}</div>
              {dayChanges.length > 0 ? (
                <ul className="mb-list">
                  {dayChanges.slice(0, 4).map((e, i) => (
                    <li key={`${e.text}-${i}`}>
                      <i style={{ background: e.color }} />
                      <span className="mb-en" title={e.text}>{e.text}</span>
                    </li>
                  ))}
                  {dayChanges.length > 4 && (
                    <li className="mb-more">{t(`và ${dayChanges.length - 4} mục khác`, `and ${dayChanges.length - 4} more`)}</li>
                  )}
                </ul>
              ) : (
                <div className="mb-empty">{t("Không có thay đổi", "No changes")}</div>
              )}
            </div>

            <div className="mb-col mb-evts">
              <div className="mb-sub">
                {t("Đang chạy", "Active")}
                {events.length > 0 && <span> ({events.length})</span>}
              </div>
              {events.length > 0 ? (
                <ul className="mb-list">
                  {events.slice(0, 4).map((e, i) => (
                    <li key={`${e.lane}-${e.name}-${i}`}>
                      <i style={{ background: e.color }} />
                      <span className="mb-en" title={`${e.lane}: ${e.name}`}>{e.name}</span>
                      {e.count != null && <b>{nf(e.count)} {e.unit}</b>}
                    </li>
                  ))}
                  {events.length > 4 && (
                    <li className="mb-more">{t(`và ${events.length - 4} mục khác`, `and ${events.length - 4} more`)}</li>
                  )}
                </ul>
              ) : (
                <div className="mb-empty">{t("Không có chương trình", "No active programmes")}</div>
              )}
            </div>

            <div className="mb-col mb-other">
              <div className="mb-sub">{t("Số khác", "Other metrics")}</div>
              {otherRows.length > 0 ? (
                <div className={`mb-kvs${otherRows.length > 4 ? " two" : ""}`}>
                  {otherRows.map((r) => (
                    <div key={r.label} className="mb-kvr">
                      <span className="mb-kvl">
                        {r.color && <i style={{ background: r.color }} />}
                        {r.label}
                      </span>
                      <b>{r.value}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mb-empty">—</div>
              )}
            </div>
          </div>

          {kmPills.length > 0 && (
            <div className="mb-km">
              <span className="mb-km-hd">{t("Key Metrics Live", "Live Key Metrics")}</span>
              <div className="mb-km-items">
                {kmPills.map((k) => (
                  <span key={k.label} className="mb-km-item">
                    <span>{k.label}</span>
                    <b>{k.value}</b>
                  </span>
                ))}
              </div>
            </div>
          )}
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
