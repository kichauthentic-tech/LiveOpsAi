import React, { useState } from "react";
import { fmtInt } from "./format";
import { fmtVndShort } from "../../../lib/format";
import { errorMessage } from "../../../lib/errorMessage";
import { t } from "../../../lib/displayLang";
import { DemoHead, DemoLegend, DemoPage, DemoPanel, DemoTable, Html } from "./DemoBlocks";
import { esc, fmtP, hbars, tbl, type TableRow } from "./demoCharts";
import { useRegisterStaleInsight } from "./staleInsights";
import { avgLabel, changeCellTone, changeText, type CompareCells } from "../../../lib/report/monthCompare";
import { MAX_HIGHLIGHTS, decodeHighlights, encodeHighlights, type Highlights } from "../../../lib/report/brandHighlights";
import type { PromotionRow } from "../../../lib/dataraw/monthlyProductSlice";
import { PROMO_KIND_LABEL, promoKind, promoRate } from "../../../lib/report/promoGroups";

// Các trang riêng của mẫu report gọn và màn Phân tích (lib/report/reportLayout.ts). Dùng lại khối + hình của report đang có
// (bảng tbl, thanh ngang hbars) — chung hai sàn, chỉ nhận số đã tính sẵn.

// ---------- Bảng so tháng ----------
export const CompareTable: React.FC<{ cells: CompareCells[]; monthLabels: string[] }> = ({ cells, monthLabels }) => {
  // Cột tháng nào không có số ở mọi dòng thì bỏ (brand chưa được xem tháng đó, hoặc chưa tải file).
  const cols = monthLabels.map((label, i) => ({ label, i })).filter(({ i }) => cells.some((c) => c.row.values[i] != null));
  const withPrev = cells.some((c) => c.vsPrev != null);
  const withAvg = cells.some((c) => c.avg != null);
  const change = (c: CompareCells, against: "prev" | "avg") => {
    const text = changeText(c, against);
    return text == null ? "—" : { t: text, c: changeCellTone(against === "prev" ? c.vsPrev : c.vsAvg, c.row.goodWhenUp) };
  };
  const rows: TableRow[] = cells.map((c) => [
    `<b>${esc(c.row.label)}</b>`,
    ...cols.map(({ i }) => (c.row.values[i] == null ? "—" : c.row.fmt(c.row.values[i]!))),
    ...(withPrev ? [change(c, "prev")] : []),
    ...(withAvg ? [change(c, "avg")] : [])
  ]);
  return (
    <DemoTable
      html={tbl(
        [t("Chỉ số", "Metric"), ...cols.map((c) => c.label), ...(withPrev ? [t("So tháng trước", "vs last month")] : []), ...(withAvg ? [t("So trung bình", "vs average")] : [])],
        rows
      )}
    />
  );
};

export const CompareLegend: React.FC<{ cells: CompareCells[] }> = ({ cells }) => !cells.some((c) => c.vsPrev != null || c.vsAvg != null) ? null : (
  <DemoLegend>
    <span>
      {t("Tô màu khi đổi từ 10%: xanh tốt lên, đỏ xấu đi.", "Coloured from a 10% change: green better, red worse.")}
      {cells.some((c) => c.avg != null) ? ` ${t("So trung bình", "Average")} = ${avgLabel(cells).toLowerCase()}.` : ""}
    </span>
  </DemoLegend>
);

export interface CompareBar { label: string; value: number; mark: number | null; text: string }

/** Một trang so tháng: tiêu đề kết luận, một biểu đồ thanh (tuỳ chọn), một bảng. */
export const ComparePage: React.FC<{
  no: string;
  title: string;
  headline: string | null;
  tableTitle: string;
  sub: string;
  cells: CompareCells[];
  monthLabels: string[];
  bars?: { title: string; sub: string; rows: CompareBar[] };
  children?: React.ReactNode;
}> = ({ no, title, headline, tableTitle, sub, cells, monthLabels, bars, children }) => (
  <DemoPage>
    <DemoHead no={no} title={title} headline={headline ?? title} />
    {bars && bars.rows.length > 0 && (
      <DemoPanel title={bars.title} sub={bars.sub}>
        <Html className="hb" html={hbars(bars.rows.map((r) => ({ name: r.label, value: r.value, mark: r.mark, text: r.text })))} />
      </DemoPanel>
    )}
    {cells.length > 0 && (
      <DemoPanel title={tableTitle} sub={sub}>
        <CompareTable cells={cells} monthLabels={monthLabels} />
        <CompareLegend cells={cells} />
      </DemoPanel>
    )}
    {children}
  </DemoPage>
);

