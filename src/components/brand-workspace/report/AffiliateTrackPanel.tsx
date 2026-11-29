import React from "react";
import { affiliateTrackGroups, type AffiliateTrackColumn, type AffiliateTrackTotals } from "../../../lib/report/affiliateTrack";
import { fmtFixed, fmtVndFull, fmtVndShort } from "../../../lib/format";
import { esc, fmtP, hbars, tbl, type Cell, type TableRow } from "./demoCharts";
import { isBigChange } from "../../../lib/report/changeThreshold";
import { monthLong, t } from "../../../lib/displayLang";

// Trang Affiliate theo bản demo Report Tháng (#p8): thanh Direct GMV so với Target từng phiên, rồi MỘT bảng dọc "Theo dõi"
// (mỗi phiên là một cột, hàng xếp theo phễu live). Markup/class nguyên từ demo.css; số tính ở lib/report/affiliateTrack.ts.

const FMT = { money: fmtVndShort, int: (v: number) => fmtVndFull(Math.round(v)), fixed: fmtFixed };
const dm = (d: string | null) => (d ? `${Number(d.slice(8))}/${Number(d.slice(5, 7))}` : "—");
const CAMP_PILL: Record<string, string> = {
  "D-Day": "color:var(--gold);border-color:#f2c94c60;background:#f2c94c1f",
  "Mid-Month": "color:#7fb0e0;border-color:#7fb0e060;background:#7fb0e01f",
  "Pay Day": "color:#e08a4b;border-color:#e08a4b60;background:#e08a4b1f"
};
const campPill = (c: string) => `<span class="pill m" style="${CAMP_PILL[c] ?? ""}">${esc(c)}</span>`;
const mil = (v: number) => v / 1e6;

/** Tổng tháng này vs tháng trước (cùng số ngày) — ±% từng chỉ số; % Target đổi theo điểm phần trăm. */
function compareHtml(c: { prevLabel: string; cur: AffiliateTrackTotals; prev: AffiliateTrackTotals }): string {
  const rel = (p: number | null, v: number | null): Cell => (p != null && v != null && p > 0 ? { t: fmtP((v / p - 1) * 100, 0), c: !isBigChange((v / p - 1) * 100) ? "nt" : v > p ? "up" : "dn" } : "—");
  const row = (label: string, f: (x: AffiliateTrackTotals) => number | null, show: (v: number) => string): TableRow => {
    const a = f(c.prev), b = f(c.cur);
    return [label, a != null ? show(a) : "—", b != null ? show(b) : "—", rel(a, b)];
  };
  const pts = (p: number | null, v: number | null): Cell => (p != null && v != null ? { t: `${v - p < 0 ? "−" : "+"}${fmtFixed(Math.abs(v - p), 0)} ${t("điểm", "pts")}`, c: "nt" } : "—");
  const rows: TableRow[] = [
    row(t("Số phiên", "Sessions"), (x) => x.sessions, (v) => String(v)),
    row("Direct GMV", (x) => x.directGmv, fmtVndShort),
    row(t("Giờ live", "Live hours"), (x) => (x.hours > 0 ? x.hours : null), (v) => fmtFixed(v, 1)),
    row(t("GMV/giờ", "GMV/hour"), (x) => x.gmvPerHour, fmtVndShort),
    row("ROAS", (x) => x.roas, (v) => `${fmtFixed(v, 1)}x`),
    [t("% Target", "% of Target"), c.prev.pctTarget != null ? fmtP(c.prev.pctTarget, 0, false) : "—", c.cur.pctTarget != null ? fmtP(c.cur.pctTarget, 0, false) : "—", pts(c.prev.pctTarget, c.cur.pctTarget)]
  ];
  return tbl([t("Chỉ số", "Metric"), c.prevLabel, t("Tháng này", "This month"), "±"], rows);
}

