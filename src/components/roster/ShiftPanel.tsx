import React, { useEffect, useMemo, useState } from "react";
import { X, CalendarClock, Info, Users, Search, UserX } from "lucide-react";
import { foldVi } from "../ui/SearchSelect";
import { MoreMenu } from "../ui/MoreMenu";
import type { LiveSession, StaffSegment, Talent, TalentRateHistoryEntry } from "../../types";
import { StaffSegmentsEditor } from "../StaffSegmentsEditor";
import { clockAtOffset, effectiveSegments } from "../../lib/staffSegments";
import { PlatformChip } from "../common/PlatformChip";
import { fmtFixed, fmtVndShort } from "../../lib/format";
import { talentShortName } from "../../lib/talentName";
import { noAssistantBlock, shiftHours, type RosterAnalysis, type RosterRole, type RosterShift } from "../../lib/roster/rules";
import { plannedCost, rankCandidates, shiftCost, type Candidate, type RankContext, type RankMode } from "../../lib/roster/candidates";
import { getTodayDate } from "../../lib/dateUtils";
import type { AssignmentLogRow } from "../../lib/roster/history";
import { HistoryTimeline } from "./AssignmentHistory";

// Ngăn chi tiết một ca của Điều Phối Lịch Live: lỗi/cảnh báo, người đã báo rảnh, gợi ý người cho từng vai (kèm lý do + chi phí), dời giờ, bỏ ca.
// Ca mở ⇒ ghi NHÁP (talent chưa thấy). Ca đã lên lịch ⇒ đổi người / dời giờ phải có lý do (RPC ghi nhật ký, DB báo người liên quan).

const DOW = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const dayLabel = (d: string) => `${DOW[new Date(`${d}T00:00:00`).getDay()]} ${+d.slice(8, 10)}/${+d.slice(5, 7)}`;
const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");

const SEV_CLASS: Record<string, string> = {
  block: "bg-[var(--danger)]/10 text-[var(--danger)] border-[var(--danger)]/30",
  hole: "bg-[var(--danger)]/10 text-[var(--danger)] border-[var(--danger)]/30",
  warn: "bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/30"
};

interface Props {
  shift: RosterShift;
  analysis: RosterAnalysis;
  ctx: RankContext;
  talents: readonly Talent[];
  history: readonly TalentRateHistoryEntry[];
  showCost: boolean;
  /** Doanh thu agency trên 1 đồng GMV của account (lib/breakEven.ts); 0 = account thu theo giờ ⇒ không có mốc hoà vốn. */
  revPerGmv?: number;
  /** Phí quản lý mỗi giờ của account ca này trong tháng (lib/pnlOverhead, 19/12) — nằm trong mức hoà vốn. */
  companyPerHour?: number;
  readOnly: boolean;
  busy: boolean;
  onClose: () => void;
  /** `reason` có sẵn (vd "Báo nghỉ: …") ⇒ ca đã lên lịch đổi người không hỏi lý do nữa. */
  onAssign: (shift: RosterShift, role: RosterRole, talentId: string | undefined, reason?: string) => void;
  /** Thẻ "No Asst" (0207): ca chủ ý không có trợ live. */
  onNoAssistant?: (shift: RosterShift, value: boolean) => void;
  /** 0237: ca đã chốt — người rút thì bỏ trống vai, ca hiện lại ở Đăng Ký Ca cho talent đăng ký thêm. */
  onRelease?: (shift: RosterShift, role: RosterRole) => void;
  /** Mở lại đăng ký cho ca còn thiếu người sau khi hạn tháng/đợt đã qua (0207). */
  onReopenSignup?: (shift: RosterShift, deadline: Date) => void;
  onMove: (shift: RosterShift, v: { date: string; startTime: string; endTime: string }) => void;
  onRemove: (shift: RosterShift) => void;
  /** Ca mở đã có host nháp: chốt riêng ca này ngay, không đợi công bố tuần (ca gấp). Từ 21/11 là cửa chốt lẻ duy nhất — Bảng Vận Hành /
   *  Lịch & Studio / Lịch brand không còn nút "Chốt Lịch". */
  onFinalizeNow?: (shift: RosterShift, thenSegment?: boolean) => void;
  /** Vừa chốt từ nút "Xếp người theo đoạn" trên ca mở: mở sẵn bảng chia đoạn của phiên mới. */
  openSegments?: boolean;
  /** Đổi chế độ gợi ý (Cân bằng / Tiết kiệm chi phí / Tối ưu GMV) — cùng chế độ của thanh công cụ Điều Phối. */
  onMode?: (m: RankMode) => void;
  /** Mọi ca (để bộ chia đoạn báo trùng người). */
  sessions?: readonly LiveSession[];
  /** Xếp người theo đoạn giờ (0233) — ca đã lên lịch, chưa qua. Mảng rỗng = bỏ chia đoạn. */
  onSaveSegments?: (shift: RosterShift, segments: Pick<StaffSegment, "talentId" | "role" | "fromMin" | "toMin">[], reason: string) => Promise<boolean>;
  /** Sổ lịch sử xếp người của ca này (0252). */
  log?: AssignmentLogRow[];
}