// ---------- Khuyến mãi: chỉ trình số ----------
export const PromoNumbersPanel: React.FC<{ items: PromotionRow[] }> = ({ items }) => {
  const rows = [...items].filter((p) => p.gmv > 0 || (p.discount ?? 0) > 0).sort((a, b) => b.gmv - a.gmv).slice(0, 8);
  if (!rows.length) return null;
  return (
    <DemoPanel
      title={t("Chương trình khuyến mãi lớn nhất", "Largest promotions")}
      sub={t("Xếp theo GMV. Một đơn có thể nằm ở nhiều chương trình nên không cộng các dòng.", "Ranked by GMV. One order can sit in several promotions, so rows do not add up.")}
    >
      <DemoTable
        html={tbl(
          [t("Chương trình", "Promotion"), t("Loại", "Type"), "GMV", "Orders", t("Tiền giảm", "Discount"), t("Mức giảm", "Discount rate")],
          rows.map((p) => {
            const r = promoRate(p);
            return [
              { t: esc(p.name), c: "w" },
              PROMO_KIND_LABEL[promoKind(p)],
              fmtVndShort(p.gmv),
              fmtInt(p.orders),
              (p.discount ?? 0) > 0 ? fmtVndShort(p.discount!) : "—",
              r != null ? fmtP(r, 0, false) : "—"
            ];
          })
        )}
      />
    </DemoPanel>
  );
};

// ---------- Nổi bật và vấn đề ----------
const cellStyle: React.CSSProperties = { width: "100%", background: "var(--panel2)", border: "1px solid var(--line)", borderRadius: 8, padding: "6px 8px", color: "var(--cream)", fontSize: 13 };
const linkStyle: React.CSSProperties = { minHeight: 24, fontWeight: 700, textDecoration: "underline", color: "var(--gold)" };

