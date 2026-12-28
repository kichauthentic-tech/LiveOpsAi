import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { MonthPicker } from "../components/common/MonthPicker";
import { ReasonChips } from "../components/common/ReasonChips";

// Thay window.confirm() (đợt dọn nợ kỹ thuật, tiếp theo useToast.tsx). window.confirm() là dialog
// CHẶN — không test/automation được (Browser pane tự nuốt, trả về false ngay), không style được
// (không khớp theme app), và chỉ hiện được PLAIN TEXT (nhiều chỗ đang nhét cả đoạn cảnh báo dài
// nhiều dòng vào 1 chuỗi `\n\n`). confirm() ở đây trả Promise<boolean> — mọi call site phải là (hoặc
// đổi thành) async để `await` được, khác hẳn alert()/showToast() vốn không gate gì nên thay cơ học.

interface ConfirmOptions {
  /** Nút xác nhận màu đỏ — dùng cho hành động phá huỷ/không hoàn tác (xoá, huỷ ca...). Mặc định xanh. */
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface ConfirmState extends ConfirmOptions {
  message: string;
  resolve: (value: boolean) => void;
}

type ConfirmFn = (message: string, options?: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | undefined>(undefined);

// Thay window.prompt() (2 chỗ cuối cùng, audit UX 2026-09-26) — cùng lý do như confirm ở trên, thêm:
// prompt() chỉ nhận chữ tự do nên ô "tháng"/"giờ" phải gõ tay đúng định dạng; ở đây dùng được
// bộ chọn tháng (MonthPicker) / ô giờ của trình duyệt.
interface PromptOptions {
  defaultValue?: string;
  inputType?: "text" | "month" | "time";
  placeholder?: string;
  confirmLabel?: string;
  /** Nút chọn nhanh phía trên ô gõ (vd lý do đổi lịch). Ô trống ⇒ trả lựa chọn đầu tiên, khỏi phải gõ. */
  choices?: string[];
}

interface PromptState extends PromptOptions {
  message: string;
  resolve: (value: string | null) => void;
}

import { useEscapeKey } from "./useEscapeKey";

type PromptFn = (message: string, options?: PromptOptions) => Promise<string | null>;

const PromptContext = createContext<PromptFn | undefined>(undefined);

const PromptDialog: React.FC<{ state: PromptState; onSubmit: (value: string) => void; onCancel: () => void }> = ({
  state,
  onSubmit,
  onCancel
}) => {
  const [value, setValue] = useState(state.defaultValue ?? "");
  useEscapeKey(true, onCancel);
  return (
    <div className="fixed inset-0 z-[200] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCancel}>
      <form
        role="dialog"
        aria-modal="true"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(value.trim() ? value : state.choices?.[0] ?? value);
        }}
      >
        <label className="block space-y-2">
          <span className="block text-xs text-[var(--text)] leading-relaxed whitespace-pre-line">{state.message}</span>
          {/* Tháng: bộ chọn tự vẽ — ô type="month" của trình duyệt là ô gõ chữ trên Safari/Firefox (audit UX 2026-09-29). */}
          {state.inputType === "month" ? (
            <MonthPicker value={value} onChange={setValue} align="left" />
          ) : (
            <>
            {state.choices && <ReasonChips choices={state.choices} value={value} onChange={setValue} />}
            <input
              autoFocus
              type={state.inputType ?? "text"}
              value={value}
              placeholder={state.placeholder}
              onChange={(e) => setValue(e.target.value)}
              className="w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-[var(--text)]"
            />
            </>
          )}
        </label>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] transition-colors"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={!value.trim() && !state.choices?.length}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors"
          >
            {state.confirmLabel ?? "OK"}
          </button>
        </div>
      </form>
    </div>
  );
};

const ConfirmDialog: React.FC<{ state: ConfirmState; onConfirm: () => void; onCancel: () => void }> = ({
  state,
  onConfirm,
  onCancel
}) => {
  useEscapeKey(true, onCancel);
  return (
  <div
    className="fixed inset-0 z-[200] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    onClick={onCancel}
  >
    <div
      role="alertdialog"
      aria-modal="true"
      className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            state.danger ? "bg-rose-500/20 text-rose-400" : "bg-amber-500/20 text-amber-400"
          }`}
        >
          <AlertTriangle className="w-4.5 h-4.5" />
        </div>
        {/* Nhiều lời gọi cũ ghép cảnh báo nhiều đoạn bằng "\n\n" — whitespace-pre-line giữ đúng
            xuống dòng thay vì dồn thành 1 dòng dài như div thường sẽ làm. */}
        <p className="text-xs text-[var(--text)] leading-relaxed whitespace-pre-line flex-1 pt-1.5">
          {state.message}
        </p>
      </div>
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          onClick={onCancel}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] transition-colors"
        >
          {state.cancelLabel ?? "Huỷ"}
        </button>
        <button
          onClick={onConfirm}
          autoFocus
          className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors ${
            state.danger ? "bg-rose-600 hover:bg-rose-500" : "bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
          }`}
        >
          {state.confirmLabel ?? "Xác nhận"}
        </button>
      </div>
    </div>
  </div>
  );
};

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ConfirmState | null>(null);

  const confirm = useCallback<ConfirmFn>((message, options = {}) => {
    return new Promise<boolean>((resolve) => {
      setState({ message, resolve, ...options });
    });
  }, []);

  const settle = (value: boolean) => {
    state?.resolve(value);
    setState(null);
  };

  const [promptState, setPromptState] = useState<PromptState | null>(null);
  const prompt = useCallback<PromptFn>((message, options = {}) => {
    return new Promise<string | null>((resolve) => {
      setPromptState({ message, resolve, ...options });
    });
  }, []);
  const settlePrompt = (value: string | null) => {
    promptState?.resolve(value);
    setPromptState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      <PromptContext.Provider value={prompt}>
        {children}
        {state && <ConfirmDialog state={state} onConfirm={() => settle(true)} onCancel={() => settle(false)} />}
        {promptState && (
          <PromptDialog state={promptState} onSubmit={(v) => settlePrompt(v)} onCancel={() => settlePrompt(null)} />
        )}
      </PromptContext.Provider>
    </ConfirmContext.Provider>
  );
};

/** Trả về hàm confirm(message, options?) => Promise<boolean> — thay window.confirm(), phải await. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within a ConfirmProvider");
  return ctx;
}

/** Trả về hàm prompt(message, options?) => Promise<string | null> — thay window.prompt(), null = huỷ. */
export function usePrompt(): PromptFn {
  const ctx = useContext(PromptContext);
  if (!ctx) throw new Error("usePrompt must be used within a ConfirmProvider");
  return ctx;
}