export const AffiliateTrackPanel: React.FC<{
  cols: AffiliateTrackColumn[];
  monthLabel: string;
  compare?: { prevLabel: string; prevPeriod: string; cur: AffiliateTrackTotals; prev: AffiliateTrackTotals };
}> = ({ cols, monthLabel, compare }) => {
  const groups = affiliateTrackGroups(FMT);
  const bars = cols
    .filter((c) => c.targetGmv != null && c.directGmv != null)
    .sort((a, b) => ((b.hours ?? 0) >= 1 ? 1 : 0) - ((a.hours ?? 0) >= 1 ? 1 : 0) || (b.date ?? "").localeCompare(a.date ?? ""))
    .map((c) => ({
      name: `${c.creator} · ${dm(c.date)}${c.camp ? ` ${c.camp}` : ""}`,
      sub: [c.hours != null ? `${fmtFixed(c.hours, 1)} ${t("giờ", "h")}` : null, c.gmvPerHour != null ? `${fmtVndShort(c.gmvPerHour)}/${t("giờ", "hour")}` : null, c.roas != null ? `ROAS ${fmtFixed(c.roas, 1)}x` : null].filter(Boolean).join(" · "),
      value: mil(c.directGmv!),
      mark: mil(c.targetGmv!),
      text: `${fmtVndShort(c.directGmv)} / ${fmtVndShort(c.targetGmv)}`,
      dim: (c.hours ?? 0) < 1
    }));
  const cell = (label: string, c: AffiliateTrackColumn, text: string, tone?: string) => {
    if (label === "Camp") return c.camp ? { html: campPill(c.camp) } : { text };
    if (label === "% Target") return { text, cls: tone === "good" ? "up" : tone === "bad" ? "dn" : "" };
    return { text, warn: tone === "warn" };
  };
  return (
    <>
      {compare && (
        <div className="pn">
          <div className="pnh">{t("So với tháng trước", "Versus last month")}</div>
          <div className="pns">{t(`Tổng phiên creator, ${compare.prevPeriod} so với tháng này. Ô đổi từ 10% trở lên được tô; % Target đổi tính theo điểm phần trăm.`, `Creator session totals, ${compare.prevPeriod} vs this month. Cells that changed 10% or more are coloured; the % of Target change is in percentage points.`)}</div>
          <div className="tw"><table dangerouslySetInnerHTML={{ __html: compareHtml(compare) }} /></div>
        </div>
      )}
      {bars.length > 0 && (
        <div className="pn">
          <div className="pnh">{t("GMV phiên so với Target từng phiên creator", "Session GMV vs Target for each creator session")}</div>
          <div className="pns">{t("Thanh = GMV phiên creator · vạch dọc = Target của phiên.", "Bar = creator session GMV · vertical line = session Target.")}</div>
          <div className="hb" id="c_aff" dangerouslySetInnerHTML={{ __html: hbars(bars) }} />
        </div>
      )}
      <div className="pn">
        <div className="pnh">{t("Theo dõi phiên Affiliate", "Affiliate session tracking")}</div>
        <div className="pns">{t(`Mỗi phiên là một cột, cùng định dạng tab Theo dõi của app. Tháng ${monthLabel}, ${cols.length} phiên, lấy từ tab Affiliate trong app.`, `One column per session. ${monthLong(Number(monthLabel))}, ${cols.length} sessions.`)}</div>
        <div className="tw">
          <table id="affTrack">
            <thead>
              <tr><th rowSpan={2} className="lh">{t("Tháng", "Month")}</th><th colSpan={cols.length} className="mh m10">{t(`Tháng ${monthLabel} · app`, monthLong(Number(monthLabel)))}</th></tr>
              <tr>{cols.map((c) => <th key={c.key} className="sh">{c.creator}<br /><span className="nt" style={{ fontWeight: 500 }}>{dm(c.date)}</span></th>)}</tr>
            </thead>
            <tbody>
              {groups.flatMap((g) => [
                <tr key={`g-${g.group}`} className="gh"><td colSpan={cols.length + 1}>{g.group}</td></tr>,
                ...g.rows.map((r) => (
                  <tr key={r.label} className={r.key ? "key" : undefined}>
                    <td className="lh">{r.label}</td>
                    {cols.map((c) => {
                      const raw = r.cell(c);
                      const x = cell(r.label, c, raw.text, raw.tone);
                      return "html" in x && x.html ? <td key={c.key} dangerouslySetInnerHTML={{ __html: x.html }} /> : <td key={c.key}>{"cls" in x && x.cls ? <span className={x.cls}>{x.text}</span> : "warn" in x && x.warn ? <span style={{ color: "var(--gold)" }}>{x.text}</span> : x.text}</td>;
                    })}
                  </tr>
                ))
              ])}
            </tbody>
          </table>
        </div>
        <div className="legend"><span>{t("% Target: xanh từ 100%, đỏ dưới 50%.", "% Target: green from 100%, red below 50%.")}</span></div>
      </div>
    </>
  );
};