export const HighlightsPage: React.FC<{
  no: string;
  title: string;
  auto: Highlights;
  note?: { text: string; savedAt: string };
  computedAt: string;
  canManage: boolean;
  onSave: (text: string | null) => Promise<void>;
}> = ({ no, title, auto, note, computedAt, canManage, onSave }) => {
  const saved = decodeHighlights(note?.text);
  const shown = saved ?? auto;
  // Bản sửa tay cũ hơn số liệu đang chốt ⇒ chặn Phát hành / tải file như mọi khung Insight sửa tay.
  const stale = canManage && !!saved && !!note && Date.parse(note.savedAt) < Date.parse(computedAt);
  useRegisterStaleInsight(stale, title);
  const [draft, setDraft] = useState<Highlights | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (text: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(text);
      setDraft(null);
    } catch (e) {
      setError(errorMessage(e, "Lưu thất bại"));
    } finally {
      setSaving(false);
    }
  };
  const startEdit = () =>
    setDraft({
      good: Array.from({ length: MAX_HIGHLIGHTS }, (_, i) => shown.good[i] ?? { text: "" }),
      bad: Array.from({ length: MAX_HIGHLIGHTS }, (_, i) => shown.bad[i] ?? { text: "", fix: "", owner: "YFB" })
    });
  const setGood = (i: number, text: string) => setDraft((d) => d && { ...d, good: d.good.map((g, k) => (k === i ? { text } : g)) });
  const setBad = (i: number, patch: Partial<Highlights["bad"][number]>) => setDraft((d) => d && { ...d, bad: d.bad.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
  const headline = shown.bad[0]?.text ?? shown.good[0]?.text ?? t("Không có thay đổi từ 10% trong tháng.", "No change of 10% or more this month.");
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      {canManage && (
        <div data-export-hide style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", fontSize: 12, marginBottom: 10, color: "var(--muted)" }}>
          <span style={stale ? { color: "var(--red)" } : undefined}>
            {stale ? "Số liệu đã cập nhật sau lần sửa, đọc lại cho khớp." : saved ? "OPS đã sửa." : "App tự viết từ số liệu của report."}
          </span>
          {draft ? (
            <>
              <button type="button" style={linkStyle} disabled={saving} onClick={() => void save(encodeHighlights(draft))}>{saving ? "Đang lưu…" : "Lưu"}</button>
              <button type="button" style={{ ...linkStyle, color: "var(--muted)" }} disabled={saving} onClick={() => setDraft(null)}>Huỷ</button>
            </>
          ) : (
            <>
              <button type="button" style={linkStyle} onClick={startEdit}>Sửa</button>
              {stale && note && <button type="button" style={linkStyle} disabled={saving} onClick={() => void save(note.text)}>Đã đọc lại, giữ bản sửa</button>}
              {saved && <button type="button" style={linkStyle} disabled={saving} onClick={() => void save(null)}>Dùng lại bản tự viết</button>}
            </>
          )}
          {error && <span style={{ color: "var(--red)" }}>{error}</span>}
        </div>
      )}
      {draft ? (
        <>
          <DemoPanel title="Điểm tốt">
            {draft.good.map((g, i) => (
              <input key={i} aria-label={`Điểm tốt ${i + 1}`} style={{ ...cellStyle, marginBottom: 8 }} value={g.text} onChange={(e) => setGood(i, e.target.value)} />
            ))}
          </DemoPanel>
          <DemoPanel title="Vấn đề, cách khắc phục, ai làm">
            {draft.bad.map((b, i) => (
              <div key={i} style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                <input aria-label={`Vấn đề ${i + 1}`} placeholder="Vấn đề" style={cellStyle} value={b.text} onChange={(e) => setBad(i, { text: e.target.value })} />
                <input aria-label={`Cách khắc phục ${i + 1}`} placeholder="Cách khắc phục" style={cellStyle} value={b.fix} onChange={(e) => setBad(i, { fix: e.target.value })} />
                <input aria-label={`Người làm ${i + 1}`} placeholder="Ai làm" style={{ ...cellStyle, maxWidth: 220 }} value={b.owner} onChange={(e) => setBad(i, { owner: e.target.value })} />
              </div>
            ))}
          </DemoPanel>
        </>
      ) : (
        <>
          {shown.good.length > 0 && (
            <DemoPanel title={t("Điểm tốt", "What went well")}>
              <ul style={{ margin: 0, paddingLeft: 18, listStyle: "disc", fontSize: 14, lineHeight: 1.7 }}>
                {shown.good.map((g, i) => <li key={i}>{g.text}</li>)}
              </ul>
            </DemoPanel>
          )}
          {shown.bad.length > 0 && (
            <DemoPanel title={t("Vấn đề và cách khắc phục", "Issues and fixes")}>
              {shown.bad.map((b, i) => (
                // Hai cột trên máy tính, tự xuống hàng trên điện thoại — cách khắc phục phải đọc được ngay, không kéo ngang.
                <div key={i} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "4px 20px", padding: "10px 0", borderTop: i > 0 ? "1px solid var(--line)" : undefined, fontSize: 14, lineHeight: 1.6 }}>
                  <b>{b.text}</b>
                  <div>
                    {b.fix || "—"}
                    {b.owner && <div style={{ fontSize: 12, color: "var(--muted)" }}>{t("Ai làm", "Owner")}: {b.owner}</div>}
                  </div>
                </div>
              ))}
            </DemoPanel>
          )}
        </>
      )}
    </DemoPage>
  );
};

// ---------- Phân tích: mỗi câu hỏi một kết luận, một việc ----------
export interface AnswerRow { key: string; question: string; answer: string; action: string; hasPage: boolean }

const hasText = (s: string) => s.trim() !== "" && s.trim() !== "—";

export const AnswersPage: React.FC<{ no: string; title: string; headline: string; rows: AnswerRow[]; onOpen: (key: string) => void }> = ({ no, title, headline, rows, onOpen }) => (
  <DemoPage>
    <DemoHead no={no} title={title} headline={headline} />
    {rows.map((r) => (
      <div key={r.key} className="pn">
        <div className="pnh">{r.question}</div>
        <p style={{ margin: "4px 0 0", fontSize: 14, lineHeight: 1.6 }}>{r.answer}</p>
        <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.6, color: hasText(r.action) ? "var(--gold)" : "var(--muted)" }}>
          {hasText(r.action) ? <><b>Việc:</b> {r.action}</> : "Chưa đủ số để ra việc."}
        </p>
        {r.hasPage && <button type="button" style={{ ...linkStyle, fontSize: 12, marginTop: 6 }} onClick={() => onOpen(r.key)}>Xem số</button>}
      </div>
    ))}
  </DemoPage>
);
