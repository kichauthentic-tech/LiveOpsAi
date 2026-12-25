import React, { useState } from "react";
import { errorMessage } from "../../../lib/errorMessage";
import { t } from "../../../lib/displayLang";
import { DemoHead, DemoPage, DemoPanel } from "./DemoBlocks";
import { useRegisterStaleInsight } from "./staleInsights";
import { MAX_HIGHLIGHTS, decodeHighlights, encodeHighlights, type Highlights } from "../../../lib/report/brandHighlights";

// Các trang riêng của mẫu report gọn và màn Phân tích (lib/report/reportLayout.ts). Dùng lại khối + hình của report đang có
// (bảng tbl, thanh ngang hbars) — chung hai sàn, chỉ nhận số đã tính sẵn.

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
  /** Kế hoạch tháng sau, nằm dưới ba việc. */
  children?: React.ReactNode;
}> = ({ no, title, auto, note, computedAt, canManage, onSave, children }) => {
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
      bad: Array.from({ length: MAX_HIGHLIGHTS }, (_, i) => shown.bad[i] ?? { text: "", fix: "", owner: "YFB", goal: "" })
    });
  const setGood = (i: number, text: string) => setDraft((d) => d && { ...d, good: d.good.map((g, k) => (k === i ? { text } : g)) });
  const setBad = (i: number, patch: Partial<Highlights["bad"][number]>) => setDraft((d) => d && { ...d, bad: d.bad.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
  const headline = shown.bad.length ? t(`${shown.bad.length} việc cần làm, xếp theo số tiền ảnh hưởng`, `${shown.bad.length} things to do, ranked by money at stake`) : shown.good[0]?.text ?? t("Không có thay đổi từ 10% trong tháng.", "No change of 10% or more this month.");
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
          <DemoPanel title="Việc cần làm: vấn đề, cách làm, ai làm, số cần đạt">
            {draft.bad.map((b, i) => (
              <div key={i} style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                <input aria-label={`Vấn đề ${i + 1}`} placeholder="Vấn đề" style={cellStyle} value={b.text} onChange={(e) => setBad(i, { text: e.target.value })} />
                <input aria-label={`Cách khắc phục ${i + 1}`} placeholder="Cách khắc phục" style={cellStyle} value={b.fix} onChange={(e) => setBad(i, { fix: e.target.value })} />
                <input aria-label={`Người làm ${i + 1}`} placeholder="Ai làm" style={{ ...cellStyle, maxWidth: 220 }} value={b.owner} onChange={(e) => setBad(i, { owner: e.target.value })} />
                <input aria-label={`Số cần đạt ${i + 1}`} placeholder="Số cần đạt tháng sau" style={cellStyle} value={b.goal ?? ""} onChange={(e) => setBad(i, { goal: e.target.value })} />
              </div>
            ))}
          </DemoPanel>
        </>
      ) : (
        <>
          {shown.bad.length > 0 && (
            <DemoPanel title={t(`${shown.bad.length} việc cần làm`, `${shown.bad.length} things to do`)}>
              {shown.bad.map((b, i) => (
                <div key={i} className="todo">
                  <div className="no">{i + 1}</div>
                  <div>
                    <b>{b.fix || b.text}</b>
                    {b.fix && <div>{t("Vì", "Because")}: {b.text}</div>}
                    <div className="meta">
                      {b.owner && <span>{t("Ai làm", "Owner")}: <b>{b.owner}</b></span>}
                      {b.goal && <span>{t("Cần đạt", "Goal")}: <b>{b.goal}</b></span>}
                    </div>
                  </div>
                </div>
              ))}
            </DemoPanel>
          )}
          {children}
          {shown.good.length > 0 && (
            <DemoPanel title={t("Đang tốt, giữ tiếp", "Working well, keep going")}>
              <ul style={{ margin: 0, paddingLeft: 18, listStyle: "disc", fontSize: 14, lineHeight: 1.7 }}>
                {shown.good.map((g, i) => <li key={i}>{g.text}</li>)}
              </ul>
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
