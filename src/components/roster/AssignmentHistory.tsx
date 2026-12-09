import React, { useEffect, useMemo, useState } from "react";
import { History } from "lucide-react";
import { fetchSessionChangeReasons } from "../../lib/db/rosterHistory";
import { historyTime, historyTimeline, pastPeople, type AssignmentLogRow, type PastPerson } from "../../lib/roster/history";
import type { RosterRole, RosterShift } from "../../lib/roster/rules";

// Hiển thị lịch sử xếp người (09/12): khối "Đã từng xếp ca này" trong ô đổi người, dòng thời gian trong ngăn Chi tiết ca.
// "Xếp lại" đi đúng đường đổi người sẵn có của màn gọi (ca đã chốt vẫn hỏi lý do + báo người liên quan).

const backCls = "shrink-0 px-2 py-0.5 rounded-lg border border-[var(--accent)] text-2xs font-black text-[var(--accent-text)] hover:bg-[var(--accent)]/15 disabled:opacity-40";

export const PastPeopleBlock: React.FC<{
  people: PastPerson[];
  nameOf: (id: string) => string;
  /** Cảnh báo nếu xếp lại người này lúc này (trùng giờ, quá giờ…). Chỉ cảnh báo, không khoá nút. */
  warnOf: (id: string) => string | undefined;
  busy: boolean;
  onRestore: (talentId: string) => void;
}> = ({ people, nameOf, warnOf, busy, onRestore }) => {
  if (people.length === 0) return null;
  return (
    <section className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/5 px-2.5 py-1.5" aria-label="Đã từng xếp ca này">
      <p className="text-2xs font-black text-[var(--text)]">Đã từng xếp ca này</p>
      <ul className="max-h-28 overflow-y-auto">
        {people.map((p) => {
          const warn = warnOf(p.talentId);
          return (
            <li key={p.talentId} className="flex items-center gap-2 py-0.5">
              <b className="min-w-0 truncate text-[var(--text)]">{nameOf(p.talentId)}</b>
              <span className="min-w-0 flex-1 truncate text-2xs text-[var(--text-muted)] tabular-nums">bị thay {historyTime(p.at)}</span>
              {warn && <span className="shrink-0 text-2xs font-bold text-amber-300" title={`Cảnh báo: ${warn}`}>⚠</span>}
              <button type="button" disabled={busy} onClick={() => onRestore(p.talentId)} className={backCls}>
                Xếp lại
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const roleName = (r: RosterRole) => (r === "host" ? "Host" : "Trợ");

export const HistoryTimeline: React.FC<{
  shift: RosterShift;
  rows: AssignmentLogRow[];
  nameOf: (id: string) => string;
  busy: boolean;
  /** Không truyền ⇒ chỉ xem (không quyền ghi, ca chia đoạn). */
  onRestore?: (role: RosterRole, talentId: string) => void;
}> = ({ shift, rows, nameOf, busy, onRestore }) => {
  const entries = useMemo(() => historyTimeline(rows), [rows]);
  const [all, setAll] = useState(false);
  const [reasons, setReasons] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!shift.sessionId) return;
    let cancelled = false;
    fetchSessionChangeReasons(shift.sessionId)
      .then((m) => !cancelled && setReasons(m))
      .catch((e) => console.error("Không tải được lý do đổi người:", e));
    return () => {
      cancelled = true;
    };
  }, [shift.sessionId, rows.length]);

  // Nút "Xếp lại X" chỉ ở lần X bị thay gần nhất của vai đó.
  const restorable = useMemo(() => {
    const out = new Set<string>();
    for (const role of ["host", "co_host"] as const) {
      const cur = role === "host" ? shift.hostId : shift.coHostId;
      for (const p of pastPeople(rows, role, cur)) {
        const hit = entries.find((e) => e.kind === "change" && e.row.role === role && e.row.fromId === p.talentId);
        if (hit) out.add(hit.key);
      }
    }
    return out;
  }, [entries, rows, shift.hostId, shift.coHostId]);

  if (entries.length === 0) return null;
  const nm = (id: string | undefined) => (id ? nameOf(id) : "trống");
  const shown = all ? entries : entries.slice(0, 6);
  return (
    <section className="space-y-2 border-t border-[var(--border)] pt-4" aria-label="Lịch sử xếp người">
      <h4 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
        <History className="w-4 h-4" /> Lịch sử xếp người
      </h4>
      <ol className="space-y-2 text-xs">
        {shown.map((e) => {
          const fin = e.kind === "finalize";
          const stage = fin ? "Chốt vào lịch" : e.row.stage === "draft" ? "Nháp" : "Đã công bố";
          const reason = !fin && e.row.stage === "published" ? reasons.get(e.at) : undefined;
          return (
            <li key={e.key} className={`border-l-2 pl-2.5 ${fin ? "border-emerald-400" : "border-[var(--border)]"}`}>
              <p className="text-2xs text-[var(--text-muted)] tabular-nums">
                {historyTime(e.at)} · {stage}
                {e.byName ? ` · ${e.byName}` : ""}
              </p>
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[var(--text)]">
                  {e.kind === "finalize" ? (
                    [e.hostId && `Host ${nameOf(e.hostId)}`, e.coHostId && `Trợ ${nameOf(e.coHostId)}`].filter(Boolean).join(" · ")
                  ) : (
                    <>
                      {roleName(e.row.role)}: {nm(e.row.fromId)} → <b>{nm(e.row.toId)}</b>
                    </>
                  )}
                  {reason && <i className="text-[var(--text-muted)]"> · {reason}</i>}
                </p>
                {e.kind === "change" && onRestore && restorable.has(e.key) && (
                  <button type="button" disabled={busy} onClick={() => onRestore(e.row.role, e.row.fromId!)} className={backCls}>
                    Xếp lại {nameOf(e.row.fromId!)}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {entries.length > 6 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-2xs font-bold text-[var(--accent-text)] hover:underline">
          {all ? "Thu gọn" : `Xem cả ${entries.length} lần`}
        </button>
      )}
    </section>
  );
};
