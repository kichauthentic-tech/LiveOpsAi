import React, { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { PlatformChip } from "../common/PlatformChip";
import { InfoDot } from "../common/InfoDot";
import { foldVi } from "../ui/SearchSelect";
import { addDays, getTodayDate } from "../../lib/dateUtils";
import type { RosterChange } from "../../lib/db/roster";
import { filterOfKind, groupChangeLog, type ChangeBody, type ChangeFilter, type LogItem, type PersonRef, type RoleChange } from "../../lib/roster/changeLog";
import type { PersonColor } from "../../lib/roster/personColor";
import type { LiveSession } from "../../types";
import { PersonPill } from "./PersonPill";
import { dayLabel } from "./ShiftPanel";

// Nhật ký đổi lịch 30 ngày (thiết kế lại 09/12): ngày sửa → ca → từng lần đổi. Tên tô đúng màu như trên lưới; người cũ mờ,
// người mới rõ; bấm vào ca là mở bảng Chi tiết ca.

const FILTERS: { key: ChangeFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "people", label: "Đổi người" },
  { key: "move", label: "Dời giờ" },
  { key: "reopen", label: "Mở lại ca" }
];
const PAGE = 100;
const clock = (iso: string) => new Date(iso).toTimeString().slice(0, 5);
const roleName = (r: RoleChange["role"]) => (r === "host" ? "Host" : "Trợ");
const segBtn = (on: boolean) => `px-2.5 py-1 rounded-lg whitespace-nowrap ${on ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`;
const groupCls = "flex flex-wrap items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold";

interface Props {
  changes: RosterChange[] | null;
  sessions: readonly LiveSession[];
  nameOf: (id: string) => string;
  colorOf?: (id: string) => PersonColor | undefined;
  editorOf?: (profileId: string) => string | undefined;
  /** Mở ngăn chi tiết của ca. */
  onOpenShift?: (session: LiveSession) => void;
}