const MODES: { key: RankMode; label: string; hint: string }[] = [
  { key: "balance", label: "Cân bằng", hint: "Đã đăng ký, quen kênh, giờ tuần thấp, cộng nhẹ hiệu suất và chi phí." },
  { key: "cost", label: "Tiết kiệm chi phí", hint: "Ưu tiên người có cast thấp hơn, vẫn phải quen kênh (≥ 3 ca) và không quá giờ tuần." },
  { key: "gmv", label: "Tối ưu GMV", hint: "Host có GMV/giờ cao hơn kỳ vọng cùng kênh × khung giờ lên trước (ít ca thì chỉ số được kéo về mức trung bình ×1,00; lặp lại yếu giữa các tháng, r = 0,23)." }
];

/** Nút việc chính của ca (chia đoạn, No Asst): viền + nền màu nhấn để không chìm giữa các nút phụ (08/12, user). `on` = đang bật. */
export const keyActionCls = (on = false) =>
  `border-2 border-[var(--accent)] disabled:opacity-50 ${on ? "bg-[var(--accent)]/30 text-[var(--text)]" : "bg-[var(--accent)]/10 text-[var(--accent-text)] hover:bg-[var(--accent)]/20"}`;

export const ShiftPanel: React.FC<Props> = ({ shift, analysis, ctx, talents, history, showCost, revPerGmv = 0, companyPerHour = 0, readOnly, busy, onClose, onAssign, onNoAssistant, onRelease, onMove, onRemove, onFinalizeNow, onMode, sessions, onSaveSegments, openSegments, log }) => {
  const talentById = useMemo(() => new Map(talents.map((t) => [t.id, t])), [talents]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const nm = (id: string | undefined) => (id ? talentShortName(talentById.get(id)) || "?" : "");
  const issues = analysis.byShift.get(shift.key) ?? [];
  // Ô dời giờ khởi tạo từ ca đang mở; RosterBoard gắn `key` theo ca + giờ nên đổi ca / dời xong là ô tự về giá trị mới.
  const [moveDate, setMoveDate] = useState(shift.date);
  const [moveStart, setMoveStart] = useState(shift.startTime);
  const [moveEnd, setMoveEnd] = useState(shift.endTime);
  // Bản gọn 25/10: tab "Báo nghỉ" riêng thành nút ngay trong thẻ ca — bấm rồi chọn người thay, lý do ghi sẵn.
  const [absent, setAbsent] = useState<RosterRole | null>(null);
  // Cửa sổ gọn 09/11: một vai một lúc (ô chạm Host / Trợ), Dời ca mở từ ⋯.
  const [roleTab, setRoleTab] = useState<RosterRole>(() => (!shift.hostId || shift.coHostId ? "host" : "co_host"));
  const [moving, setMoving] = useState(false);
  // Ca đã chốt không gắn ca mở nào có lượt đăng ký (ca nhập từ sheet, chốt lẻ…) ⇒ hiện luôn mọi người, không để trống "Chưa ai đăng ký".
  const [everyone, setEveryone] = useState(shift.kind === "session" && shift.registrants.length === 0);
  // 04/12: ô gõ tên — đang gõ thì tìm trong MỌI người (cả chưa đăng ký), không cần bấm "Xem cả … người chưa đăng ký".
  const [query, setQuery] = useState("");
  const q = foldVi(query.trim());
  const matches = (id: string) => {
    const t = talentById.get(id);
    return !!t && [talentShortName(t), t.name, t.nickname].some((v) => !!v && foldVi(v).includes(q));
  };

  const past = shift.date < getTodayDate();
  // 08/12 (0248): xếp người được ở mọi ngày; `past` chỉ còn khoá dời / huỷ ca và "Host rút" (mở tìm người).
  const lockedPeople = readOnly || shift.segmented;
  // Xếp người theo đoạn (0233): ca đã lên lịch. Ca đã chia đoạn thì đây là chỗ đổi người (đổi cả ca bị DB chặn).
  const canSegment = shift.kind === "session" && !!shift.session && !readOnly && !!onSaveSegments;
  const [segOpen, setSegOpen] = useState(!!openSegments);
  const segSummary = shift.session && shift.segmented
    ? effectiveSegments(shift.session)
        .slice()
        .sort((a, b) => (a.role === b.role ? a.fromMin - b.fromMin : a.role === "host" ? -1 : 1))
        .map((g) => `${g.role === "host" ? "Host" : "Trợ"} ${nm(g.talentId)} ${clockAtOffset(shift.session!, g.fromMin)}–${clockAtOffset(shift.session!, g.toMin)}`)
    : [];
  const canMove = !readOnly && !past && !shift.hasData;
  const cost = shiftCost(shift, talents, history);
  // Mốc hoà vốn (06/12): chỉ account % NMV, chỉ người xem được rate (showCost). Một số ở đầu ngăn + tooltip từng người — không thêm cột.
  const hrs = shiftHours(shift);
  const beOn = showCost && revPerGmv > 0 && hrs > 0;
  const bePerHour = (amount: number) => (amount / hrs + companyPerHour) / revPerGmv;
  const otherCost = (role: RosterRole) => {
    const other = role === "host" ? shift.coHostId : shift.hostId;
    return other ? plannedCost(talents.find((t) => t.id === other), history, role === "host" ? "co_host" : "host", shift.date, hrs, shift.startTime) : { amount: 0, hourly: true, missing: role === "co_host" };
  };

  const roleBlock = (role: RosterRole) => {
    const cur = role === "host" ? shift.hostId : shift.coHostId;
    // 09/11: chỉ gợi ý trong nhóm đã đăng ký ca này, rồi mới áp luật (bận / quá giờ tuần) + chế độ xếp hạng. "Xem cả người chưa đăng ký" là lối thoát.
    const full = rankCandidates(shift, role, ctx, analysis);
    const list = q ? full.filter((c) => matches(c.talentId)) : everyone ? full : full.filter((c) => c.registered);
    const unregistered = full.length - full.filter((c) => c.registered).length;
    const ok = list.filter((c) => !c.blocked);
    const blocked = list.length - list.filter((c) => !c.blocked).length;
    return (
      <section className="space-y-2" aria-label={role === "host" ? "Host" : "Trợ live"}>
        {/* Tên người đang xếp đã ở ô chạm vai phía trên (09/11) — dòng này chỉ còn thao tác với người đó. */}
        <div className="flex items-baseline justify-end gap-2 empty:hidden">
          {cur && !lockedPeople && (
            <span className="flex gap-1.5">
              {shift.kind === "session" && !past && (
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={absent === role}
                  onClick={() => setAbsent(absent === role ? null : role)}
                  className={`text-xs font-bold px-2 py-1 rounded-lg border ${absent === role ? "border-[var(--accent)] text-[var(--text)] bg-[var(--accent)]/10" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                >
                  Người này báo nghỉ
                </button>
              )}
              {shift.kind === "session" && role === "host" && !past && !!shift.finalSlotId && onRelease && (
                <button type="button" disabled={busy} onClick={() => onRelease(shift, "host")} className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] px-2 py-1 rounded-lg border border-[var(--border)]">
                  Host rút · mở tìm người
                </button>
              )}
              {(shift.kind === "open" || role === "co_host") && (
                <button type="button" disabled={busy} onClick={() => onAssign(shift, role, undefined)} className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] px-2 py-1 rounded-lg border border-[var(--border)]">
                  Bỏ người
                </button>
              )}
            </span>
          )}
        </div>
        {role === "co_host" && onNoAssistant && !readOnly && !shift.segmented && (
          <button
            type="button"
            disabled={busy || !!noAssistantBlock(shift)}
            aria-pressed={!!shift.noAssistant}
            onClick={() => onNoAssistant(shift, !shift.noAssistant)}
            title="Ca không có trợ live thì OPS giao ca. Gắn thẻ này để ca được công bố mà không bị tính là thiếu trợ."
            className={`w-full flex items-center gap-2 text-left text-xs font-black px-3 py-2.5 rounded-xl ${keyActionCls(!!shift.noAssistant)}`}
          >
            <UserX className="w-4 h-4 shrink-0" />
            No Asst — ca chủ ý không có trợ live{noAssistantBlock(shift) ? ` (${noAssistantBlock(shift)})` : shift.noAssistant ? " (đang bật, bấm để gỡ)" : cur ? ` (bỏ ${nm(cur)})` : ""}
          </button>
        )}
        {absent === role && cur && <p className="text-2xs text-[var(--accent-text)]">Chọn người thay {nm(cur)} bên dưới — lý do "Báo nghỉ" ghi sẵn vào nhật ký, cả hai người nhận thông báo.</p>}
        {!lockedPeople && (
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] focus-within:border-[var(--accent)]">
            <Search className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  setQuery("");
                } else if (e.key === "Enter" && ok.length === 1 && !busy) {
                  // Gõ ra đúng một người xếp được ⇒ Enter là xếp luôn.
                  onAssign(shift, role, ok[0].talentId, absent === role && cur ? `Báo nghỉ: ${nm(cur)}` : undefined);
                  setQuery("");
                }
              }}
              placeholder={`Nhập tên ${role === "host" ? "host" : "trợ live"} để tìm (cả người chưa đăng ký)`}
              aria-label={`Tìm ${role === "host" ? "host" : "trợ live"} theo tên`}
              className="flex-1 min-w-0 bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 rounded"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} className="text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Xoá ô tìm">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
        )}
        {!lockedPeople && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-2xs text-[var(--text-muted)] border-b border-[var(--border)]">
                  <th className="py-1.5 pr-2 font-semibold">
                    <span className="inline-flex items-center gap-1" title={`${MODES.find((m) => m.key === ctx.mode)?.hint ?? ""} Không xếp người bận ca trùng giờ / quá ${ctx.rules.maxWeekHours}h tuần.`}>
                      Người <Info className="w-3 h-3" />
                    </span>
                  </th>
                  {showCost && <th className={`py-1.5 px-1 font-semibold text-right ${ctx.mode === "cost" ? "text-[var(--accent-text)]" : ""}`} title="Chi phí cast của CẢ CA này = rate/giờ × số giờ.">Cast ca này</th>}
                  {role === "host" && <th className={`py-1.5 px-1 font-semibold text-right ${ctx.mode === "gmv" ? "text-[var(--accent-text)]" : ""}`} title="GMV/giờ thật của host ở đúng kênh của ca này, 90 ngày. % = cast/giờ ÷ GMV/giờ (cần ≥ 3 ca). Số nhỏ = số ca làm căn cứ.">GMV/giờ</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {ok.map((c) => (
                  <CandidateRow
                    key={c.talentId}
                    c={c}
                    role={role}
                    name={nm(c.talentId)}
                    showCost={showCost}
                    beIf={beOn && !c.cost.missing && !otherCost(role).missing ? bePerHour(c.cost.amount + otherCost(role).amount) : undefined}
                    hours={shiftHours(shift)}
                    maxWeek={ctx.rules.maxWeekHours}
                    warnWeek={ctx.rules.warnWeekHours}
                    busy={busy}
                    onPick={() => {
                      onAssign(shift, role, c.talentId, absent === role && cur ? `Báo nghỉ: ${nm(cur)}` : undefined);
                      setQuery("");
                    }}
                  />
                ))}
              </tbody>
            </table>
            {ok.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] py-2">
                {q ? (blocked > 0 ? `Không ai tên "${query.trim()}" xếp được — xem lý do bên dưới.` : `Không thấy ai tên "${query.trim()}".`) : everyone ? "Không còn ai rảnh và đủ điều kiện." : shift.registrants.length === 0 ? "Chưa ai đăng ký ca này." : "Người đã đăng ký đều đang bận hoặc không đủ điều kiện."}
              </p>
            )}
          </div>
        )}
        {!lockedPeople && blocked > 0 && (
          <details key={q ? "q" : "all"} open={!!q} className="text-2xs text-[var(--text-faint)]">
            <summary className="cursor-pointer">{q ? `${blocked} người khớp tên nhưng không xếp được` : `Ẩn ${blocked} người không xếp được — xem lý do`}</summary>
            <ul className="mt-1 space-y-0.5">
              {list
                .filter((c) => c.blocked)
                .map((c) => (
                  <li key={c.talentId}>
                    <span className="font-semibold text-[var(--text-muted)]">{nm(c.talentId)}</span> · {c.blocked}
                  </li>
                ))}
            </ul>
          </details>
        )}
        {!lockedPeople && !q && (everyone || unregistered > 0) && (
          <button type="button" onClick={() => setEveryone((v) => !v)} className="text-2xs font-bold text-[var(--accent-text)] hover:underline">
            {everyone ? "Chỉ hiện người đã đăng ký" : `Xem cả ${unregistered} người chưa đăng ký`}
          </button>
        )}
      </section>
    );
  };

  return (
    <>
    <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
    <aside className="fixed inset-y-0 right-0 z-50 w-full sm:w-[540px] bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl flex flex-col" aria-label="Chi tiết ca">
      <div className="p-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-2xs font-semibold text-[var(--accent-text)]">
            {dayLabel(shift.date)} · {shift.kind === "open" ? (shift.drafted ? "Ca mở · đang nháp" : "Ca mở · chưa xếp") : "Đã lên lịch"}
          </p>
          <h3 className="text-lg font-black text-[var(--text)] flex flex-wrap items-center gap-2">
            {shift.brandName} <PlatformChip platform={shift.platform} />
            <span className="font-mono">{shift.startTime}–{shift.endTime}</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            Phòng {shift.studioName || "chưa đặt"} · {fmtH(shiftHours(shift))} giờ
            {showCost && (cost.amount > 0 || cost.missing) && (
              <>
                {" "}· Chi phí người: <b className="text-[var(--text)]">{cost.amount > 0 ? fmtVndShort(cost.amount) : "—"}</b>
                {cost.missing && " (có người chưa có rate)"}
              </>
            )}
            {beOn && shift.hostId && !cost.missing && cost.amount > 0 && (
              <span title="GMV/giờ để doanh thu agency của ca = công host + trợ đang xếp (theo giờ lịch). Rê chuột vào cột Cast của từng người để xem mốc nếu xếp người đó.">
                {" "}· Hoà vốn <b className="text-[var(--accent-text)] tabular-nums">{fmtVndShort(bePerHour(cost.amount))}/giờ</b>
              </span>
            )}
          </p>
          {shift.kind === "open" && shift.registrants.length > 0 && (
            <p className="text-xs text-[var(--success)]">Đã đăng ký: {shift.registrants.map(nm).join(", ")}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <MoreMenu
            items={[
              ...(onFinalizeNow && !readOnly && shift.kind === "open" && !!shift.hostId
                ? [{ label: "Chốt ngay ca này (không đợi công bố tuần)", onClick: () => onFinalizeNow(shift), disabled: busy }]
                : []),
              ...(canMove ? [{ label: moving ? "Ẩn dời ca" : "Dời ca", onClick: () => setMoving((v) => !v) }] : []),
              ...(!readOnly && !past && !shift.hasData && (shift.kind === "session" || shift.kind === "open")
                ? [{ label: shift.kind === "open" ? (shift.planId ? "Huỷ ca mở này (ca của kế hoạch tháng)" : "Bỏ ca này (ca thêm, chưa có người)") : "Huỷ ca — vẫn hiện gạch ngang trên lịch gửi brand", onClick: () => onRemove(shift), danger: true, disabled: busy }]
                : [])
            ]}
          />
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {issues.length > 0 ? (
          <ul className="space-y-1.5">
            {issues.map((i, idx) => (
              <li key={idx} className={`text-xs px-2.5 py-1.5 rounded-lg border ${SEV_CLASS[i.severity]}`}>
                {i.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs px-2.5 py-1.5 rounded-lg border bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/30">Ca này không phạm luật nào.</p>
        )}
        {shift.segmented && segSummary.length > 0 && (
          <p className="text-xs text-[var(--text)]">
            <b>Chia đoạn:</b> {segSummary.join(" · ")}
            {!canSegment && <span className="block text-[var(--text-muted)]">Đổi người theo đoạn ở Cửa sổ Ca Live.</span>}
          </p>
        )}
        {past && !readOnly && (
          <p className="text-xs text-[var(--warning)]">
            {shift.kind === "open" ? "Ca đã qua: chọn người xong bấm Chốt ngay thì mới tính công." : "Ca đã qua: đổi người là đổi công của ca, không gửi tin."}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vai">
          {(["host", "co_host"] as const).map((r) => {
            const id = r === "host" ? shift.hostId : shift.coHostId;
            return (
              <button key={r} type="button" aria-pressed={roleTab === r} onClick={() => setRoleTab(r)} className={`min-h-9 px-3 rounded-xl border text-xs font-bold ${roleTab === r ? "seg-on" : "border-[var(--border)] text-[var(--text)]"}`}>
                {r === "host" ? "Host" : "Trợ"} · {id ? nm(id) : r === "co_host" && shift.noAssistant ? <span className="text-[var(--warning)]">No Asst</span> : <span className="text-[var(--danger)]">chưa có</span>}
              </button>
            );
          })}
        </div>
        {canSegment && shift.session && (
          segOpen ? (
            <StaffSegmentsEditor
              session={shift.session}
              talents={talents as Talent[]}
              allSessions={(sessions ?? []) as LiveSession[]}
              onSave={(segs, reason) => onSaveSegments!(shift, segs, reason)}
              onClose={() => setSegOpen(false)}
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setSegOpen(true)}
              className={`w-full flex items-center gap-2 text-left text-xs font-black px-3 py-2.5 rounded-xl ${keyActionCls()}`}
            >
              <Users className="w-4 h-4 shrink-0" />
              {shift.segmented ? "Sửa người theo đoạn" : "Xếp người theo đoạn (vd host A 18–20h, host B 20–22h)"}
            </button>
          )
        )}
        {shift.kind === "open" && !readOnly && shift.hostId && onFinalizeNow && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onFinalizeNow(shift, true)}
            title="Đoạn người gắn vào phiên nên ca được chốt trước, rồi mở bảng chia đoạn."
            className={`w-full flex items-center gap-2 text-left text-xs font-black px-3 py-2.5 rounded-xl ${keyActionCls()}`}
          >
            <Users className="w-4 h-4 shrink-0" />
            Xếp người theo đoạn (chốt ca rồi chia, vd host A 18–20h, host B 20–22h)
          </button>
        )}
        {!lockedPeople && onMode && (
          <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1 text-xs font-bold w-fit" role="group" aria-label="Ưu tiên khi gợi ý người">
            {MODES.map((m) => (
              <button key={m.key} type="button" title={m.hint} aria-pressed={ctx.mode === m.key} onClick={() => onMode(m.key)} className={`px-3 py-1.5 rounded-lg ${ctx.mode === m.key ? "seg-on" : "text-[var(--text-muted)]"}`}>
                {m.label}
              </button>
            ))}
          </div>
        )}
        {!shift.segmented && roleBlock(roleTab)}

        <HistoryTimeline shift={shift} rows={log ?? []} nameOf={nm} busy={busy} onRestore={lockedPeople ? undefined : (r, id) => onAssign(shift, r, id)} />



        {canMove && moving && (
          <section className="space-y-2 border-t border-[var(--border)] pt-4">
            <h4 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
              <CalendarClock className="w-4 h-4" /> Dời ca
            </h4>
            <div className="flex flex-wrap items-end gap-2 text-xs">
              <label className="flex flex-col gap-1">
                Ngày
                <input type="date" value={moveDate} min={getTodayDate()} onChange={(e) => setMoveDate(e.target.value)} className="px-2 py-1.5 rounded-lg bg-[var(--surface-base)] border border-[var(--border)] text-[var(--text)]" />
              </label>
              <label className="flex flex-col gap-1">
                Bắt đầu
                <input type="time" value={moveStart} onChange={(e) => setMoveStart(e.target.value)} className="px-2 py-1.5 rounded-lg bg-[var(--surface-base)] border border-[var(--border)] text-[var(--text)]" />
              </label>
              <label className="flex flex-col gap-1">
                Kết thúc
                <input type="time" value={moveEnd} onChange={(e) => setMoveEnd(e.target.value)} className="px-2 py-1.5 rounded-lg bg-[var(--surface-base)] border border-[var(--border)] text-[var(--text)]" />
              </label>
              <button
                type="button"
                disabled={busy || (moveDate === shift.date && moveStart === shift.startTime && moveEnd === shift.endTime) || !moveStart || !moveEnd || moveStart === moveEnd}
                onClick={() => onMove(shift, { date: moveDate, startTime: moveStart, endTime: moveEnd })}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] font-bold disabled:opacity-40"
              >
                Dời
              </button>
            </div>
            <p className="text-2xs text-[var(--text-muted)]">
              {shift.kind === "open" ? "Ca chưa có người chốt: dời thẳng, người đã đăng ký vẫn giữ." : "Ca đã lên lịch: phải ghi lý do; host/trợ nhận thông báo đổi giờ và phải bấm Đã xem lại."}
            </p>
          </section>
        )}
      </div>
    </aside>
    </>
  );
};

const CandidateRow: React.FC<{ c: Candidate; role: RosterRole; name: string; showCost: boolean; beIf?: number; hours: number; maxWeek: number; warnWeek: number; busy: boolean; onPick: () => void }> = ({
  c,
  role,
  name,
  showCost,
  beIf,
  hours,
  maxWeek,
  warnWeek,
  busy,
  onPick
}) => {
  const after = c.weekHours + hours;
  return (
    <tr className="border-b border-[var(--border-muted)] align-middle">
      <td className="py-1.5 pr-2">
        <span className="font-bold text-[var(--text)]">{name}</span>
        {c.registered && <span className="ml-1.5 text-2xs font-bold text-[var(--success)]">đã đăng ký</span>}
        <span className="block text-2xs text-[var(--text-faint)] whitespace-nowrap" title="Số ca đã làm ở kênh này trong 90 ngày · giờ đã xếp trong tuần (sau ca này: giờ / mức tối đa)">
          <span className={c.famHost + c.famCo > 0 ? "" : "text-[var(--danger)]"}>{role === "host" ? c.famHost : c.famCo} ca ở kênh</span>
          {(role === "host" ? c.famCo : c.famHost) > 0 && ` (+${role === "host" ? c.famCo : c.famHost} ${role === "host" ? "trợ" : "host"})`} · tuần{" "}
          <span className={after > warnWeek ? "text-[var(--warning)] font-bold" : ""} title={`Sau ca này: ${fmtH(after)}h / ${maxWeek}h`}>{fmtH(c.weekHours)}h</span>
        </span>
        {c.issues.length > 0 && <span className="block text-2xs text-[var(--warning)]">{c.issues.join(" · ")}</span>}
      </td>
      {showCost && (
        <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap" title={(c.cost.missing ? "Chưa có rate" : c.cost.hourly && hours > 0 ? `${fmtVndShort(c.cost.amount / hours)}/giờ × ${fmtH(hours)} giờ` : "Rate theo phiên") + (beIf ? ` · Hoà vốn nếu xếp ${name}: ${fmtVndShort(beIf)}/giờ` : "")}>
          {c.cost.missing ? <span className="text-2xs text-[var(--text-faint)]">chưa có rate</span> : fmtVndShort(c.cost.amount)}
          {!c.cost.missing && c.cost.hourly && hours > 0 && <span className="block text-2xs text-[var(--text-faint)]">{fmtVndShort(c.cost.amount / hours)}/giờ</span>}
        </td>
      )}
      {role === "host" && (
        <td
          className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap"
          title={
            c.chGmv
              ? `${c.chGmv.n} ca host ở kênh này làm căn cứ${c.chGmv.n < 3 ? " — chưa đủ 3 ca nên chưa tính cast %" : ""}${c.perf ? ` · Hiệu suất ×${fmtFixed(c.perf.index, 2)} so với kỳ vọng kênh × khung giờ (${c.perf.n} ca)` : ""}`
              : "Chưa có ca host có GMV ở kênh này trong 90 ngày"
          }
        >
          {c.chGmv ? fmtVndShort(c.chGmv.gmvPerHour) : "—"}
          {c.castPct !== undefined && showCost && <span className="block text-2xs text-[var(--text-muted)]">cast {fmtFixed(c.castPct * 100, 1)}%</span>}
          {c.chGmv && c.chGmv.n < 3 && <span className="block text-2xs text-[var(--text-faint)]">mới {c.chGmv.n} ca</span>}
        </td>
      )}
      <td className="py-1.5 pl-1 text-right">
        <button type="button" disabled={busy} onClick={onPick} className="px-2.5 py-1 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40">
          Xếp
        </button>
      </td>
    </tr>
  );
};
