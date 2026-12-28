import React, { useEffect, useState } from "react";
import { CalendarPlus, Copy, RefreshCw } from "lucide-react";
import { CalendarFeedNotReady, calendarLinks, fetchMyCalendarToken, rotateMyCalendarToken, type CalendarLinks } from "../../lib/db/calendarFeed";
import { errorMessage } from "../../lib/errorMessage";

// "Thêm lịch ca vào điện thoại" (app talent bản 2, 0177). Thêm MỘT lần: ca tự hiện trong Google Calendar / Lịch iPhone, đổi ca
// thì lịch tự đổi (ứng dụng lịch tải lại file, thường trong khoảng 1 giờ; Google có thể chậm vài giờ). Không phải mở app để biết
// lịch — đo 16/10 chỉ 1/39 host/trợ từng mở app.
// Hai dáng: `chip` = một nút nhỏ ngay trên lịch ở tab "Ca của tôi" (LiveCalendar, cách nhìn talent; chỉ hiện khi đã có link —
// user 15/12: "đưa nó ra ngay trên calendar"; tab Tôi bị khoá mật khẩu nên không để ở đó); mặc định = thẻ ở trang Tài khoản, có
// hướng dẫn thêm thủ công + đổi link và nói rõ khi chưa lấy được link. Không hứa "tự nhắc": iPhone/Google có thể bỏ lời nhắc của lịch đăng ký.

type State = { kind: "loading" } | { kind: "ready"; links: CalendarLinks } | { kind: "off" } | { kind: "error"; message: string };

const isIos = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);

export const CalendarFeedCard: React.FC<{ chip?: boolean; className?: string }> = ({ chip = false, className = "" }) => {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [copied, setCopied] = useState(false);
  // Trình duyệt chặn chép (một số webview trong Zalo) ⇒ hiện link để người dùng tự chọn và chép.
  const [showLink, setShowLink] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchMyCalendarToken()
      .then((t) => alive && setState({ kind: "ready", links: calendarLinks(window.location.origin, t) }))
      .catch((e) => alive && setState(e instanceof CalendarFeedNotReady ? { kind: "off" } : { kind: "error", message: errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, []);

  if (chip && state.kind !== "ready") return null;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setShowLink(true);
    }
  };
  const rotate = async () => {
    setBusy(true);
    try {
      setState({ kind: "ready", links: calendarLinks(window.location.origin, await rotateMyCalendarToken()) });
    } catch (e) {
      setState({ kind: "error", message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const btn = "inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-9 rounded-lg text-xs font-bold border";
  const addLink = state.kind === "ready" ? (isIos() ? state.links.webcal : state.links.google) : "#";
  // Hàm trả JSX, không phải component: khai component trong lúc render thì React gắn lại nút mỗi lần vẽ (mất focus sau khi bấm).
  const copyBtn = (iconOnly = false) =>
    state.kind === "ready" ? (
      <button type="button" onClick={() => copy(state.links.https)} aria-label="Copy link lịch" title="Copy link lịch" className={`${btn} border-[var(--border)] text-[var(--text)] ${iconOnly ? "px-2.5" : ""}`}>
        <Copy className="w-4 h-4" /> {!iconOnly && (copied ? "Đã copy" : "Copy link")}
        {iconOnly && copied && <span className="text-2xs">Đã copy</span>}
      </button>
    ) : null;

  if (chip) {
    return (
      <div className={className}>
        <div className="flex items-center gap-1.5">
          <a href={addLink} target={isIos() ? undefined : "_blank"} rel="noopener noreferrer" title="Thêm một lần, đổi ca thì lịch điện thoại tự cập nhật" className={`${btn} bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-contrast)]`}>
            <CalendarPlus className="w-4 h-4" /> {isIos() ? "Thêm vào iPhone" : "Thêm vào Google Calendar"}
          </a>
          {copyBtn(true)}
        </div>
        {showLink && state.kind === "ready" && <p className="mt-1.5 text-2xs font-mono break-all select-all rounded-lg bg-[var(--surface-base)] border border-[var(--border)] p-2 text-[var(--text-muted)]">{state.links.https}</p>}
      </div>
    );
  }

  const actions = state.kind === "ready" && (
    <>
      <div className="flex gap-2">
        <a href={addLink} target={isIos() ? undefined : "_blank"} rel="noopener noreferrer" className={`${btn} flex-1 bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-contrast)]`}>
          <CalendarPlus className="w-4 h-4" /> {isIos() ? "Thêm vào Lịch iPhone" : "Thêm vào Google Calendar"}
        </a>
        {copyBtn()}
      </div>
      {showLink && <p className="text-2xs font-mono break-all select-all rounded-lg bg-[var(--surface-base)] border border-[var(--border)] p-2 text-[var(--text-muted)]">{state.links.https}</p>}
    </>
  );

  return (
    <section className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2 ${className}`} aria-label="Thêm lịch vào điện thoại">
      <div>
        <h3 className="text-sm font-black text-[var(--text)]">Lịch ca trên điện thoại</h3>
        <p className="text-xs text-[var(--text-muted)]">Thêm một lần, đổi ca thì lịch tự cập nhật.</p>
      </div>
      {state.kind === "off" && <p className="text-xs text-[var(--text-faint)]">Chưa bật — liên hệ admin để cập nhật hệ thống.</p>}
      {state.kind === "error" && <p className="text-xs text-rose-300">Không lấy được link lịch: {state.message}</p>}
      {state.kind === "loading" && <p className="text-xs text-[var(--text-faint)]">Đang lấy link…</p>}
      {actions}
      {state.kind === "ready" && (
        <details className="text-xs text-[var(--text-muted)]">
          <summary className="cursor-pointer font-bold min-h-6 flex items-center">Cách thêm thủ công / đổi link</summary>
          <ul className="mt-1.5 space-y-1 list-disc pl-4">
            <li>iPhone: Cài đặt → Lịch → Tài khoản → Thêm tài khoản → Khác → Thêm lịch đã đăng ký → dán link.</li>
            <li>Google Calendar trên máy tính: Lịch khác → + → Từ URL → dán link.</li>
            <li>Link này là riêng của bạn — ai có link sẽ thấy lịch ca của bạn. Lỡ gửi nhầm thì bấm đổi link, link cũ không còn dùng được.</li>
          </ul>
          <button type="button" onClick={rotate} disabled={busy} className={`${btn} mt-2 border-[var(--border)] text-[var(--text)] disabled:opacity-50`}>
            <RefreshCw className="w-3.5 h-3.5" /> Đổi link
          </button>
        </details>
      )}
    </section>
  );
};
