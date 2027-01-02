import { CONFIRM_LABEL, confirmChanges, confirmState, type ConfirmState, type TimesheetConfirm } from "../../lib/hr/confirm";
import { fmtDateVn } from "../../lib/format";
import { hText, type RowStatus } from "./TimesheetViews";

// Kết quả talent xác nhận giờ công (0280), hiện ở tab HCNS.

const TONE: Record<ConfirmState, string> = {
  none: "text-[var(--text-faint)]",
  confirmed: "text-emerald-300 font-bold",
  disputed: "text-rose-300 font-bold",
  changed: "text-amber-300 font-bold"
};

export function confirmColumn(confirms: TimesheetConfirm[]): RowStatus {
  const by = new Map(confirms.map((c) => [c.talentId, c]));
  return {
    label: "Xác nhận",
    cell: (p) => {
      const sent = by.get(p.talentId);
      const state = confirmState(p, sent);
      return (
        <span className={TONE[state]}>
          {CONFIRM_LABEL[state]}
          {state === "disputed" && ` ${sent!.disputes.length} ca`}
        </span>
      );
    },
    detail: (p) => {
      const sent = by.get(p.talentId);
      if (!sent) return null;
      const line = (id: string) => p.lines.find((l) => l.sessionId === id);
      const label = (id: string) => {
        const l = line(id);
        return l ? `${fmtDateVn(l.date, false)} ${l.start} ${l.brandName} ${l.platform}` : "Ca đã bỏ khỏi bảng công";
      };
      return (
        <div className="text-xs text-[var(--text-muted)] space-y-0.5 px-3">
          <p>Gửi lúc {new Date(sent.submittedAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</p>
          {sent.disputes.map((d) => <p key={d.sessionId} className="text-rose-300">{label(d.sessionId)}: {d.note}</p>)}
          {confirmChanges(p, sent).map((c) => (
            <p key={`${c.sessionId}|${c.role}`} className="text-amber-300">
              {label(c.sessionId)} đã sửa: {hText(c.before)} → {hText(c.after)}
            </p>
          ))}
        </div>
      );
    }
  };
}
