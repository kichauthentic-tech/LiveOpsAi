import React, { useState } from "react";
import { t } from "../../../lib/displayLang";
import { errorMessage } from "../../../lib/errorMessage";
import { newActionItem, type ActionItem } from "../../../lib/report/actionPlan";
import { DemoPanel, DemoTable } from "./DemoBlocks";
import { esc, tbl, type Cell } from "./demoCharts";

// "Ba việc tháng sau" (trang Tháng sau): việc, ai làm, đo bằng số nào. Lưu ở cột action_plan (0182) của report tháng này.
// Brand chỉ thấy việc đã lưu; chưa có việc nào thì khối này không vào bản gửi brand.

const ROWS = 3;
type Field = "action" | "pic" | "trackText";
const heads = (): Record<Field, string> => ({ action: t("Hành động", "Action"), pic: t("Phụ trách", "Owner"), trackText: t("Chỉ tiêu", "Target") });
const HINT: Record<Field, string> = { action: "Ví dụ: thêm 2 phiên tối cuối tuần", pic: "Tên hoặc nhóm", trackText: "Ví dụ: GMV/giờ từ 2M" };
const pad = (items: ActionItem[]) => [...items, ...Array.from({ length: Math.max(0, ROWS - items.length) }, () => newActionItem())];

export const NextActions: React.FC<{ items: ActionItem[]; canManage: boolean; onSave: (items: ActionItem[]) => Promise<void> }> = ({ items, canManage, onSave }) => {
  const [draft, setDraft] = useState<ActionItem[] | null>(null);
  const [status, setStatus] = useState("");
  const H = heads(), keys = Object.keys(H) as Field[];
  if (!canManage) {
    if (!items.length) return null;
    return (
      <DemoPanel title={t("Hành động cho tháng sau", "Actions for next month")}>
        <DemoTable html={tbl(keys.map((k) => H[k]), items.map((r): Cell[] => keys.map((k): Cell => ({ t: k === "action" ? `<b>${esc(r.action)}</b>` : esc(r[k] || "—"), c: "w" }))), [0, 1, 2])} />
      </DemoPanel>
    );
  }
  const rows = draft ?? pad(items);
  const set = (i: number, k: Field, v: string) => { setStatus(""); setDraft(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r))); };
  const save = async () => {
    setStatus("Đang lưu…");
    try {
      await onSave(rows.filter((r) => r.action.trim()).map((r) => ({ ...r, action: r.action.trim(), pic: (r.pic ?? "").trim(), trackText: r.trackText.trim() })));
      setDraft(null);
      setStatus("Đã lưu");
    } catch (e) {
      setStatus(errorMessage(e, "Không lưu được, thử lại"));
    }
  };
  return (
    <DemoPanel title={t("Hành động cho tháng sau", "Actions for next month")} sub="Dòng để trống không vào bản gửi brand.">
      <div className="tw">
        <table>
          <thead><tr>{keys.map((k) => <th key={k} style={{ textAlign: "left" }}>{H[k]}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {keys.map((k) => (
                  <td key={k} className="w" style={{ width: k === "action" ? "50%" : "25%" }}>
                    <input
                      value={r[k] ?? ""}
                      placeholder={HINT[k]}
                      aria-label={`${H[k]} ${i + 1}`}
                      onChange={(e) => set(i, k, e.target.value)}
                      style={{ width: "100%", background: "transparent", color: "var(--cream)", border: "1px solid var(--line)", borderRadius: 8, padding: "7px 9px", fontSize: 13 }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10 }}>
        <button type="button" className="seg-on" disabled={!draft} onClick={() => void save()} style={{ padding: "6px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, opacity: draft ? 1 : 0.5 }}>Lưu</button>
        <span className="pns" style={{ margin: 0 }} aria-live="polite">{status}</span>
      </div>
    </DemoPanel>
  );
};
