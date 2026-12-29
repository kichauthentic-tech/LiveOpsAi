import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Image as ImageIcon, Users } from "lucide-react";
import { toBlob } from "html-to-image";
import type { Brand, LiveSession, ShiftRegistration, ShiftSlot } from "../types";
import { addDays, getTodayDate, isoWeekStart } from "../lib/dateUtils";
import { fetchRosterDrafts } from "../lib/db/roster";
import { fmtDateVn } from "../lib/format";
import { DAY_PART_LABEL, dayPartOf, type DayPart } from "../lib/talent/myShifts";
import { buildRosterShifts, type DraftAssignment } from "../lib/roster/rules";
import { buildVacancies, filterVacancies, vacancyText, type NeedFilter, type Vacancy } from "../lib/roster/vacancies";
import { getBrandTheme } from "../lib/brandTheme";
import { errorMessage } from "../lib/errorMessage";
import { useToast } from "../hooks/useToast";
import { BrandLogo } from "./ui/BrandLogo";
import { PlatformLogo } from "./ui/PlatformLogo";
import { PageHeader } from "./common/PageHeader";

// Ca thiếu người (01/12) — module riêng ở nhóm "Kế hoạch": mọi ca còn thiếu Host / Trợ live, trình bày NHƯ THẺ "Ca đang mở" của talent
// (cùng chip tháng · tuần · buổi · brand, cùng thẻ ngày + ô ca) để ops cap ảnh gửi nhóm Zalo kêu gọi đăng ký, và bấm ô ca là nhảy tới ca
// đó ở Điều Phối Lịch Live để chọn người. "Thiếu" cùng định nghĩa với nhãn talent thấy (src/lib/roster/vacancies.ts).

