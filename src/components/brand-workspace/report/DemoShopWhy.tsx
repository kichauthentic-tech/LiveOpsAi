import { isBigChange } from "../../../lib/report/changeThreshold";
import React, { useState } from "react";
import { BLOCK_KEYS, BLOCK_LABEL, controlNote, type YfbTouch, decodeEdits, encodeEdits, isInsightStale, shownBlocks, whyHeadline, type BlockKey, type InsightBlocks, type InsightEdits } from "../../../lib/report/pageInsights";
import { errorMessage } from "../../../lib/errorMessage";
import { METRIC } from "../../../lib/metricGlossary";
import type { ControlRow, ControlVerdict } from "../../../lib/report/deepAnalysis";
import { controlLabel, controlVerdict } from "../../../lib/report/deepAnalysis";
import type { DriverBreakdown } from "../../../lib/report/monthlyReportInsights";
import { DRIVER_LABEL } from "../../../lib/report/monthlyReportInsights";
import type { DayTypeFactorRow } from "../../../lib/report/brandReport";
import { DAY_TYPE_FACTORS } from "../../../lib/report/brandReport";
import { fmtFixed } from "../../../lib/format";
import { useDayNames } from "./theme";
import { type AttributionMonth } from "../../../lib/report/liveAttribution";
import { numLocale, byLang, t } from "../../../lib/displayLang";
import { PEAK_DAYS, type DayPart } from "../../../lib/report/dayPeaks";

import { W, fmtM, fmtP, heat, pill, stack100, tbl, waterfall, type Cell } from "./demoCharts";
import { featureOffText } from "../../../lib/featureOff";
import { useRegisterStaleInsight } from "./staleInsights";
import { leanBlocks, PartHead, useFlow } from "./flow";

// Hai trang "Toàn shop & đóng góp của livestream YFB" và "Phân tích nguyên nhân" dựng theo demo Report Tháng đã chốt
// (scratchpad/build/template.html, trang 3 và 4): cùng thứ tự khối, cùng class (demo.css, tiền tố .rt), số lấy từ dữ liệu app.

const Html: React.FC<{ html: string; className?: string; id?: string }> = ({ html, className, id }) => <div id={id} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
const Tbl: React.FC<{ html: string }> = ({ html }) => (
  <div className="tw">
    <table dangerouslySetInnerHTML={{ __html: html }} />
  </div>
);

export interface DemoKpi {
  label: string;
  value: string;
  note: string;
  color?: "red" | "green";
}
export const DemoHead: React.FC<{ no: string; title: string; headline: string; kpis: DemoKpi[] }> = ({ no, title, headline, kpis }) => {
  const { part } = useFlow();
  if (part !== undefined) return part ? <PartHead title={part} text={headline} /> : null;
  return (
  <>
    <div className="ph">
      <div className="pt">
        {no} · {title}
      </div>
      <h2>{headline}</h2>
    </div>
    <div className="kpis">
      {kpis.slice(0, 4).map((k, i) => (
        <div key={i} className="kpi">
          <div className="lab">{k.label}</div>
          <div className="val" style={k.color ? { color: `var(--${k.color})` } : undefined}>{k.value}</div>
          <div className="note">{k.note}</div>
        </div>
      ))}
    </div>
  </>
  );
};

