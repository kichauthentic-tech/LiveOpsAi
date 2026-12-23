import React, { useState } from "react";
import type { LiveSession } from "../types";
import { setSessionAdsCost } from "../lib/db/handovers";
import { errorMessage } from "../lib/errorMessage";
import { fmtVndFull } from "../lib/format";

interface Props {
  session: LiveSession;
  onSaved: (session: LiveSession) => void;
  className?: string;
}

/** Ô Ads cost của một ca (0262), dùng chung cho khối file lúc giao ca và màn Lịch sử ca. Rời ô / Enter = lưu, Esc = bỏ, để trống = xoá. */
export const AdsCostInput: React.FC<Props> = ({ session, onSaved, className = "w-28" }) => {
  const saved = session.report?.adsCost;
  // null = không gõ dở ⇒ hiện số đã lưu.
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digits = draft ?? (saved != null ? String(Math.round(saved)) : "");

  const save = async () => {
    if (draft === null || busy) return;
    const next = draft === "" ? null : Number(draft);
    if (next === (saved != null ? Math.round(saved) : null)) {
      setDraft(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await setSessionAdsCost(session.id, next));
      setDraft(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <input
        inputMode="numeric"
        aria-label={`Ads cost ca ${session.startTime} ${session.date}`}
        placeholder="Nhập"
        title={saved != null ? fmtVndFull(saved) : undefined}
        value={digits ? Number(digits).toLocaleString("vi-VN") : ""}
        disabled={busy}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 10))}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(null);
            setError(null);
          }
        }}
        className={`${className} px-2 py-1 rounded-md bg-[var(--surface-base)] border text-xs font-bold text-right tabular-nums text-[var(--text)] placeholder:font-normal placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-60 ${error ? "border-rose-500" : "border-[var(--border)]"}`}
      />
      {error && <span role="alert" className="max-w-[14rem] whitespace-normal text-right text-2xs text-rose-300">{error}</span>}
    </span>
  );
};