const WEEKDAY = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const weekday = (date: string) => WEEKDAY[new Date(`${date}T00:00:00`).getDay()];
const dm = (date: string) => `${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
const monthLabel = (ym: string) => `Tháng ${Number(ym.slice(5))}`;
const PARTS: DayPart[] = ["morning", "afternoon", "evening"];
const HORIZON_DAYS = 120;
const pill = (on: boolean) =>
  `shrink-0 min-h-9 px-3 rounded-full text-sm font-bold border transition-colors ${
    on ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-contrast)]" : "bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
  }`;
const NEED_LABEL = { all: "Cả hai", host: "Cần host", co_host: "Cần trợ live" } as const;

interface Props {
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  shiftRegistrations: ShiftRegistration[];
  brands: Brand[];
  /** Nhảy tới ca ở Điều Phối Lịch Live (cùng cửa `rosterDoor` của App). */
  onOpenRoster?: (date: string, slotId?: string) => void;
  /** Mở sẵn tháng này (nút "Ca thiếu người" ở Điều Phối truyền tháng đang xem). Tháng không còn ca thiếu thì về tháng đầu có ca. */
  startMonth?: string;
}

export default function OpenVacanciesBoard({ sessions, shiftSlots, shiftRegistrations, brands, onOpenRoster, startMonth }: Props) {
  const today = getTodayDate();
  const { showToast } = useToast();
  const [drafts, setDrafts] = useState<DraftAssignment[]>([]);
  const [draftsErr, setDraftsErr] = useState<string | null>(null);
  const [monthPick, setMonthPick] = useState<string | null>(startMonth ?? null);
  const [weekPick, setWeekPick] = useState<string>("all");
  const [part, setPart] = useState<DayPart | "all">("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [need, setNeed] = useState<NeedFilter>("all");
  const [includeUnplanned, setIncludeUnplanned] = useState(true);
  const [busy, setBusy] = useState(false);
  const shotRef = useRef<HTMLDivElement>(null);

  // Nháp xếp người quyết định ca mở nào "đã được trainer xử lý" (0211) — đọc một lần khi mở màn.
  useEffect(() => {
    let alive = true;
    fetchRosterDrafts()
      .then((d) => alive && setDrafts(d))
      .catch((e) => alive && setDraftsErr(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, []);

  const horizon = useMemo(() => addDays(today, HORIZON_DAYS), [today]);
  const all = useMemo(() => {
    const shifts = buildRosterShifts(sessions, shiftSlots, drafts, shiftRegistrations, today, horizon);
    return buildVacancies(shifts, { today, from: today, to: horizon, includeUnplanned });
  }, [sessions, shiftSlots, drafts, shiftRegistrations, today, horizon, includeUnplanned]);

  const brandKeyOf = (v: Vacancy) => v.brandName;
  const months = useMemo(() => [...new Set(all.map((v) => v.date.slice(0, 7)))].sort(), [all]);
  const month = monthPick && months.includes(monthPick) ? monthPick : months[0] ?? today.slice(0, 7);
  const inMonth = all.filter((v) => v.date.startsWith(month));
  const byNeed = filterVacancies(inMonth, need, "all");
  const byPart = (v: Vacancy) => part === "all" || dayPartOf(v.startTime) === part;
  const byBrand = (v: Vacancy) => brandFilter === "all" || brandKeyOf(v) === brandFilter;
  const byWeek = (v: Vacancy) => weekPick === "all" || isoWeekStart(v.date) === weekPick;
  const monthWeeks = [...new Set(byNeed.map((v) => isoWeekStart(v.date)))].sort();
  const weekRange = (ws: string) => {
    const from = ws < `${month}-01` ? `${month}-01` : ws < today ? today : ws;
    const end = addDays(ws, 6);
    const to = end.slice(0, 7) === month ? end : byNeed.map((v) => v.date).filter((d) => isoWeekStart(d) === ws).sort().pop() ?? end;
    return from === to ? `${weekday(from).replace("Chủ nhật", "CN").replace("Thứ ", "T")} ${dm(from)}` : `${dm(from)} – ${dm(to)}`;
  };
  const brandNames = [...new Set(byNeed.map(brandKeyOf))].sort((a, b) => a.localeCompare(b, "vi"));
  const shown = byNeed.filter((v) => byWeek(v) && byPart(v) && byBrand(v));
  const dates = [...new Set(shown.map((v) => v.date))].sort();
  const filtered = weekPick !== "all" || part !== "all" || brandFilter !== "all" || need !== "all";

  const title = `Ca ${need === "host" ? "cần host" : need === "co_host" ? "cần trợ live" : "cần người"} · ${weekPick === "all" ? monthLabel(month) : `tuần ${weekRange(weekPick)}`}`;
  const link = typeof window !== "undefined" ? `${window.location.origin}/nhan-su-ca` : undefined;

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(vacancyText(shown, title, link));
      showToast("Đã copy chữ — dán vào nhóm Zalo", "success");
    } catch {
      showToast("Trình duyệt chặn copy — thử lại bằng Chrome/Safari bản mới");
    }
  };
  const copyImage = async () => {
    const node = shotRef.current;
    if (!node || busy) return;
    setBusy(true);
    try {
      const bg = getComputedStyle(document.body).backgroundColor || "#ffffff";
      const blob = await toBlob(node, { pixelRatio: 2, backgroundColor: bg, cacheBust: true });
      if (!blob) throw new Error("Không tạo được ảnh");
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("Đã copy ảnh — dán vào nhóm Zalo", "success");
      } catch {
        // Trình duyệt không cho chép ảnh vào clipboard: tải về để gửi tay.
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `ca-can-nguoi-${today}.png`;
        a.click();
        URL.revokeObjectURL(url);
        showToast("Trình duyệt chặn copy ảnh — đã tải ảnh về máy", "success");
      }
    } catch (e) {
      showToast(`Không tạo được ảnh: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const tile = (v: Vacancy) => {
    const b = brands.find((x) => x.name === v.brandName);
    return (
      <button
        key={v.key}
        type="button"
        onClick={() => onOpenRoster?.(v.date, v.key.startsWith("o:") ? v.key.slice(2) : undefined)}
        disabled={!onOpenRoster}
        className="w-full text-left rounded-xl border-2 border-dashed border-[var(--text-faint)]/40 bg-[var(--surface)] px-2.5 py-2 enabled:hover:border-[var(--accent)] enabled:hover:bg-[var(--accent)]/5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo brand={b ?? { name: v.brandName, logo: "" }} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="font-mono text-base font-black leading-tight text-[var(--text)] whitespace-nowrap">
              {v.startTime.slice(0, 5)}–{v.endTime.slice(0, 5)}
            </p>
            <p className="truncate text-xs font-bold leading-tight text-[var(--text-muted)]">{v.brandName}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {v.needs.map((n) => (
                <span key={n} className="whitespace-nowrap text-2xs font-bold px-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300">
                  {n === "co_host" ? "Cần trợ live" : "Cần host"}
                </span>
              ))}
            </div>
          </div>
          <PlatformLogo platform={v.platform as never} size="sm" className="shrink-0" />
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4 max-w-3xl lg:max-w-none">
      <PageHeader icon={Users} title="Ca thiếu người" description="Mọi ca còn thiếu Host hoặc Trợ live — chụp ảnh hoặc copy chữ gửi nhóm Zalo để talent vào Đăng ký ca." />
      {draftsErr && <p className="text-xs text-amber-300">Không đọc được nháp xếp người ({draftsErr}) — ca mở có thể chưa đủ.</p>}

      {all.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-center text-sm text-[var(--text-muted)]">
          Hiện không còn ca nào thiếu người{includeUnplanned ? "" : " (đã được xếp nháp / đã chốt)"}.
          {!includeUnplanned && (
            <button type="button" onClick={() => setIncludeUnplanned(true)} className="block mx-auto mt-2 min-h-9 text-sm font-bold text-[var(--accent-text)]">
              Xem cả ca mở chưa ai xếp →
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex gap-2" role="group" aria-label="Chọn tháng">
              {months.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={m === month}
                  onClick={() => {
                    setMonthPick(m);
                    setWeekPick("all");
                  }}
                  className={`px-4 py-2 min-h-12 rounded-2xl border text-left ${m === month ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"}`}
                >
                  <span className={`block text-base font-black ${m === month ? "text-[var(--accent-text)]" : "text-[var(--text)]"}`}>{monthLabel(m)}</span>
                  <span className="block text-xs text-[var(--text-faint)]">{all.filter((v) => v.date.startsWith(m)).length} ca thiếu người</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar" role="group" aria-label="Tuần trong tháng">
              <button type="button" aria-pressed={weekPick === "all"} onClick={() => setWeekPick("all")} className={pill(weekPick === "all")}>
                Cả tháng
              </button>
              {monthWeeks.map((ws) => (
                <button key={ws} type="button" aria-pressed={weekPick === ws} onClick={() => setWeekPick(ws)} className={pill(weekPick === ws)}>
                  {weekRange(ws)} <span className="font-medium opacity-75">({byNeed.filter((v) => isoWeekStart(v.date) === ws && byPart(v) && byBrand(v)).length})</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex gap-1.5" role="group" aria-label="Thiếu vai nào">
                {(["all", "host", "co_host"] as const).map((n) => (
                  <button key={n} type="button" aria-pressed={need === n} onClick={() => setNeed(n)} className={pill(need === n)}>
                    {NEED_LABEL[n]}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5" role="group" aria-label="Buổi">
                {(["all", ...PARTS] as const).map((p) => (
                  <button key={p} type="button" aria-pressed={part === p} onClick={() => setPart(p)} className={pill(part === p)}>
                    {p === "all" ? "Cả ngày" : DAY_PART_LABEL[p]}
                  </button>
                ))}
              </div>
              {brandNames.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc brand">
                  <button type="button" aria-pressed={brandFilter === "all"} onClick={() => setBrandFilter("all")} className={pill(brandFilter === "all")}>
                    Mọi brand
                  </button>
                  {brandNames.map((name) => {
                    const on = brandFilter === name;
                    const th = getBrandTheme(name);
                    const b = brands.find((x) => x.name === name);
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setBrandFilter(on ? "all" : name)}
                        style={on ? { background: th.primary, borderColor: th.primary, color: th.onPrimary } : { borderColor: th.primary }}
                        className={`shrink-0 min-h-9 pl-1.5 pr-3 rounded-full text-sm font-bold border-2 flex items-center gap-1.5 transition-colors ${on ? "" : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-elevated)]"}`}
                      >
                        <BrandLogo brand={b ?? { name, logo: "" }} size="sm" />
                        {name}
                      </button>
                    );
                  })}
                </div>
              )}
              {filtered && (
                <button
                  type="button"
                  onClick={() => {
                    setWeekPick("all");
                    setPart("all");
                    setBrandFilter("all");
                    setNeed("all");
                  }}
                  className="min-h-9 px-2 text-sm text-[var(--text-faint)] underline hover:text-[var(--text)]"
                >
                  Bỏ lọc
                </button>
              )}
              <label className="ml-auto flex items-center gap-1.5 min-h-9 text-sm text-[var(--text-muted)] cursor-pointer">
                <input type="checkbox" checked={includeUnplanned} onChange={(e) => setIncludeUnplanned(e.target.checked)} />
                Gồm ca mở chưa ai xếp
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void copyImage()} disabled={busy || shown.length === 0} className="inline-flex items-center gap-1.5 px-4 min-h-9 rounded-full bg-[var(--accent)] text-white text-sm font-bold disabled:opacity-50">
              <ImageIcon className="w-4 h-4" /> {busy ? "Đang tạo ảnh…" : "Copy ảnh"}
            </button>
            <button type="button" onClick={() => void copyText()} disabled={shown.length === 0} className="inline-flex items-center gap-1.5 px-4 min-h-9 rounded-full border border-[var(--border)] text-sm font-bold text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-50">
              <Copy className="w-4 h-4" /> Copy chữ
            </button>
            <span className="text-xs text-[var(--text-faint)]">Ảnh chỉ gồm khung bên dưới — dán thẳng vào Zalo.</span>
          </div>

          {/* Vùng được chụp: tiêu đề + các thẻ ngày + dòng nhắc đăng ký. */}
          <div ref={shotRef} className="rounded-2xl bg-[var(--surface-base)] p-3 space-y-3">
            <div>
              <h2 className="text-lg font-black text-[var(--text)]">{title}</h2>
              <p className="text-sm text-[var(--text-muted)]">{shown.length} ca · vào app → Đăng ký ca để đăng ký</p>
            </div>
            {dates.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--text-muted)]">Không có ca nào khớp bộ lọc.</div>
            ) : (
              <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">
                {dates.map((date) => {
                  const xs = shown.filter((v) => v.date === date);
                  return (
                    <section
                      key={date}
                      aria-label={`${weekday(date)} ${fmtDateVn(date, false)}`}
                      className={`min-w-0 flex flex-col overflow-hidden rounded-2xl border-2 bg-[var(--surface-elevated)] ${date === today ? "border-[var(--accent)]" : "border-[var(--text-faint)]/35"}`}
                    >
                      <div className={`px-3 py-2.5 border-b-2 ${date === today ? "bg-[var(--accent)]/20 border-[var(--accent)]/50" : "bg-[var(--text-faint)]/15 border-[var(--text-faint)]/35"}`}>
                        <h3 className="flex items-baseline gap-2">
                          <span className={`text-base font-black ${date === today ? "text-[var(--accent-text)]" : "text-[var(--text)]"}`}>{date === today ? "Hôm nay" : weekday(date)}</span>
                          <span className="text-sm font-bold text-[var(--text-muted)]">{fmtDateVn(date, false)}</span>
                          <span className="ml-auto text-xs font-bold text-[var(--text-faint)]">{xs.length} ca</span>
                        </h3>
                      </div>
                      <div className="p-1.5 space-y-1.5 flex-1">{xs.map(tile)}</div>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
