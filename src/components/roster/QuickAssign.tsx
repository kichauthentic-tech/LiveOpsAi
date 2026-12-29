import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { foldVi } from "../ui/SearchSelect";
import { PlatformChip } from "../common/PlatformChip";
import { talentShortName } from "../../lib/talentName";
import { getTodayDate } from "../../lib/dateUtils";
import { noAssistantBlock, shiftHours, type RosterAnalysis, type RosterRole, type RosterShift } from "../../lib/roster/rules";
import { checkPlacement, rankCandidates, type RankContext } from "../../lib/roster/candidates";
import { pastPeople, type AssignmentLogRow } from "../../lib/roster/history";
import { PastPeopleBlock } from "./AssignmentHistory";
import { changeReasonChoices } from "../../lib/scheduling/changeReasons";
import type { Talent } from "../../types";
import { dayLabel, keyActionCls } from "./ShiftPanel";

// Đổi người ngay trên thẻ ca (Đợt 1 Điều Phối UX, 06/12 — user: "rối, thao tác nhiều"). Bấm tên Host / Trợ trên thẻ (hoặc ô ca ở "Ca thiếu
// người") ⇒ ô nhỏ cạnh thẻ cho ĐÚNG vai đó: lý do chọn sẵn "Xếp lại lịch" (113/161 lần đổi người 01/11–06/12 giữ lý do mặc định), gợi ý
// người đã đăng ký trước, bấm một người là lưu. Việc khác của ca (No Asst, dời giờ, huỷ, chia đoạn, bảng đủ cột) vẫn ở ngăn chi tiết —
// nút "Chi tiết ca" mở ngăn đó. Cùng `rankCandidates` + cùng hàm ghi với ngăn chi tiết nên không có luật thứ hai.

const W = 340;
const TOP_N = 6;
const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");

interface Props {
  shift: RosterShift;
  role: RosterRole;
  anchor: DOMRect;
  ctx: RankContext;
  analysis: RosterAnalysis;
  talents: Talent[];
  busy: boolean;
  onRole: (role: RosterRole) => void;
  /** `talentId` undefined = bỏ trống vai. `reason` chỉ dùng cho ca đã chốt. */
  onAssign: (talentId: string | undefined, reason?: string) => void;
  /** Host rút khỏi ca đã chốt (0237) — ca hiện lại ở Đăng Ký Ca với nhãn "Cần host". */
  onReleaseHost?: (reason: string) => void;
  /** Gắn / gỡ "No Asst". Ca đang có trợ: gắn là bỏ trợ (kèm `reason`). */
  onNoAssistant: (value: boolean, reason?: string) => void;
  onMore: () => void;
  onClose: () => void;
  /** Sổ lịch sử của ca này (0252). */
  log?: AssignmentLogRow[];
}