export const ChangeLogPanel: React.FC<Props> = ({ changes, sessions, nameOf, colorOf, editorOf, onOpenShift }) => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ChangeFilter>("all");
  const [brand, setBrand] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const byId = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);
  const refName = (p: PersonRef | undefined) => (p?.id ? nameOf(p.id) : p?.name) ?? "";

  const brands = useMemo(() => [...new Set((changes ?? []).map((c) => (c.sessionId ? byId.get(c.sessionId)?.brandName : undefined)).filter((b): b is string => !!b))].sort(), [changes, byId]);
  const q = foldVi(query.trim());
  const found = (changes ?? []).filter((c) => {
    if (filter !== "all" && filterOfKind(c.kind) !== filter) return false;
    const s = c.sessionId ? byId.get(c.sessionId) : undefined;
    if (brand !== "all" && s?.brandName !== brand) return false;
    if (!q) return true;
    const people = JSON.stringify([c.before, c.after]).match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? [];
    const names = [...people, ...(c.kind === "segments" ? Object.keys((c.after.people ?? {}) as object) : [])].map(nameOf);
    const hay = [s?.brandName, s?.platform, s && dayLabel(s.date), s?.startTime, c.reason, c.changedBy && editorOf?.(c.changedBy), ...names, c.before.host_name, c.after.host_name, c.before.co_host_name, c.after.co_host_name];
    return foldVi(hay.filter(Boolean).join(" ")).includes(q);
  });

  // Phân trang theo lần đổi; ngày cuối của trang có thể còn tiếp ở "Xem thêm".
  const days = groupChangeLog(found.slice(0, limit));
  const today = getTodayDate();
  const dayTitle = (d: string) => (d === today ? `Hôm nay · ${dayLabel(d)}` : d === addDays(today, -1) ? `Hôm qua · ${dayLabel(d)}` : dayLabel(d));

  const pill = (p: PersonRef | undefined, old = false) =>
    p ? (
      <span className={`inline-block min-w-16 max-w-36 ${old ? "opacity-45" : ""}`}>
        <PersonPill name={refName(p)} color={p.id ? colorOf?.(p.id) : undefined} />
      </span>
    ) : (
      <span className="inline-block min-w-16 rounded-full border border-dashed border-[var(--text-faint)] px-1.5 py-0.5 text-center text-2xs font-bold text-[var(--text-faint)]">TRỐNG</span>
    );
  const label = (text: string) => <span className="w-8 shrink-0 text-2xs font-bold text-[var(--text-muted)]">{text}</span>;
  const tag = (text: string) => <span className="rounded-md bg-[var(--surface-elevated)] px-1.5 text-2xs font-black text-[var(--text)]">{text}</span>;

  const body = (b: ChangeBody) => {
    if (b.type === "move") {
      return (
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          {tag("Dời giờ")}
          <span className="text-[var(--text-muted)]">
            {dayLabel(b.from.date)} {b.from.start}
          </span>
          <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" aria-label="sang" />
          <b className="text-[var(--text)]">
            {dayLabel(b.to.date)} {b.to.start}–{b.to.end}
          </b>
        </div>
      );
    }
    if (b.type === "segments") {
      return (
        <div className="space-y-1">
          {tag(b.people.length ? "Xếp theo đoạn" : "Bỏ chia đoạn")}
          {b.people.map((x) => (
            <div key={x.talentId} className="flex items-center gap-1.5">
              {pill({ id: x.talentId })}
              <span className="text-2xs text-[var(--text-muted)] tabular-nums">{x.stand}</span>
            </div>
          ))}
        </div>
      );
    }
    if (b.type === "reopen") {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {tag(b.roles.length ? "Mở lại ca huỷ" : "Mở lại ca huỷ, chờ xếp người")}
          {b.roles.map((r) => (
            <React.Fragment key={r.role}>
              {label(roleName(r.role))}
              {pill(r.to)}
            </React.Fragment>
          ))}
        </div>
      );
    }
    if (b.roles.length === 0) return <span className="text-[var(--text-muted)]">Lưu lại, không đổi người</span>;
    return (
      <div className="space-y-1">
        {b.roles.map((r) => (
          <div key={r.role} className="flex flex-wrap items-center gap-1.5">
            {label(roleName(r.role))}
            {pill(r.from, true)}
            <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" aria-label="đổi thành" />
            {pill(r.to)}
            {b.released && !r.to && tag("Rút, đang tìm người")}
          </div>
        ))}
      </div>
    );
  };

  const line = (it: LogItem) => {
    const editor = it.changedBy ? editorOf?.(it.changedBy) : undefined;
    return (
      <li key={it.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-x-2">
        <time className="pt-0.5 font-mono text-2xs text-[var(--text-muted)]">{clock(it.at)}</time>
        <div className="min-w-0">
          {body(it.body)}
          {(it.reason || it.times > 1) && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-2xs text-[var(--text-muted)]">
              {it.reason && <span className="rounded-md border border-[var(--warning)]/50 bg-[var(--warning)]/10 px-1.5 font-bold text-[var(--warning)]">{it.reason}</span>}
              {it.times > 1 && <span title="Số lần lưu giống hệt nhau liền nhau">lưu {it.times} lần</span>}
            </p>
          )}
        </div>
        {/* Người đổi ở cột phải để mỗi lần đổi chỉ cao một dòng. */}
        <span title={editor ? `${editor} đổi` : undefined} className="max-w-20 truncate pt-0.5 text-right text-2xs text-[var(--text-faint)] sm:max-w-32">
          {editor}
        </span>
      </li>
    );
  };

  return (
    <section className="space-y-3 border-t border-[var(--border)] pt-4 text-xs">
      <h4 className="flex items-center gap-1 text-sm font-black text-[var(--text)]">
        Nhật ký đổi lịch (30 ngày)
        <InfoDot label="Nhật ký ghi những gì">Ghi các lần đổi ca đã chốt qua Điều Phối, và đổi ca chưa diễn ra từ Cửa sổ ca, Lịch hay Kế Hoạch Tháng. Lý do mặc định không hiện. Lịch sử cả lúc còn nháp xem ở bảng Chi tiết ca.</InfoDot>
      </h4>
      {changes === null && <p className="text-[var(--text-muted)]">Đang tải…</p>}
      {changes && changes.length === 0 && <p className="text-[var(--text-muted)]">Chưa có lần đổi nào.</p>}
      {changes && changes.length > 0 && (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
            placeholder="Tìm theo tên người, brand, ngày ca, lý do"
            aria-label="Tìm trong nhật ký đổi lịch"
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface-base)] border border-[var(--border)] text-[var(--text)]"
          />
          <div className="flex flex-wrap items-center gap-2">
            <div className={groupCls} role="group" aria-label="Loại thay đổi">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setLimit(PAGE); }} className={segBtn(filter === f.key)}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className={groupCls} role="group" aria-label="Brand">
              {["all", ...brands].map((b) => (
                <button key={b} type="button" aria-pressed={brand === b} onClick={() => { setBrand(b); setLimit(PAGE); }} className={segBtn(brand === b)}>
                  {b === "all" ? "Mọi brand" : b}
                </button>
              ))}
            </div>
            <span className="ml-auto text-2xs text-[var(--text-muted)] tabular-nums">{found.length} lần đổi</span>
          </div>
          {found.length === 0 && <p className="text-[var(--text-muted)]">Không có lần đổi nào khớp.</p>}
          {days.map((d) => (
            <div key={d.day} className="space-y-1">
              <p className="flex items-baseline justify-between gap-2 font-black text-[var(--text)]">
                {dayTitle(d.day)}
                <span className="text-2xs font-bold text-[var(--text-muted)] tabular-nums">{d.shifts.length} ca</span>
              </p>
              <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                {d.shifts.map((sh) => {
                  const s = sh.sessionId ? byId.get(sh.sessionId) : undefined;
                  const head = s ? (
                    <>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <b className="text-[var(--text)]">{s.brandName}</b>
                        <PlatformChip platform={s.platform} />
                      </span>
                      <span className="block text-[var(--text-muted)] tabular-nums">
                        {dayLabel(s.date)} · {s.startTime}
                      </span>
                    </>
                  ) : (
                    <span className="text-[var(--text-muted)]">Ca đã xoá</span>
                  );
                  return (
                    <li key={sh.key} className="grid gap-x-3 gap-y-1.5 px-3 py-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                      {s && onOpenShift && s.status !== "Cancelled" ? (
                        <button type="button" onClick={() => onOpenShift(s)} title="Mở chi tiết ca" className="-mx-1.5 -my-1 self-start rounded-lg px-1.5 py-1 text-left hover:bg-[var(--surface-hover)]">
                          {head}
                        </button>
                      ) : (
                        <div>{head}</div>
                      )}
                      <ol className="space-y-2">{sh.items.map(line)}</ol>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {found.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE * 2)} className="w-full rounded-xl border border-[var(--border)] py-2 font-bold text-[var(--accent-text)] hover:bg-[var(--surface-hover)]">
              Xem thêm {found.length - limit} lần đổi cũ hơn
            </button>
          )}
        </>
      )}
    </section>
  );
};