const IC_CLASS: Record<BlockKey, string> = { observe: "o", cause: "r", impact: "i", advise: "a" };
/** Khối Insight đúng markup demo (.ins4 + .insbar). Lưu qua section_notes như PageInsight; ops sửa được, thêm "Nhận định riêng". */
export const DemoInsight: React.FC<{
  auto: InsightBlocks;
  note?: { text: string; savedAt: string };
  computedAt: string;
  canManage: boolean;
  onSave: (text: string | null) => Promise<void>;
  /** Tên trang — để câu chặn Phát hành nêu đúng trang có Insight sửa tay cũ. */
  label?: string;
}> = ({ auto: full, note, computedAt, canManage, onSave, label }) => {
  const { lean, part, insight: keep } = useFlow();
  const auto = lean ? leanBlocks(full) : full;
  const saved = decodeEdits(note?.text);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<BlockKey | "own", string>>({ observe: "", cause: "", impact: "", advise: "", own: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const shown = shownBlocks(auto, saved);
  const edited = Object.keys(saved).length > 0;
  const stale = canManage && isInsightStale(note, computedAt);
  useRegisterStaleInsight(stale, label);
  const save = async (text: string | null) => {
    setSaving(true);
    setMsg(null);
    try {
      await onSave(text);
      setEditing(false);
      setMsg(text == null ? "Đã khôi phục bản gốc" : "Đã lưu");
    } catch (e) {
      const m = errorMessage(e, "Lưu Insight thất bại");
      setMsg(/section_notes/.test(m) ? featureOffText("lưu ghi chú của mục") : m);
    } finally {
      setSaving(false);
    }
  };
  const toggle = () => {
    if (!editing) {
      setDraft({ observe: shown.observe, cause: shown.cause, impact: shown.impact, advise: shown.advise, own: shown.own });
      setMsg(null);
      setEditing(true);
      return;
    }
    const e: InsightEdits = {};
    for (const k of BLOCK_KEYS) if (draft[k].trim() && draft[k].trim() !== auto[k]) e[k] = draft[k];
    if (draft.own.trim()) e.own = draft.own;
    void save(encodeEdits(e));
  };
  const showOwn = editing || !!shown.own;
  // Phần đã gộp vào trang khác: chỉ hiện khi đội từng sửa tay, để không mất câu đã viết.
  if (part !== undefined && !keep && !edited) return null;
  // Bản gửi brand: trang không có khối nào (vd chưa có Target) thì không vẽ khung Insight trống.
  if (!canManage && !showOwn && BLOCK_KEYS.every((k) => !shown[k].trim() || shown[k].trim() === "—")) return null;
  return (
    <>
      <div className="insbar">
        <span>{t("Insight tổng hợp", "Key insights")}</span>
        <span className="st" aria-live="polite" style={!msg && stale ? { color: "var(--red)" } : undefined}>{msg ?? (stale ? "Số liệu đã cập nhật sau lần sửa — đọc lại cho khớp, chưa phát hành được" : "")}</span>
        <span className="sp" />
        {canManage && (
          <>
            <button type="button" onClick={toggle} disabled={saving}>{editing ? (saving ? "Đang lưu…" : "Xong") : "Sửa insight"}</button>
            {stale && !editing && note && <button type="button" onClick={() => void save(note.text)} disabled={saving}>Đã đọc lại, giữ bản sửa</button>}
            {edited && !editing && <button type="button" onClick={() => void save(null)} disabled={saving}>Khôi phục bản gốc</button>}
          </>
        )}
      </div>
      <div className={`ins4${editing ? " editing" : ""}`}>
        {/* Khối rỗng (vd Quan sát chỉ lặp lại tiêu đề trang, đã bỏ ở dropHeadline) hoặc "—" thì không vẽ — ops vẫn sửa được khi bấm Sửa. */}
        {BLOCK_KEYS.filter((k) => editing || (shown[k].trim() && shown[k].trim() !== "—")).map((k) => (
          <div key={k} className={`ic ${IC_CLASS[k]}`}>
            <h4>{BLOCK_LABEL[k]}</h4>
            {editing ? (
              <textarea className="rr" style={{ width: "100%", minHeight: 120 }} value={draft[k]} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
            ) : (
              <p>{shown[k]}</p>
            )}
          </div>
        ))}
        {showOwn && (
          <div className="ic own">
            <h4>{BLOCK_LABEL.own}</h4>
            {editing ? (
              <textarea className="rr" style={{ width: "100%", minHeight: 70 }} placeholder="Nhập nhận định của bạn cho trang này" value={draft.own} onChange={(e) => setDraft((d) => ({ ...d, own: e.target.value }))} />
            ) : (
              <p>{shown.own}</p>
            )}
          </div>
        )}
      </div>
    </>
  );
};

// ---------- tính số dùng chung ----------
const pctOf = (a: number | null | undefined, b: number | null | undefined) => (a != null && b != null && a > 0 ? (b / a - 1) * 100 : null);
const dd = (iso: string) => String(Number(iso.slice(8)));
const range = (start: string, end: string) => `${dd(start)}–${dd(end)}/${end.slice(5, 7)}`;
const rng = (start: string, end: string) => `${dd(end)}/${end.slice(5, 7)}`;
void rng;
const sgn = (v: number | null | undefined, d = 0) => (v == null ? "—" : fmtP(v, d));
/** Trục cầu không bắt đầu từ 0: đáy thấp hơn bước thấp nhất khoảng 0,7 biên độ, làm tròn 100M. */
function axis(from: number, steps: number[]) {
  const runs = [from];
  for (const s of steps) runs.push(runs[runs.length - 1] + s);
  const lo = Math.min(...runs), hi = Math.max(...runs), span = Math.max(hi - lo, 1e7);
  return { min: Math.floor((lo - 0.7 * span) / 1e8) * 1e8, max: Math.ceil((hi + 0.33 * span) / 1e7) * 1e7 };
}
const M = (v: number, forceSign = true) => (forceSign && v >= 0 ? "+" : "") + fmtM(v);

// ============ TRANG: Toàn shop & đóng góp của livestream YFB ============
export interface ShopMonthMix { liveLinked: number; affiliate: number; video: number; card: number | null; shopGmv: number }
export interface DemoShopProps {
  no: string;
  title: string;
  /** Brand tự live cùng tài khoản (0190): tách Seller LIVE thành livestream YFB + brand tự live (ô KPI, cơ cấu, cầu kênh); ẩn
   *  Direct/Indirect (số của mọi phiên trên tài khoản). Nhóm đối chứng giữ nguyên: phía livestream đã là phiên YFB, phía còn
   *  lại đã trừ cả Seller LIVE nên phiên brand tự live không nằm bên nào. */
  inhouseLive?: boolean;
  /** YFB chỉ nhận livestream (không Ads, không Affiliate) ⇒ các kênh còn lại là đối chứng sạch. */
  liveOnly?: boolean;
  /** Ngoài livestream, tháng này YFB có chạy Ads, có book creator không. */
  touch?: YfbTouch;
  control: ControlRow[];
  /** 4 tháng gần nhất (cũ → mới), cắt cùng số ngày; null = chưa có file Shop Analytics. */
  mixes: (ShopMonthMix | null)[];
  mixLabels: string[];
  /** Direct/Indirect Seller LIVE của 4 tháng (cùng thứ tự `mixes`); null = thiếu file hoặc bản chụp cũ. */
  attribution: (AttributionMonth | null)[];
  /** LIVE GMV YFB của 4 tháng ở cùng kỳ cắt với mixes. */
  yfbGmv: number[];
  shopCur: { gmv: number } | null;
  shopPrev: { gmv: number } | null;
  window: { prevStart: string; prevEnd: string; curStart: string; curEnd: string };
  fallbackHeadline: string;
  insight: React.ReactNode;
}
const VERDICT: Record<ControlVerdict, [string, string]> = byLang(() => ({
  agency_better: [t("tốt hơn các kênh còn lại", "better than other channels"), "g"],
  ops: [t("kém hơn các kênh còn lại", "worse than other channels"), "r"],
  market: [t("tương đương các kênh còn lại", "in line with other channels"), "m"]
}));
const chgPct = (v: number) => ({ t: fmtP(v), c: !isBigChange(v) ? "nt" : v > 0 ? "up" : "dn" });
export const DemoShopPage: React.FC<DemoShopProps> = ({ no, title, control, mixes, mixLabels, attribution, yfbGmv, shopCur, shopPrev, window: w, inhouseLive = false, liveOnly = false, touch, fallbackHeadline, insight }) => {
  const { lean } = useFlow();
  const rows = (["daily", "camp", "all"] as const).map((k) => control.find((r) => r.key === k)).filter((r): r is ControlRow => !!r);
  const all = control.find((r) => r.key === "all");
  const curLbl = range(w.curStart, w.curEnd), prevLbl = range(w.prevStart, w.prevEnd);
  const shareCur = all && shopCur && shopCur.gmv > 0 ? (all.liveCur / shopCur.gmv) * 100 : null;
  const sharePrev = all && shopPrev && shopPrev.gmv > 0 ? (all.livePrev / shopPrev.gmv) * 100 : null;
  // Brand tự live = Seller LIVE của tài khoản shop ngoài các phiên YFB (cùng cửa sổ ngày với nhóm đối chứng).
  const own = all ? [Math.max(0, all.shopLivePrev - all.livePrev), Math.max(0, all.shopLiveCur - all.liveCur)] as const : null;
  const ownChg = own ? pctOf(own[0], own[1]) : null;
  const kpis: DemoKpi[] = [
    // 29/11 (gộp trùng): bỏ ô Total GMV — cùng số và cùng % so tháng trước đã ở ô đầu trang Tổng quan.
    { label: t("Tỷ trọng livestream YFB", "YFB livestream share"), value: shareCur != null ? fmtP(shareCur, 1, false) : "—", note: sharePrev != null && shareCur != null ? `${prevLbl}: ${fmtP(sharePrev, 1, false)} (${shareCur - sharePrev < 0 ? "−" : "+"}${fmtFixed(Math.abs(shareCur - sharePrev), 1)} ${t("điểm", "pts")})` : "" },
    // Audit 27/11: bỏ ô "Lượt truy cập shop" và ô "Affiliate LIVE" — cùng số đã có ở bảng so sánh và cầu kênh ngay dưới.
    ...(inhouseLive
      ? [{ label: t("Brand tự live (Seller LIVE ngoài phiên YFB)", "Brand in-house live (Seller LIVE outside YFB sessions)"), value: own ? fmtM(own[1]) : "—", note: own ? `${prevLbl}: ${fmtM(own[0])}${ownChg != null ? ` (${fmtP(ownChg)})` : ""}` : "" }]
      : [])
  ];
  const headline = rows.length
    ? rows
        .filter((r) => r.key !== "all" && r.liveChg != null && r.restChg != null)
        .map((r) => t(`${controlLabel(r.key)}: livestream YFB ${fmtP(r.liveChg!)}, các kênh còn lại ${fmtP(r.restChg!)}`, `${controlLabel(r.key)}: YFB livestream ${fmtP(r.liveChg!)}, other channels ${fmtP(r.restChg!)}`))
        .join(". ") || fallbackHeadline
    : fallbackHeadline;

  // Audit 27/11: bỏ biểu đồ "Tăng trưởng GMV…" — in đúng 9 con số của bảng "So sánh livestream YFB với các kênh còn lại".
  // cơ cấu
  // Brand tự live: Seller LIVE tách thành livestream YFB + brand tự live (tháng thiếu số phiên YFB thì giữ một khối).
  // 03/12: luôn tách khối Seller LIVE thành phần YFB + phần còn lại — trước đây brand không bật "tự live" chỉ thấy một khối
  // "Seller LIVE" (gồm cả phiên YFB) nên không đọc được livestream YFB chiếm bao nhiêu % Total GMV (khớp ô Tỷ trọng ở trên).
  const split = (c: ShopMonthMix, i: number) => (yfbGmv[i] != null ? [Math.min(yfbGmv[i]!, c.liveLinked), Math.max(0, c.liveLinked - yfbGmv[i]!)] : [c.liveLinked, 0]);
  const mixCols = mixes.map((c, i) => (c ? { l: mixLabels[i], v: [...split(c, i), c.affiliate, c.video, c.card ?? 0] } : null)).filter((x): x is NonNullable<typeof x> => !!x);
  const segs = [
    { name: t("Livestream YFB", "YFB livestream"), color: "#e0b43c" },
    { name: inhouseLive ? t("Brand tự live", "Brand in-house live") : t("Seller LIVE khác", "Other Seller LIVE"), color: "#a8822a" },
    { name: "Affiliate LIVE", color: "#d95926" }, { name: "Video", color: "#199e70" }, { name: "Product card", color: "#3987e5" }
  ];
  const mixHtml = mixCols.length ? stack100(mixCols, segs, { h: 260 }) : "";

  // bảng so sánh
  const mktHead = [t("Loại ngày", "Day type"), t("Livestream YFB", "YFB livestream"), t("Các kênh còn lại", "Other channels"), t("Lượt truy cập shop", "Shop visits"), t("CVR shop", "Shop CVR"), t("Đánh giá", "Assessment")];
  const mktRows = rows.map((r) => {
    const v = controlVerdict(r);
    const [verdict, k] = v ? VERDICT[v] : [t("chưa đủ số liệu", "not enough data"), "m"];
    return [
      `${controlLabel(r.key)} · ${r.days} ${t("ngày", "days")}`,
      r.liveChg != null ? chgPct(r.liveChg) : "—",
      r.restChg != null ? chgPct(r.restChg) : "—",
      r.visitorsChg != null ? chgPct(r.visitorsChg) : "—",
      r.cvrPrev != null && r.cvrCur != null ? `${fmtP(r.cvrPrev, 2, false)} → ${fmtP(r.cvrCur, 2, false)}` : "—",
      W(pill(verdict, k))
    ];
  });

  // Direct vs Indirect: brand đọc tỷ trọng Indirect cao thành "live không chốt được đơn". Chỉ liệt kê số, không kết luận.
  // Chênh so tháng liền trước tô màu từ 5 điểm trở lên (ngưỡng chọn tay, chưa backtest; loại ngày chỉ ~3 ngày nên dưới mức này gần như là nhiễu).
  const shift = (cur: AttributionMonth | null | undefined, before: AttributionMonth | null | undefined): Cell => {
    if (!cur || !before) return "—";
    const d = cur.indirectPct - before.indirectPct;
    return { t: `${d < 0 ? "−" : "+"}${fmtFixed(Math.abs(d), 1)} ${t("điểm", "pts")}`, c: Math.abs(d) < 5 ? "nt" : d > 0 ? "dn" : "up" };
  };
  const attrHead = [t("Tháng", "Month"), "Direct GMV", "Indirect GMV", "Attributed GMV", "Indirect %", t("So với tháng trước", "vs last month")];
  const attrRows = attribution.map((x, i) => [
    mixLabels[i],
    x ? fmtM(x.direct) : "—",
    x ? fmtM(x.indirect) : "—",
    x ? fmtM(x.attributed) : "—",
    x ? fmtP(x.indirectPct, 1, false) : "—",
    i > 0 ? shift(x, attribution[i - 1]) : "—"
  ]);
  return (
    <>
      <DemoHead no={no} title={title} headline={headline} kpis={kpis} />
      {!lean && <>
        <div className="pn">
          <div className="pnh">{t("Cơ cấu Total GMV theo kênh", "Total GMV mix by channel")}</div>
          <div className="pns">
            {t("Tỷ trọng", "Share")}, {/^1–\d+\//.test(mixLabels[3] ?? "") ? `${mixLabels[3].replace(/\/\d+$/, "")} ${t("mỗi tháng", "of each month")}` : t("cả tháng", "full month")}.{" "}
            {inhouseLive ? t("Seller LIVE của tài khoản shop tách thành phiên YFB và phiên brand tự live.", "The shop account's Seller LIVE is split into YFB sessions and brand in-house sessions.") : t("Seller LIVE của tài khoản shop tách thành phiên YFB và phần còn lại (Seller LIVE khác).", "The shop account's Seller LIVE is split into YFB sessions and the rest (other Seller LIVE).")}
          </div>
          <Html html={mixHtml} />
          <div className="legend">{segs.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
        </div>
      {inhouseLive ? null : attribution.some(Boolean) ? (
        <div className="pn">
          <div className="pnh">{t("Direct GMV và Indirect GMV qua các tháng", "Direct GMV and Indirect GMV by month")}</div>
          <details className="pns">
            <summary style={{ cursor: "pointer", width: "fit-content" }}>{t("Cách đọc bảng (bấm để mở)", "How to read this table (click to expand)")}</summary>
            {t("Direct = đơn chốt ngay trong phiên; Indirect = đơn phát sinh sau đó từ người đã xem phiên. Tính trên mọi phiên của tài khoản shop, cùng số ngày mỗi tháng. Tô màu khi Indirect thay đổi từ 5 điểm trở lên so với tháng trước.", "Direct = orders placed during the session; Indirect = later orders from people who watched. Covers every session on the shop account, same days each month. Highlighted when Indirect moves 5 pts or more vs last month.")}
          </details>
          <Tbl html={tbl(attrHead, attrRows)} />
        </div>
      ) : (
        <div className="pn">
          <div className="pnh">{t("Direct GMV và Indirect GMV qua các tháng", "Direct GMV and Indirect GMV by month")}</div>
          <div className="pns">{t("Chưa có số liệu: thiếu file Shop Analytics hoặc bản số liệu đã chốt chưa có cột Direct/Indirect. Bấm Cập nhật số liệu để tải lại.", "No data yet: the Shop Analytics file is missing or the data snapshot predates the Direct/Indirect columns.")}</div>
        </div>
      )}
      </>}
      <div className="pn">
        <div className="pnh">{t("So sánh livestream YFB với các kênh còn lại", "YFB livestream vs other channels")}</div>
        <div className="pns" style={{ marginBottom: 4 }}>{curLbl} {t("so với", "vs")} {prevLbl}.</div>
        <details className="pns">
          <summary style={{ cursor: "pointer", width: "fit-content" }}>{t("Cách đọc bảng (bấm để mở)", "How to read this table (click to expand)")}</summary>
          {liveOnly
            ? t("Các kênh còn lại (Affiliate LIVE, Video, Product card) là nhóm đối chứng: YFB chỉ vận hành livestream, không tác động các kênh này.", "The other channels (Affiliate LIVE, Video, Product card) are the control group: YFB runs livestream only and does not influence them.")
            : controlNote(touch)}
          {inhouseLive ? t(" Phiên brand tự live không tính vào nhóm nào.", " Brand in-house live sessions are counted on neither side.") : ""}{" "}
          {t("Chênh lệch từ 10 điểm phần trăm trở lên mới xem là khác xu hướng chung của shop (15 điểm khi nhóm 4–6 ngày, 20 điểm khi dưới 4 ngày).", "Only a gap of 10 percentage points or more counts as differing from the shop's overall trend (15 pts for groups of 4–6 days, 20 pts under 4 days).")}
        </details>
        <Tbl html={tbl(mktHead, mktRows, [5])} />
      </div>
      {insight}
    </>
  );
};

// ============ TRANG: Phân tích nguyên nhân ============
export interface WhyStats { gmvPerHour: number | null; viewsPerHour: number | null; err: number | null; ctor: number | null }
export interface FunnelStageLite { label: string; prev: number; cur: number }
export interface DemoWhyProps {
  no: string;
  title: string;
  fallbackHeadline: string;
  windowLabel: string;
  prevShort: string;
  stats: { prev: WhyStats; cur: WhyStats };
  drivers: DriverBreakdown | null;
  driverLabels: { from: string; to: string };
  funnel: { impressions: FunnelStageLite; views: FunnelStageLite; productImpressions: FunnelStageLite; productClicks: FunnelStageLite; orders: FunnelStageLite } | null;
  dayRows: DayTypeFactorRow[];
  /** Hai dòng con của Daily (3 ngày cao nhất, các ngày còn lại); rỗng = không cần tách. */
  peakRows?: DayTypeFactorRow[];
  /** Khối đứng trước Insight. */
  extra?: React.ReactNode;
  insight: React.ReactNode;
}
const nf = (v: number) => Math.round(v).toLocaleString(numLocale());
const pct1 = (v: number) => fmtP(v, 2, false);
const FACTOR_ORDER = DAY_TYPE_FACTORS;

type DayRow = { part?: DayPart; sessionsPrev: number; sessionsCur: number; significant: boolean; few: boolean };
/** Hai dòng con đứng ngay dưới Daily. */
export const withPeaks = <R extends DayRow & { key: string }>(rows: R[], peaks: R[]): R[] => rows.flatMap((r) => (r.key === "daily" ? [r, ...peaks] : [r]));
const PART_NAME: Record<DayPart, string> = byLang(() => ({ peak: t(`${PEAK_DAYS} ngày cao nhất`, `${PEAK_DAYS} best days`), rest: t("Các ngày còn lại", "All other days") }));
/** Một dòng của bảng loại ngày, chung hai sàn: tên, % đổi từng yếu tố, đánh giá. Nhóm ít đơn thì hiện số, không tô. */
export function factorCells(r: DayRow, name: string, changes: (number | null | undefined)[], gph: number | null | undefined): Cell[] {
  const none = r.sessionsPrev === 0 || r.sessionsCur === 0;
  const [verdict, k] = none ? [t("chưa đủ phiên", "not enough sessions"), "m"]
    : r.few ? [t("ít đơn, chưa kết luận", "few orders, no conclusion"), "m"]
    : r.significant ? [(gph ?? 0) < 0 ? t("giảm ≥ 10%", "down 10% or more") : t("tăng ≥ 10%", "up 10% or more"), (gph ?? 0) < 0 ? "r" : "g"]
    : [t("thay đổi dưới 10%", "changed under 10%"), "m"];
  return [
    `${r.part ? `<span style="padding-left:16px">${PART_NAME[r.part]}</span>` : name}<br><span class="nt" style="font-size:11px${r.part ? ";padding-left:16px" : ""}">${r.sessionsPrev} → ${r.sessionsCur} ${t("phiên", "sessions")}</span>`,
    ...changes.map((v, i): Cell => (v == null ? "—" : { t: fmtP(v), c: "hm", s: r.few || !isBigChange(v) ? "" : i === 0 ? heat(v, 30) : heat(v, 30) + ";box-shadow:inset 0 0 0 1.5px var(--cream);font-weight:800" })),
    W(pill(verdict, k))
  ];
}
/** Tiêu đề trang khi Daily dồn vào vài ngày: mức đổi cả tháng, rồi mức đổi sau khi bỏ các ngày đó. */
export const peakHeadline = (rows: Parameters<typeof peakNote>[0], metric: string, change: number | null | undefined): string | null => {
  const v = rows.find((r) => r.part === "rest" && r.significant)?.change.gmvPerHour;
  if (v == null || change == null) return null;
  return t(`${metric} cả tháng ${fmtP(change, 0)}. Riêng ngày Daily, không tính ${PEAK_DAYS} ngày cao nhất mỗi tháng, ${v < 0 ? "giảm" : "tăng"} ${fmtP(Math.abs(v), 0, false)}`, `${metric} ${fmtP(change, 0)}. Without each month's ${PEAK_DAYS} best days, Daily ${v < 0 ? "fell" : "rose"} ${fmtP(Math.abs(v), 0, false)}`);
};
/** Câu đọc khi Daily dồn vào vài ngày. */
export function peakNote(rows: (DayRow & { change: { gmvPerHour?: number | null } })[], metric: string): string | null {
  const rest = rows.find((r) => r.part === "rest"), v = rest?.change.gmvPerHour;
  if (!rest || v == null || rest.few) return null;
  const how = v < 0 ? t(`giảm ${fmtP(Math.abs(v), 0, false)}`, `fell ${fmtP(Math.abs(v), 0, false)}`) : t(`tăng ${fmtP(v, 0, false)}`, `rose ${fmtP(v, 0, false)}`);
  return t(`Doanh số Daily tập trung vào vài ngày. Bỏ ${PEAK_DAYS} ngày cao nhất của mỗi tháng, ${metric} Daily ${how}.`, `Daily sales are concentrated in a few days. Without the ${PEAK_DAYS} best days of each month, Daily ${metric} ${how}.`);
}

const FunnelPanel: React.FC<{ funnel: NonNullable<DemoWhyProps["funnel"]>; prevShort: string }> = ({ funnel, prevShort }) => {
  const { impressions: im, views: vw, productImpressions: pi, productClicks: pc, orders: od } = funnel;
  const chg = (p: number, c: number) => (p > 0 ? (c / p - 1) * 100 : null);
  const rate = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
  const sig = isBigChange;
  const ratio = [
    { n: METRIC.err, d: "Views ÷ LIVE impressions", p: rate(vw.prev, im.prev), c: rate(vw.cur, im.cur) },
    { n: METRIC.liveCtr, d: "Product clicks ÷ Views", p: rate(pc.prev, vw.prev), c: rate(pc.cur, vw.cur) },
    { n: METRIC.ctor, d: "Orders ÷ Product clicks", p: rate(od.prev, pc.prev), c: rate(od.cur, pc.cur) }
  ].map((r) => ({ ...r, chg: r.p != null && r.c != null && r.p > 0 ? (r.c / r.p - 1) * 100 : null }));
  const stages = [im, vw, pc, od];
  const ratioFor = [ratio[0], ratio[1], ratio[2]];
  const chgCls = (v: number | null, neutral: boolean) => (v == null || neutral || !sig(v) ? "nt" : v > 0 ? "up" : "dn");
  const productCtrChg = rate(pc.prev, pi.prev) && rate(pc.cur, pi.cur) ? ((rate(pc.cur, pi.cur) as number) / (rate(pc.prev, pi.prev) as number) - 1) * 100 : null;
  // 27/11: bỏ kiểu xem "Chỉ số hoá (tháng trước = 100)" theo yêu cầu user — chỉ còn chuỗi chuyển đổi.
  // 29/11 (gộp trùng): bỏ bảng "Tỷ lệ" dưới phễu — ERR và CTOR đã ở mũi tên phễu; chỉ Product CTR (nhánh Product impressions,
  // không nằm trên chuỗi) còn lại thành một dòng.
  const pCtrPrev = rate(pc.prev, pi.prev), pCtrCur = rate(pc.cur, pi.cur);
  return (
    <div className="pn">
      <div className="pnh">{t("Phễu LIVE", "LIVE funnel")}</div>
      <div className="pns">{t("Chuỗi chuyển đổi: số tuyệt đối của từng bậc và tỷ lệ giữa các bậc, so với tháng trước.", "Conversion chain: absolute numbers per step and the rates between steps, vs last month.")}</div>
        <div className="pipe" style={{ display: "flex" }}>
          {stages.map((s, i) => {
            const c = chg(s.prev, s.cur);
            const r = ratioFor[i];
            const rs = r ? sig(r.chg) : false;
            return (
              <React.Fragment key={s.label}>
                <div className="stg">
                  <div className="n">{s.label}</div>
                  <div className="v">{nf(s.cur)}</div>
                  <div className="p">{prevShort}: {nf(s.prev)}</div>
                  <div className={i === 0 && c != null && c > 0 && sig(c) ? "up" : "nt"} style={{ marginTop: 6, fontSize: 12 }}>{sgn(c)}</div>
                </div>
                {r && (
                  <div className={`arw${rs ? " sig" : ""}`}>
                    <div className="n" style={{ fontWeight: 700 }}>{r.n}</div>
                    <div className="rt">{fmtP(r.c ?? 0, i === 1 ? 1 : 2, false)}</div>
                    <div className="ar">→</div>
                    <div>{prevShort}: {fmtP(r.p ?? 0, i === 1 ? 1 : 2, false)}</div>
                    <div className={chgCls(r.chg, false)} style={{ fontWeight: 700 }}>{sgn(r.chg)}</div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      {pCtrCur != null && (
        <p className="pns" style={{ marginTop: 10 }}>
          Product CTR (Product clicks ÷ Product impressions): <b>{pct1(pCtrCur)}</b> · {prevShort}: {pct1(pCtrPrev ?? 0)}{" "}
          <span className={chgCls(productCtrChg, false)} style={{ fontWeight: 700 }}>{sgn(productCtrChg)}</span>
        </p>
      )}
    </div>
  );
};

export const DayTypeFactorPanel: React.FC<Pick<DemoWhyProps, "dayRows" | "peakRows">> = ({ dayRows, peakRows = [] }) => {
  const DAY = useDayNames();
  if (!dayRows.length) return null;
  const dayHtml = tbl(
    [t("Loại ngày", "Day type"), METRIC.liveHours, METRIC.viewsPerHour, METRIC.liveCtr, METRIC.ctor, METRIC.aov, METRIC.gmvPerHour, t("Đánh giá", "Assessment")],
    withPeaks(dayRows, peakRows).map((r) => factorCells(r, DAY[r.key], FACTOR_ORDER.map((f) => r.change[f]), r.change.gmvPerHour)),
    [7]
  );
  return (
    <div className="pn">
      <div className="pnh">{t("Thay đổi các yếu tố theo loại ngày", "Factor changes by day type")}</div>
      <div className="pns">{t("% thay đổi tháng này so với tháng trước; mỗi loại ngày so với chính nó theo lịch Campaign. Chỉ tô ô thay đổi từ 10% trở lên.", "% change this month vs last month; each day type compared with itself per the Campaign calendar. Only changes of 10% or more are coloured.")}</div>
      {peakNote(peakRows, METRIC.gmvPerHour) && <p className="pns"><b>{peakNote(peakRows, METRIC.gmvPerHour)}</b></p>}
      <Tbl html={dayHtml} />
      <div className="legend"><span>{t(`Màu xanh: tăng · màu đỏ: giảm. ${METRIC.liveHours} do lịch quyết định nên đọc kèm số giờ, không coi là tốt hay xấu.`, `Green: up · red: down. ${METRIC.liveHours} are set by the schedule, so read it alongside the hours, not as good or bad.`)}</span></div>
    </div>
  );
};

export const DemoWhyPage: React.FC<DemoWhyProps & { hideDayRows?: boolean }> = ({ no, title, fallbackHeadline, windowLabel, prevShort, stats, drivers, driverLabels, funnel, dayRows, peakRows = [], hideDayRows = false, extra, insight }) => {
  const DAY = useDayNames();
  const { lean } = useFlow();
  const c = (p: number | null, q: number | null) => pctOf(p, q);
  const gph = c(stats.prev.gmvPerHour, stats.cur.gmvPerHour), vph = c(stats.prev.viewsPerHour, stats.cur.viewsPerHour), err = c(stats.prev.err, stats.cur.err), ctor = c(stats.prev.ctor, stats.cur.ctor);
  const col = (v: number | null): "red" | "green" | undefined => (v == null || !isBigChange(v) ? undefined : v < 0 ? "red" : "green");
  const kpis: DemoKpi[] = [
    { label: METRIC.gmvPerHour, value: stats.cur.gmvPerHour != null ? fmtM(stats.cur.gmvPerHour) : "—", note: `${sgn(gph)} ${t("so với", "vs")} ${prevShort}`, color: col(gph) },
    { label: METRIC.viewsPerHour, value: stats.cur.viewsPerHour != null ? nf(stats.cur.viewsPerHour) : "—", note: `${sgn(vph)} ${t("so với", "vs")} ${prevShort}`, color: col(vph) },
    { label: METRIC.err, value: stats.cur.err != null ? pct1(stats.cur.err) : "—", note: `${sgn(err)} ${t("so với", "vs")} ${prevShort}`, color: col(err) },
    { label: METRIC.ctor, value: stats.cur.ctor != null ? pct1(stats.cur.ctor) : "—", note: `${sgn(ctor)} ${t("so với", "vs")} ${stats.prev.ctor != null ? pct1(stats.prev.ctor) : "—"}`, color: col(ctor) }
  ];
  const gphChange = stats.prev.gmvPerHour && stats.cur.gmvPerHour != null ? (stats.cur.gmvPerHour / stats.prev.gmvPerHour - 1) * 100 : null;
  const headline =
    (drivers &&
      whyHeadline({
        metric: METRIC.gmvPerHour,
        gmvPerHourChange: gph,
        parts: drivers.parts.map((x) => ({ key: x.key, label: DRIVER_LABEL[x.key], value: x.value, change: x.change })),
        days: dayRows.filter((r) => r.significant && r.change.gmvPerHour != null).map((r) => ({ label: DAY[r.key], change: r.change.gmvPerHour! }))
      })) ||
    fallbackHeadline;

  let bridge = "";
  if (drivers) {
    const steps = drivers.parts.map((p) => p.value);
    const ax = axis(drivers.from, steps);
    bridge = waterfall(
      [
        { l: driverLabels.from, v: drivers.from, t: "total", txt: fmtM(drivers.from) },
        ...drivers.parts.map((p) => ({ l: DRIVER_LABEL[p.key], v: p.value, t: "delta", txt: M(p.value) })),
        { l: driverLabels.to, v: drivers.to, t: "total", txt: fmtM(drivers.to) }
      ],
      { min: ax.min, max: ax.max, h: 290, pct: true }
    );
  }

  return (
    <>
      <DemoHead no={no} title={title} headline={peakHeadline(peakRows, METRIC.gmvPerHour, gphChange) ?? headline} kpis={kpis} />
      <div className="stk">
        <div className="pn">
          <div className="pnh">{t("Đóng góp của từng yếu tố vào thay đổi LIVE GMV", "Each factor's contribution to the LIVE GMV change")}</div>
          <div className="pns">GMV = {METRIC.liveHours} × {METRIC.viewsPerHour} × {METRIC.liveCtr} × {METRIC.ctor} × {METRIC.aov} · {windowLabel} · {t("5 phần cộng đúng mức thay đổi.", "the 5 parts add up exactly to the change.")}</div>
          {bridge ? <Html html={bridge} /> : <p className="pns">{t("Chưa đủ số liệu của cả 2 kỳ (Giờ live, Views, Product clicks, Orders) để tách nguyên nhân.", "Not enough data in both periods (live hours, Views, Product clicks, Orders) to separate causes.")}</p>}
        </div>
        {!lean && funnel && <FunnelPanel funnel={funnel} prevShort={prevShort} />}
      </div>
      {!hideDayRows && <DayTypeFactorPanel dayRows={dayRows} peakRows={peakRows} />}
      {extra}
      {insight}
    </>
  );
};