export const QuickAssign: React.FC<Props> = ({ shift, role, anchor, ctx, analysis, talents, busy, onRole, onAssign, onReleaseHost, onNoAssistant, onMore, onClose, log }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchor.left, top: anchor.bottom + 6 });
  const reasons = useMemo(() => changeReasonChoices(true, false), []);
  const [reason, setReason] = useState(reasons[0]);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const talentById = useMemo(() => new Map(talents.map((t) => [t.id, t])), [talents]);
  const nm = (id: string) => talentShortName(talentById.get(id)) || "?";
  const isSession = shift.kind === "session";
  const cur = role === "host" ? shift.hostId : shift.coHostId;
  const hrs = shiftHours(shift);
  const past = useMemo(() => pastPeople(log ?? [], role, cur), [log, role, cur]);
  const pastIds = useMemo(() => new Set(past.map((x) => x.talentId)), [past]);
  const warnOf = (id: string) => {
    const w = checkPlacement(shift, id, role, ctx, analysis.entries);
    return w.blocked ?? (w.issues.length ? w.issues.join("; ") : undefined);
  };

  // Đặt ô dưới thẻ; tràn đáy màn thì lật lên trên, tràn phải thì dồn trái.
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 380;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - W - 8));
    const below = anchor.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, anchor.top - h - 6) : below;
    setPos({ left, top });
  }, [anchor, role, showAll, query, past.length]);

  // Đóng khi bấm ra ngoài, Esc, hoặc cuộn trang đáng kể (tránh đóng khi lỡ chạm nhẹ trackpad lúc đang gõ tên).
  useEffect(() => {
    const startY = window.scrollY;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const scroll = (e: Event) => {
      if (ref.current && ref.current.contains(e.target as Node)) return;
      if (Math.abs(window.scrollY - startY) > 24) onClose();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [onClose]);

  const q = foldVi(query.trim());
  const ranked = useMemo(() => {
    const all = rankCandidates(shift, role, ctx, analysis).filter((c) => !c.blocked);
    // Người đã đăng ký ca này lên trước (giữ thứ tự xếp hạng trong từng nhóm).
    return [...all.filter((c) => c.registered), ...all.filter((c) => !c.registered)];
  }, [shift, role, ctx, analysis]);
  const matches = (id: string) => {
    const t = talentById.get(id);
    return !!t && [talentShortName(t), t.name, t.nickname].some((v) => !!v && foldVi(v).includes(q));
  };
  const list = q ? ranked.filter((c) => matches(c.talentId)) : showAll ? ranked : ranked.slice(0, TOP_N);
  const pickReason = isSession ? reason : undefined;
  const roleLabel = role === "host" ? "Host" : "Trợ live";
  // Bỏ trống: ca mở bỏ khỏi nháp; ca đã chốt — trợ đổi về trống, host dùng "Host rút" (ca phải có host, chỉ ca có slot mới mở lại đăng ký).
  const canClear = !!cur && (!isSession || role === "co_host" || (!!shift.finalSlotId && !!onReleaseHost));

  const noAsstWhy = noAssistantBlock(shift);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Đổi ${roleLabel} ca ${shift.brandName} ${dayLabel(shift.date)} ${shift.startTime}`}
      className="fixed z-50 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl text-xs"
      style={{ left: pos.left, top: pos.top, width: W }}
    >
      <div className="flex items-start gap-2 px-3 pt-2.5 pb-2 border-b border-[var(--border)]">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-black text-[var(--text)]">
            <span className="truncate">{shift.brandName}</span>
            <PlatformChip platform={shift.platform} />
          </p>
          <p className="text-2xs text-[var(--text-muted)] tabular-nums">
            {dayLabel(shift.date)} · {shift.startTime}–{shift.endTime} · {isSession ? "đã công bố" : shift.drafted ? "nháp" : "ca mở"}
            {shift.date < getTodayDate() && <span className="text-[var(--warning)]"> · đã qua</span>}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3 py-2 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Vai">
            {(["host", "co_host"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={role === r} onClick={() => onRole(r)} className={`px-2.5 py-1 rounded-lg ${role === r ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                {r === "host" ? "Host" : "Trợ"}
              </button>
            ))}
          </div>
          <span className="min-w-0 truncate text-[var(--text-muted)]">
            {cur ? (
              <>
                Đang: <b className="text-[var(--text)]">{nm(cur)}</b>
              </>
            ) : role === "co_host" && shift.noAssistant ? (
              "Đang: No Asst"
            ) : (
              <span className="text-[var(--warning)] font-bold">Đang trống</span>
            )}
          </span>
          {canClear && (
            <button
              type="button"
              disabled={busy}
              onClick={() => (isSession && role === "host" ? onReleaseHost!(reason) : onAssign(undefined, pickReason))}
              className="ml-auto shrink-0 px-2 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
            >
              {isSession && role === "host" ? "Host rút" : "Bỏ trống"}
            </button>
          )}
        </div>

        {isSession && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Lý do đổi (ghi nhật ký)">
            {reasons.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={reason === r}
                onClick={() => setReason(r)}
                className={`px-2 py-1 rounded-full border text-2xs font-bold ${reason === r ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
              >
                {r}
              </button>
            ))}
          </div>
        )}

        {role === "co_host" && (
          <button
            type="button"
            disabled={busy || !!noAsstWhy}
            aria-pressed={!!shift.noAssistant}
            onClick={() => onNoAssistant(!shift.noAssistant, pickReason)}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-left font-black ${keyActionCls(!!shift.noAssistant)}`}
          >
            <span className="shrink-0">No Asst</span>
            <span className="min-w-0 truncate text-2xs font-medium opacity-80">{noAsstWhy ?? (shift.noAssistant ? "đang bật, bấm để gỡ" : cur ? `bỏ ${nm(cur)}, ca không có trợ` : "ca không có trợ")}</span>
          </button>
        )}

        <PastPeopleBlock people={past} nameOf={nm} warnOf={warnOf} busy={busy} onRestore={(id) => onAssign(id, pickReason)} />

        <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] focus-within:border-[var(--accent)]">
          <Search className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && list.length === 1 && !busy) onAssign(list[0].talentId, pickReason);
            }}
            placeholder={`Nhập tên ${role === "host" ? "host" : "trợ"} (cả người chưa đăng ký)`}
            aria-label={`Tìm ${roleLabel} theo tên`}
            className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 rounded"
          />
        </label>

        <ul className="max-h-64 overflow-y-auto -mx-1" aria-label="Gợi ý người">
          {list.map((c) => {
            const fam = role === "host" ? c.famHost : c.famCo;
            const after = c.weekHours + hrs;
            return (
              <li key={c.talentId}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAssign(c.talentId, pickReason)}
                  title={c.issues.length ? `Cảnh báo: ${c.issues.join("; ")}` : undefined}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-[var(--surface-hover)] disabled:opacity-40"
                >
                  <span className="min-w-0 flex-1 truncate font-bold text-[var(--text)]">{nm(c.talentId)}</span>
                  {pastIds.has(c.talentId) && <span className="shrink-0 rounded-full bg-[var(--accent)]/15 px-1.5 text-2xs font-bold text-[var(--accent-text)]">từng xếp</span>}
                  {c.registered && <span className="shrink-0 rounded-full bg-[var(--success)]/15 px-1.5 text-2xs font-bold text-[var(--success)]">đã đăng ký</span>}
                  <span className="shrink-0 text-2xs tabular-nums text-[var(--text-muted)]" title="Số ca đã làm đúng vai này ở kênh này (90 ngày)">
                    {fam} ca kênh
                  </span>
                  <span className={`shrink-0 w-16 whitespace-nowrap text-right text-2xs tabular-nums ${after > ctx.rules.warnWeekHours ? "text-[var(--warning)] font-bold" : "text-[var(--text-muted)]"}`} title="Giờ tuần sau khi xếp ca này">
                    {fmtH(after)}h tuần
                  </span>
                  {c.issues.length > 0 && <span className="shrink-0 text-2xs font-bold text-[var(--warning)]">⚠</span>}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="px-2 py-2 text-[var(--text-muted)]">{q ? `Không ai tên "${query.trim()}" xếp được.` : "Không còn ai rảnh và đủ điều kiện."}</li>}
        </ul>
      </div>

      <div className="flex items-center gap-3 px-3 py-2 border-t border-[var(--border)]">
        {!q && ranked.length > TOP_N && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="text-2xs font-bold text-[var(--accent-text)] hover:underline">
            {showAll ? "Thu gọn" : `Xem cả ${ranked.length} người`}
          </button>
        )}
        <button type="button" onClick={onMore} className="ml-auto text-2xs font-bold text-[var(--text-muted)] hover:text-[var(--text)]">
          Chi tiết ca →
        </button>
      </div>
    </div>
  );
};
