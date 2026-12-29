import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ClipboardCheck, Download, Save } from "lucide-react";
import type { Brand, LiveSession, Talent } from "../types";
import type { ShiftSwapRequest } from "../lib/shiftSwap/swap";
import { PageHeader } from "./common/PageHeader";
import { MonthPicker } from "./common/MonthPicker";
import { StatTile } from "./common/StatTile";
import { InfoDot } from "./common/InfoDot";
import { METRIC, platformText } from "../lib/metricGlossary";
import { REPORT_PLATFORMS, type ReportPlatform } from "../lib/reportPlatform";
import { featureOffText } from "../lib/featureOff";
import { chartColor } from "./dashboard/shared";
import { useLateReasons, useLateStarts, useTroLateMarks } from "../hooks/useLateStarts";
import { useToast } from "../hooks/useToast";
import { getTodayMonth } from "../lib/dateUtils";
import { fmtDateVn, fmtFixed, fmtMonth, fmtNum, fmtVndShort } from "../lib/format";
import { talentShortName } from "../lib/talentName";
import { downloadSheetsAsXlsx, xlsxFailText } from "../lib/exportXlsx";
import { dataQuality } from "../lib/performance/hostPerformance";
import { fetchTalentReviews, saveTalentReview, type TalentReview } from "../lib/db/talentReviews";
import {
  FUNNEL_KEYS,
  LATE_WATCH,
  MIN_SHIFTS_MONTH,
  MIN_SHIFTS_POOLED,
  OVERLOAD_HOURS,
  THIN_BENCH,
  firstShiftMonths,
  funnelVsChannel,
  hostChannelPoints,
  monthWindow,
  poolIndex,
  reviewShifts,
  seriesOf,
  shiftMonth,
  teamMonths,
  totalHours,
  watchList,
  type FunnelKey,
  type IndexCell,
  type PersonMonth,
  type ReviewChannel,
  type WatchItem
} from "../lib/performance/teamReview";
import { TIME_TOLERANCE_MIN } from "../lib/shiftTime";

// Review Đội Live (06/12) — thay bảng xếp hạng GMV/giờ theo tháng của "Hiệu Suất Host" (hạng tháng gần như ngẫu nhiên, đo ở
// lib/performance/teamReview.ts). Tầng 1: đội đổi gì so tháng trước. Tầng 2: hồ sơ từng người (chọn người / bấm tên), có ghi chú review
// tuỳ chọn (0246). Không gộp hiệu suất hai sàn: chỉ số luôn theo một kênh; giờ/người là số đếm nhân sự.

const CARD = "bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5";
const WINDOW = 6;
// Tên chỉ số theo sàn (metricGlossary): giá trị đơn = AOV ở TikTok, ABS ở Shopee; GMV/giờ đổi tên theo sàn.
const AOV_NAME: Record<ReportPlatform, () => string> = { TikTok: () => METRIC.aov, Shopee: () => METRIC.abs };
const funnelLabel = (k: FunnelKey, platform: ReportPlatform): string =>
  ({ vph: METRIC.viewsPerHour, ctr: METRIC.ctr, ctor: METRIC.ctor, aov: AOV_NAME[platform](), opv: "Đơn/view", gph: platformText("GMV/giờ", platform) })[k];
const LINE_DASH: Record<ReportPlatform, string | undefined> = { TikTok: undefined, Shopee: "5 4" };
const r2 = (x: number) => Math.round(x * 100) / 100;
const FUNNEL_HINT: Partial<Record<FunnelKey, string>> = {
  vph: "giữ chân người xem (mở ca, nhịp đổi sản phẩm)",
  ctr: "giới thiệu sản phẩm để người xem bấm vào (ghim, demo)",
  ctor: "chốt đơn (ưu đãi, thúc chốt, trả lời bình luận)",
  aov: "bán kèm, gợi ý combo / size lớn",
  opv: "biến người xem thành đơn (ưu đãi, thúc chốt)"
};
const fx = (v: number) => fmtFixed(v, 2);
const monthShort = (m: string) => `T${Number(m.slice(5, 7))}`;
const channelLabel = (c: ReviewChannel | undefined) => (c ? `${c.brandName} ${c.platform}` : "—");

interface Props {
  sessions: LiveSession[];
  talents: Talent[];
  brands: Brand[];
  swaps: ShiftSwapRequest[];
}

export function TeamReview({ sessions, talents, brands, swaps }: Props) {
  const { showToast } = useToast();
  const thisMonth = getTodayMonth();
  // Review thường làm sau khi tháng kết thúc ⇒ mặc định tháng trước; vẫn xem được tháng đang chạy.
  const [month, setMonth] = useState(() => shiftMonth(getTodayMonth(), -1));
  const months = useMemo(() => monthWindow(month, WINDOW), [month]);
  const lateStarts = useLateStarts(true);
  const lateReasons = useLateReasons(true);
  const troLateMarks = useTroLateMarks(true);
  const nameOf = useMemo(() => {
    const m = new Map(talents.map((t) => [t.id, talentShortName(t)]));
    return (id: string) => m.get(id) ?? "Người đã xoá";
  }, [talents]);
  const roleOf = useMemo(() => new Map(talents.map((t) => [t.id, t.role])), [talents]);

  const firstMonth = useMemo(() => firstShiftMonths(sessions), [sessions]);
  const team = useMemo(() => teamMonths(sessions, months, lateStarts, lateReasons, troLateMarks), [sessions, months, lateStarts, lateReasons, troLateMarks]);
  const { points, channels: indexChannels } = useMemo(() => hostChannelPoints(sessions, months), [sessions, months]);
  const watch = useMemo(() => watchList({ months, points, team, firstMonth }), [months, points, team, firstMonth]);
  // Tên kênh: map của chỉ số chỉ có kênh có GMV; băng ghế đếm mọi ca ⇒ bù tên từ danh sách brand (brand không còn ⇒ bỏ dòng).
  const channels = useMemo(() => {
    const m = new Map(indexChannels);
    const brandById = new Map(brands.map((b) => [b.id, b]));
    for (const t of team) for (const k of t.bench.keys()) {
      if (m.has(k)) continue;
      const [brandId, platform] = k.split("|");
      const b = brandById.get(brandId);
      const pl = REPORT_PLATFORMS.find((x) => x === platform);
      if (b && pl) m.set(k, { key: k, brandId, brandName: b.name, platform: pl });
    }
    return m;
  }, [indexChannels, team, brands]);
  const cur = team[team.length - 1];
  const prev = team[team.length - 2];
  const quality = useMemo(() => dataQuality(sessions.filter((s) => s.date.startsWith(month))), [sessions, month]);
  const brandColor = useMemo(() => {
    const m = new Map(brands.map((b) => [b.id, chartColor(b.name)]));
    return (channelKey: string) => m.get(channelKey.split("|")[0]) ?? "#94a3b8";
  }, [brands]);

  const [picked, setPicked] = useState<string>("");
  const profileRef = useRef<HTMLDivElement>(null);
  // Người trong cửa sổ 6 tháng — đang có ca tháng review trước.
  const roster = useMemo(() => {
    const ids = new Set<string>();
    for (const t of team) for (const id of t.people.keys()) ids.add(id);
    const list = [...ids].map((id) => ({ id, name: nameOf(id), active: cur?.people.has(id) ?? false, assistant: (cur?.people.get(id)?.assistantHours ?? 0) > (cur?.people.get(id)?.hostHours ?? 0) }));
    return list.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "vi"));
  }, [team, cur, nameOf]);
  const exportXlsx = () => {
    const teamRows = team.map((t) => ({
      Tháng: t.month, "Host làm ca": t.hosts, "Trợ live làm ca": t.assistants, "Giờ host": Math.round(t.hostHours), "Giờ trợ": Math.round(t.assistantHours),
      "Người vào": t.joined.map(nameOf).join(", "), "Người nghỉ": t.left.map(nameOf).join(", "), [`Ca bật trễ >${TIME_TOLERANCE_MIN}'`]: t.late
    }));
    const people = [...(cur?.people ?? new Map<string, PersonMonth>())].map(([id, p]) => ({
      Người: nameOf(id), "Giờ host": Math.round(p.hostHours), "Giờ trợ": Math.round(p.assistantHours), "Ca host": p.hostShifts, "Ca trợ": p.assistantShifts,
      "Ca trễ tính cho người này": p.late, "Giờ tháng trước": Math.round(totalHours(prev?.people.get(id)))
    }));
    const idx: Record<string, string | number>[] = [];
    for (const [k, byMonth] of points) {
      const [id, ...rest] = k.split("|");
      const ch = channels.get(rest.join("|"));
      const row: Record<string, string | number> = { Người: nameOf(id), Kênh: channelLabel(ch) };
      seriesOf(byMonth, months).forEach((c, i) => {
        row[monthShort(months[i])] = c ? r2(c.value) : "";
        row[`${monthShort(months[i])} — ca`] = c ? c.shifts : "";
      });
      const p = poolIndex(months.slice(-3).flatMap((m) => byMonth.get(m) ?? []));
      row["3 tháng"] = p ? r2(p.value) : "";
      row["Dải dưới"] = p ? r2(p.lo) : "";
      row["Dải trên"] = p ? r2(p.hi) : "";
      row["Kết luận"] = p ? { above: "rõ trên", below: "rõ dưới", even: "trong dải", few: "chưa đủ ca" }[p.verdict] : "";
      idx.push(row);
    }
    downloadSheetsAsXlsx(
      [
        { name: "Doi live theo thang", rows: teamRows },
        { name: "Gio tung nguoi", rows: people },
        { name: "Chi so host theo kenh", rows: idx },
        { name: "Can xem", rows: watch.map((w) => ({ Người: nameOf(w.talentId), "Vì sao": watchReason(w, channels).replace(/<[^>]+>/g, "") })) }
      ],
      `ReviewDoiLive_${month}.xlsx`
    ).catch((e) => showToast(xlsxFailText(e)));
  };

  // Danh sách người tháng review: MỘT dòng mỗi người (trước: bảng "Cần xem" một dòng mỗi luật ⇒ cùng người lặp 2–3 dòng, ~1.900px).
  // Luật chạm hiện thành chip ngắn; câu đầy đủ + gợi ý nằm ở hồ sơ bên phải.
  const byPerson = useMemo(() => {
    const m = new Map<string, WatchItem[]>();
    for (const w of watch) m.set(w.talentId, [...(m.get(w.talentId) ?? []), w]);
    return m;
  }, [watch]);
  const people = useMemo<PersonRow[]>(() => {
    const ids = new Set([...(cur?.people.keys() ?? []), ...byPerson.keys()]);
    return [...ids]
      .map((id) => {
        const p = cur?.people.get(id);
        const items = (byPerson.get(id) ?? []).slice().sort((x, y) => TONE_RANK[x.tone] - TONE_RANK[y.tone]);
        return { id, name: nameOf(id), hours: totalHours(p), assistant: (p?.assistantHours ?? 0) > (p?.hostHours ?? 0), items, rank: items.length ? TONE_RANK[items[0].tone] : 9 };
      })
      .sort((x, y) => x.rank - y.rank || y.hours - x.hours);
  }, [cur, byPerson, nameOf]);
  const inactive = roster.filter((r) => !r.active && !byPerson.has(r.id));
  const personId = [...people, ...inactive].some((r) => r.id === picked) ? picked : (people[0]?.id ?? "");
  const open = (id: string) => {
    setPicked(id);
    // Màn rộng: hồ sơ nằm cạnh danh sách — chỉ cuộn khi đầu hồ sơ đang khuất.
    const r = profileRef.current?.getBoundingClientRect();
    if (r && (r.top < 0 || r.top > window.innerHeight * 0.5)) {
      profileRef.current?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  };

  if (!cur) return null;
  const thin = [...cur.bench].filter(([, n]) => n <= THIN_BENCH);
  const delta = (a: number, b: number | undefined) => (b == null ? null : a - b);
  const me = people.find((r) => r.id === personId);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ClipboardCheck}
        title="Review Đội Live"
        description="Đội đổi gì qua từng tháng, rồi đi vào từng người. Hiệu suất chỉ kết luận khi gộp nhiều tháng mà vẫn rõ — một tháng GMV/giờ chủ yếu là biến động ngẫu nhiên."
        actions={
          <>
            <MonthPicker value={month} onChange={setMonth} max={thisMonth} arrows ariaLabel="Tháng review" />
            <button
              type="button"
              onClick={exportXlsx}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)] min-h-[32px]"
            >
              <Download className="w-3.5 h-3.5" /> Xuất Excel
            </button>
          </>
        }
      >
        <p className="text-2xs text-[var(--text-muted)] flex items-start gap-1.5">
          {quality.manual > 0 && <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-400" />}
          <span>
            <b className="text-[var(--text)]">{fmtMonth(month)}{month === thisMonth ? " (chưa hết tháng)" : ""}</b> · {quality.total} ca có số liệu:{" "}
            <span className="font-bold text-emerald-400">{quality.reconciled} đã đối soát</span>, <span className="font-bold text-sky-400">{quality.snapshot} số lúc giao ca</span>
            {quality.manual > 0 && <>, <span className="font-bold text-amber-400">{quality.manual} tự khai</span></>}.
          </span>
        </p>
      </PageHeader>

      {/* ---------------- Tầng 1: đội đổi gì ---------------- */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile frame="card" label="Host làm ca" value={cur.hosts} hint={<Delta d={delta(cur.hosts, prev?.hosts)} />} />
        <StatTile frame="card" label="Trợ live làm ca" value={cur.assistants} hint={<Delta d={delta(cur.assistants, prev?.assistants)} />} />
        <StatTile frame="card" label="Vào / nghỉ" value={`${cur.joined.length} / ${cur.left.length}`} hint={prev ? `${monthShort(prev.month)}: ${prev.joined.length} / ${prev.left.length}` : ""} />
        <StatTile frame="card" label={`Ca bật trễ >${TIME_TOLERANCE_MIN}'`} value={cur.late} hint={[prev ? `${monthShort(prev.month)}: ${prev.late}` : "", cur.lateNoReason ? `${cur.lateNoReason} chưa khai lý do` : ""].filter(Boolean).join(" · ")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr] items-start [&>*]:min-w-0">
        <div className={CARD}>
          <h3 className="text-xs font-black text-[var(--text)]">Giờ live và số người trong {WINDOW} tháng</h3>
          <TeamChart team={team} />
        </div>
        <div className={CARD}>
          <h3 className="text-xs font-black text-[var(--text)] flex items-center">
            Host chạy được từng kênh
            <InfoDot label="Cách đếm">Số host làm ≥{MIN_SHIFTS_MONTH} ca ở kênh đó trong tháng. Còn ≤{THIN_BENCH} người thì một người nghỉ là kênh hụt ca.</InfoDot>
          </h3>
          <BenchTable team={team.slice(-3)} channels={channels} />
          {thin.length > 0 && <p className="text-2xs text-[var(--danger)] mt-2">Số đỏ = còn ≤{THIN_BENCH} host — một người nghỉ là thiếu ca.</p>}
        </div>
      </div>

      {/* ---------------- Tầng 2: từng người — danh sách trái, hồ sơ phải ---------------- */}
      <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] items-start">
        <PeopleList people={people} inactive={inactive} month={month} selected={personId} onOpen={open} channels={channels} />
        <div ref={profileRef} className="scroll-mt-20 min-w-0">
          {personId && (
            <Profile
              key={personId}
              id={personId}
              name={nameOf(personId)}
              roleText={!me ? `không có ca ${monthShort(month)}` : me.assistant ? (cur.people.get(personId)?.hostHours ? "chủ yếu trợ live, có làm host" : "trợ live") : "host"}
              items={byPerson.get(personId) ?? []}
              isAssistantProfile={roleOf.get(personId) === "Assistant" && ![...points.keys()].some((k) => k.startsWith(`${personId}|`))}
              sessions={sessions}
              month={month}
              months={months}
              team={team}
              points={points}
              channels={channels}
              brandColor={brandColor}
              swaps={swaps}
            />
          )}
        </div>
      </div>
    </div>
  );
}

interface PersonRow {
  id: string;
  name: string;
  hours: number;
  assistant: boolean;
  items: WatchItem[];
  rank: number;
}
const TONE_RANK: Record<WatchItem["tone"], number> = { warn: 0, good: 1, watch: 2 };
const TONE_CLS: Record<WatchItem["tone"], string> = {
  warn: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  good: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  watch: "bg-[var(--surface-base)] text-[var(--text-muted)] border-[var(--border)]"
};

/** Chip ngắn cho danh sách người — câu đầy đủ ở hồ sơ. */
function chipOf(w: WatchItem, channels: Map<string, ReviewChannel>): string {
  const ch = channelLabel(w.channelKey ? channels.get(w.channelKey) : undefined);
  switch (w.kind) {
    case "perfBelow": return `▼ ${ch} ${fx(w.pooled!.value)}`;
    case "perfAbove": return `▲ ${ch} ${fx(w.pooled!.value)}`;
    case "rising": return `↗ ${ch}`;
    case "overload": return `${fmtFixed(w.hours!, 0)} giờ`;
    case "swing": return `giờ ${w.hours! > w.prevHours! ? "+" : ""}${fmtNum(((w.hours! - w.prevHours!) / w.prevHours!) * 100, 0)}%`;
    case "late": return `trễ ${w.late} ca`;
    case "newcomer": return `mới · tháng ${w.monthNo}`;
  }
}

const PeopleList: React.FC<{
  people: PersonRow[];
  inactive: { id: string; name: string }[];
  month: string;
  selected: string;
  onOpen: (id: string) => void;
  channels: Map<string, ReviewChannel>;
}> = ({ people, inactive, month, selected, onOpen, channels }) => {
  const flagged = people.filter((p) => p.items.length > 0);
  const [mode, setMode] = useState<"flag" | "all">(flagged.length ? "flag" : "all");
  const rows = mode === "flag" ? flagged : people;
  const max = Math.max(OVERLOAD_HOURS, ...people.map((p) => p.hours));
  const seg = (on: boolean) => `px-2 py-1 rounded-md text-2xs font-bold min-h-[26px] whitespace-nowrap ${on ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`;
  return (
    <div className={`${CARD} flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-black text-[var(--text)] flex items-center">
          Người
          <InfoDot label="Luật lọc">
            Không phải xếp hạng. Có nhãn khi: chỉ số 3 tháng ở một kênh có dải 80% nằm hẳn dưới/trên 1,0 (≥{MIN_SHIFTS_POOLED} ca); tăng đều 3 tháng; trên {OVERLOAD_HOURS} giờ;
            giờ đổi quá 40% so tháng trước; ≥{LATE_WATCH} ca trễ (theo lý do chọn ở Giao ca; ca trước 09/12 chưa có lý do thì tính cả host và trợ; chỉ tính người vào đầu ca; "Trợ vào muộn" quá 5' tính cho trợ); người mới 3 tháng đầu. Vàng = cần xem, xanh = ghi nhận, xám = theo dõi.
          </InfoDot>
        </h3>
        <div className="flex gap-1" role="group" aria-label="Lọc người">
          <button type="button" className={seg(mode === "flag")} aria-pressed={mode === "flag"} onClick={() => setMode("flag")}>Cần xem {flagged.length}</button>
          <button type="button" className={seg(mode === "all")} aria-pressed={mode === "all"} onClick={() => setMode("all")}>Tất cả {people.length}</button>
        </div>
      </div>
      <div className="mt-2 -mx-2 px-0.5 overflow-y-auto min-h-0 max-h-[26rem] lg:max-h-none">
        {rows.map((p) => {
          const on = p.id === selected;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpen(p.id)}
              aria-pressed={on}
              className={`w-full text-left px-2 py-1.5 rounded-lg ${on ? "bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]" : "hover:bg-[var(--surface-base)]"}`}
            >
              <span className="flex items-center gap-2 text-xs">
                <span className="font-bold text-[var(--text)] truncate flex-1">
                  {p.name}
                  {p.assistant && <span className="font-normal text-[var(--text-faint)]"> · trợ</span>}
                </span>
                <span className="w-12 h-1.5 rounded-full bg-[var(--surface-base)] overflow-hidden shrink-0">
                  <span className={`block h-full ${p.hours > OVERLOAD_HOURS ? "bg-[var(--danger)]" : "bg-[var(--accent)]"}`} style={{ width: `${(p.hours / max) * 100}%` }} />
                </span>
                <span className="w-9 text-right tabular-nums text-[var(--text-muted)] shrink-0">{fmtFixed(p.hours, 0)}h</span>
              </span>
              {p.items.length > 0 && (
                <span className="flex flex-wrap gap-1 mt-1">
                  {p.items.map((w, i) => <span key={i} className={`text-2xs px-1.5 py-px rounded-full border ${TONE_CLS[w.tone]}`}>{chipOf(w, channels)}</span>)}
                </span>
              )}
            </button>
          );
        })}
        {inactive.length > 0 && (
          <p className="text-2xs text-[var(--text-faint)] px-2 pt-2 mt-1 border-t border-[var(--border)]/60">
            Không có ca {monthShort(month)}:{" "}
            {inactive.map((r, i) => (
              <React.Fragment key={r.id}>
                {i > 0 && " · "}
                <button type="button" onClick={() => onOpen(r.id)} className={`underline decoration-dotted underline-offset-2 hover:text-[var(--text)] ${r.id === selected ? "text-[var(--text)] font-bold" : ""}`}>{r.name}</button>
              </React.Fragment>
            ))}
          </p>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------------------

const Delta: React.FC<{ d: number | null; unit?: string }> = ({ d, unit = "" }) =>
  d == null ? null : <span className={d > 0 ? "text-[var(--success)] font-bold" : d < 0 ? "text-[var(--danger)] font-bold" : ""}>{d > 0 ? "+" : ""}{fmtNum(d, 0)}{unit} so tháng trước</span>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function watchReason(w: WatchItem, channels: Map<string, ReviewChannel>): string {
  const ch = esc(channelLabel(w.channelKey ? channels.get(w.channelKey) : undefined));
  const s = (w.series ?? []).filter((c): c is IndexCell => !!c && c.shifts >= MIN_SHIFTS_MONTH);
  switch (w.kind) {
    case "perfBelow":
    case "perfAbove": {
      const p = w.pooled!;
      const side = w.kind === "perfBelow" ? "dưới" : "trên";
      const cnt = s.filter((c) => (w.kind === "perfBelow" ? c.value < 1 : c.value > 1)).length;
      return `${ch}: rõ ${side} mức kênh 3 tháng — <b>${fx(p.value)}</b> (dải ${fx(p.lo)}–${fx(p.hi)}, ${p.shifts} ca); ${side} 1 ở ${cnt}/${s.length} tháng đủ ca.`;
    }
    case "rising":
      return `${ch}: tăng đều 3 tháng ${s.slice(-3).map((c) => fx(c.value)).join(" → ")}.`;
    case "overload":
      return `<b>${fmtFixed(w.hours!, 0)} giờ</b> tháng này (tháng trước ${fmtFixed(w.prevHours!, 0)}h).`;
    case "swing":
      return `Giờ ${fmtFixed(w.prevHours!, 0)} → <b>${fmtFixed(w.hours!, 0)}</b> (${w.hours! > w.prevHours! ? "+" : ""}${fmtNum(((w.hours! - w.prevHours!) / w.prevHours!) * 100, 0)}%).`;
    case "late":
      return `<b>${w.late} ca</b> trễ tính cho người này.`;
    case "newcomer":
      return `Người mới — tháng thứ ${w.monthNo}, ${fmtFixed(w.hours!, 0)} giờ.`;
  }
}

function watchAction(w: WatchItem, sessions: LiveSession[], month: string, channels: Map<string, ReviewChannel>): string {
  switch (w.kind) {
    case "perfBelow": {
      const f = w.channelKey ? funnelVsChannel(sessions, w.talentId, w.channelKey, month) : null;
      const plat = w.channelKey ? channels.get(w.channelKey)?.platform : undefined;
      const keys = f && plat ? FUNNEL_KEYS[plat].filter((k) => k !== "gph" && f[k] != null) : [];
      const weak = keys.sort((a, b) => f![a]! - f![b]!)[0];
      return weak && f![weak]! < 0.95 ? `Xem lại ca hiệu suất thấp nhất; tập ${FUNNEL_HINT[weak]}` : "Xem lại ca hiệu suất thấp nhất cùng trainer";
    }
    case "perfAbove": return "Ghi nhận; có thể kèm người mới";
    case "rising": return "Ghi nhận đà tăng";
    case "overload": return "Trao đổi về khối lượng làm; cân lại giờ tháng sau";
    case "swing": return "Kiểm tra có chủ ý không";
    case "late": return "Nhắc giờ có mặt; hỏi nguyên nhân";
    case "newcomer": return "Xem lại vài ca; ghép với host hiệu suất cao";
  }
}

// ---------------------------------------------------------------------------------------------------------------------------

const TeamChart: React.FC<{ team: ReturnType<typeof teamMonths> }> = ({ team }) => {
  const max = Math.max(1, ...team.map((t) => Math.max(t.hostHours, t.assistantHours)));
  return (
    <div className="mt-3">
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${team.length}, minmax(0, 1fr))` }}>
        {team.map((t) => (
          <div key={t.month} className="flex flex-col items-center gap-1 min-w-0">
            <span className="text-2xs tabular-nums whitespace-nowrap">
              <span className="text-[var(--success)]">▲{t.joined.length}</span> <span className="text-[var(--danger)]">▼{t.left.length}</span>
            </span>
            <div className="flex items-end gap-0.5 h-28 w-full justify-center">
              <div className="w-[40%] rounded-t bg-[var(--accent)]" style={{ height: `${(t.hostHours / max) * 100}%` }} title={`Giờ host ${fmtFixed(t.hostHours, 0)}`} />
              <div className="w-[40%] rounded-t bg-[var(--accent)] opacity-40" style={{ height: `${(t.assistantHours / max) * 100}%` }} title={`Giờ trợ ${fmtFixed(t.assistantHours, 0)}`} />
            </div>
            <span className="text-2xs font-bold tabular-nums">{fmtFixed(t.hostHours, 0)}h</span>
            <span className="text-2xs text-[var(--text-faint)]">{monthShort(t.month)} · {t.hosts}/{t.assistants}</span>
          </div>
        ))}
      </div>
      <p className="text-2xs text-[var(--text-faint)] mt-2">Cột đậm = giờ host, nhạt = giờ trợ · số dưới = host/trợ làm ca · ▲ vào ▼ không còn ca.</p>
    </div>
  );
};

const BenchTable: React.FC<{ team: ReturnType<typeof teamMonths>; channels: Map<string, ReviewChannel> }> = ({ team, channels }) => {
  const keys = [...new Set(team.flatMap((t) => [...t.bench.keys()]))].filter((k) => channels.has(k)).sort((a, b) => (team[team.length - 1].bench.get(b) ?? 0) - (team[team.length - 1].bench.get(a) ?? 0));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs mt-2">
        <thead><tr className="text-2xs text-[var(--text-faint)]"><th className="text-left font-bold pb-1.5">Kênh</th>{team.map((t) => <th key={t.month} className="text-right font-bold pb-1.5">{monthShort(t.month)}</th>)}</tr></thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k} className="border-t border-[var(--border)]/60">
              <td className="py-1.5">{channelLabel(channels.get(k))}</td>
              {team.map((t, i) => {
                const n = t.bench.get(k);
                const last = i === team.length - 1;
                return <td key={t.month} className={`py-1.5 text-right tabular-nums ${last && n != null && n <= THIN_BENCH ? "text-[var(--danger)] font-bold" : ""}`}>{n ?? "—"}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------------------

interface ProfileProps {
  id: string;
  name: string;
  roleText: string;
  items: WatchItem[];
  isAssistantProfile: boolean;
  sessions: LiveSession[];
  month: string;
  months: string[];
  team: ReturnType<typeof teamMonths>;
  points: ReturnType<typeof hostChannelPoints>["points"];
  channels: Map<string, ReviewChannel>;
  brandColor: (channelKey: string) => string;
  swaps: ShiftSwapRequest[];
}

const H4 = "text-xs font-black text-[var(--text)]";
const SECTION = "pt-4 mt-4 border-t border-[var(--border)]/60";

interface ProfileSeries { key: string; cells: (IndexCell | null)[]; total: number }

/** Phễu của kênh nhiều ca nhất ở tháng gần nhất có ≥ MIN_SHIFTS_MONTH ca host. */
function topChannelFunnel(series: ProfileSeries[], months: string[], sessions: LiveSession[], id: string, channels: Map<string, ReviewChannel>) {
  for (const m of [...months].reverse()) {
    const ranked = series.map((s) => ({ key: s.key, n: s.cells[months.indexOf(m)]?.shifts ?? 0 })).filter((x) => x.n >= MIN_SHIFTS_MONTH).sort((a, b) => b.n - a.n);
    if (!ranked.length) continue;
    const key = ranked[0].key;
    const v = funnelVsChannel(sessions, id, key, m);
    if (!v) continue;
    const platform = channels.get(key)?.platform;
    if (!platform) continue;
    const keys = FUNNEL_KEYS[platform].filter((k) => v[k] != null);
    const weak = keys.filter((k) => k !== "gph").sort((a, b) => v[a]! - v[b]!)[0];
    // Khâu yếu nhất dưới 1 ở bao nhiêu tháng đủ ca.
    let below = 0, counted = 0;
    if (weak) for (const mm of months) { const f = funnelVsChannel(sessions, id, key, mm); if (f?.[weak] != null) { counted++; if (f[weak]! < 1) below++; } }
    return { key, month: m, v, keys, weak, below, counted, platform };
  }
  return null;
}

// Hồ sơ = MỘT thẻ, các phần ngăn bằng gạch mảnh (trước: 5 thẻ lồng trong một khung — rối mắt).
const Profile: React.FC<ProfileProps> = ({ id, name, roleText, items, isAssistantProfile, sessions, month, months, team, points, channels, brandColor, swaps }) => {
  const series = useMemo(() => {
    const out: ProfileSeries[] = [];
    for (const [k, byMonth] of points) {
      if (!k.startsWith(`${id}|`)) continue;
      const cells = seriesOf(byMonth, months);
      out.push({ key: k.slice(id.length + 1), cells, total: cells.reduce((a, c) => a + (c?.shifts ?? 0), 0) });
    }
    return out.sort((a, b) => b.total - a.total).slice(0, 4);
  }, [points, id, months]);
  const pooled = useMemo(
    () => series.map((s) => ({ key: s.key, p: poolIndex(months.slice(-3).flatMap((m) => points.get(`${id}|${s.key}`)?.get(m) ?? [])) })),
    [series, months, points, id]
  );
  const funnel = useMemo(() => topChannelFunnel(series, months, sessions, id, channels), [series, months, sessions, id, channels]);
  const shifts = useMemo(() => reviewShifts(points, id, months), [points, id, months]);
  const hoursRow = team.map((t) => t.people.get(id));
  const curP = hoursRow[hoursRow.length - 1];
  const swapsMonth = swaps.filter((s) => s.createdAt.slice(0, 7) === month);
  const gave = swapsMonth.filter((s) => s.fromTalent === id && s.status === "approved").length;
  const asked = swapsMonth.filter((s) => s.toTalent === id).length;
  const sorted = items.slice().sort((x, y) => TONE_RANK[x.tone] - TONE_RANK[y.tone]);

  return (
    <div className={`${CARD} @container`}>
      <h3 className="text-sm font-black text-[var(--text)]">
        {name} <span className="font-normal text-[var(--text-muted)]">· {roleText} · {fmtFixed(totalHours(curP), 0)}h {monthShort(month)}</span>
      </h3>
      {sorted.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {sorted.map((w, i) => (
            <li key={i} className="text-xs flex items-start gap-2">
              <span className={`shrink-0 mt-px text-2xs font-bold px-1.5 py-px rounded-full border ${TONE_CLS[w.tone]}`}>{w.tone === "warn" ? "cần xem" : w.tone === "good" ? "ghi nhận" : "theo dõi"}</span>
              <span className="text-[var(--text-muted)]">
                <span dangerouslySetInnerHTML={{ __html: watchReason(w, channels) }} /> <span className="text-[var(--text-faint)]">→ {watchAction(w, sessions, month, channels)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className={`${SECTION} grid gap-5 @2xl:grid-cols-2 [&>*]:min-w-0`}>
        <div>
          <h4 className={`${H4} flex items-center`}>
            Chỉ số theo kênh, từng tháng
            <InfoDot label="Cách đọc">
              1,0 = mức chung của kênh trong tháng (GMV/giờ đã gỡ ngày Campaign và khung giờ, cùng cách Leader Board). Chấm mờ = dưới {MIN_SHIFTS_MONTH} ca.
              Một tháng lên xuống chủ yếu là biến động ngẫu nhiên — nhìn xu hướng và dải 3 tháng.
            </InfoDot>
          </h4>
          {series.length === 0 ? (
            <p className="text-xs text-[var(--text-faint)] mt-2">{isAssistantProfile ? "Trợ live không chấm theo GMV." : `Chưa làm host ca nào có số liệu trong ${WINDOW} tháng.`}</p>
          ) : (
            <>
              <IndexChart series={series} months={months} color={brandColor} channels={channels} />
              <div className="mt-1 space-y-1">
                {pooled.map(({ key, p }) => (
                  <p key={key} className="text-2xs text-[var(--text-muted)] flex items-start gap-1.5">
                    <i className="inline-block w-2.5 h-2.5 mt-0.5 rounded-full shrink-0" style={{ background: brandColor(key) }} />
                    <span>
                      <b className="text-[var(--text)]">{channelLabel(channels.get(key))}</b>{" "}
                      {p ? (
                        <>
                          3 tháng {fx(p.value)} ({fx(p.lo)}–{fx(p.hi)}, {p.shifts} ca) ·{" "}
                          <b className={p.verdict === "above" ? "text-[var(--success)]" : p.verdict === "below" ? "text-[var(--danger)]" : ""}>
                            {{ above: "rõ trên mức kênh", below: "rõ dưới mức kênh", even: "chưa tách khỏi mức chung", few: `chưa đủ ${MIN_SHIFTS_POOLED} ca` }[p.verdict]}
                          </b>
                        </>
                      ) : "3 tháng gần nhất chưa có ca"}
                    </span>
                  </p>
                ))}
              </div>
            </>
          )}
        </div>

        <div>
          <h4 className={H4}>{funnel ? `Phễu yếu ở khâu nào · ${channelLabel(channels.get(funnel.key))} ${monthShort(funnel.month)}` : "Phễu yếu ở khâu nào"}</h4>
          {!funnel ? (
            <p className="text-xs text-[var(--text-faint)] mt-2">{isAssistantProfile ? "Trợ live không chấm phễu bán hàng." : `Chưa tháng nào có ≥${MIN_SHIFTS_MONTH} ca host trong một kênh.`}</p>
          ) : (
            <>
              <div className="mt-3 space-y-2">
                {funnel.keys.map((k) => {
                  const v = funnel.v[k]!;
                  const d = Math.max(-50, Math.min(50, ((v - 1) / 0.3) * 50));
                  return (
                    <div key={k} className="grid grid-cols-[6rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
                      <span className="text-[var(--text-muted)] truncate">{funnelLabel(k, funnel.platform)}</span>
                      <span className="relative h-3">
                        <i className="absolute inset-y-0 left-1/2 w-px bg-[var(--text-faint)]" />
                        <i className={`absolute top-0.5 h-2 rounded-sm ${v < 0.95 ? "bg-[var(--danger)]" : v > 1.05 ? "bg-[var(--success)]" : "bg-[var(--text-faint)]"}`} style={{ left: `${d < 0 ? 50 + d : 50}%`, width: `${Math.max(Math.abs(d), 1)}%` }} />
                      </span>
                      <b className="text-right tabular-nums">{fx(v)}</b>
                    </div>
                  );
                })}
              </div>
              <p className="text-2xs text-[var(--text-muted)] mt-3 leading-relaxed">
                {funnel.weak && funnel.v[funnel.weak]! < 0.95 ? (
                  <>Thiếu nhất ở <b className="text-[var(--text)]">{funnelLabel(funnel.weak, funnel.platform)}</b> — dưới 1 ở {funnel.below}/{funnel.counted} tháng đủ ca. Hướng: {FUNNEL_HINT[funnel.weak]}.</>
                ) : <>Không khâu nào thấp hơn kênh quá 5%.</>}
                <InfoDot label="Phễu tính thế nào">Tỉ số thô của người này so cả kênh cùng tháng, chưa trừ khung giờ — để biết nên hỏi gì, không để chấm điểm.</InfoDot>
              </p>
            </>
          )}
        </div>
      </div>

      <div className={`${SECTION} grid gap-5 @2xl:grid-cols-2 [&>*]:min-w-0`}>
        <div>
          <h4 className={`${H4} flex items-center`}>
            Ca nên xem lại{shifts ? ` · ${monthShort(shifts.month)}` : ""}
            <InfoDot label="Cách chọn ca">So mức giữa của ca cùng kênh, cùng khung giờ, đã gỡ ngày Campaign. Kém nhất trước, tốt nhất sau.</InfoDot>
          </h4>
          {!shifts ? (
            <p className="text-xs text-[var(--text-faint)] mt-2">{isAssistantProfile ? "Không áp dụng cho trợ live." : "Chưa tháng nào đủ 3 ca host."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs mt-2">
                <tbody>
                  {[...shifts.worst, ...shifts.best].map((r) => (
                    <tr key={r.session.id} className="border-t border-[var(--border)]/60 first:border-t-0">
                      <td className="py-1.5 pr-2 whitespace-nowrap">{fmtDateVn(r.session.date, false)} {r.session.startTime.slice(0, 5)}</td>
                      <td className="py-1.5 pr-2 text-[var(--text-muted)] truncate max-w-[9rem]">{channelLabel(channels.get(r.channelKey))}</td>
                      <td className={`py-1.5 pr-2 text-right font-bold tabular-nums ${r.ratio >= 1 ? "text-[var(--success)]" : "text-[var(--danger)]"}`}>×{fx(r.ratio)}</td>
                      <td className="py-1.5 text-right tabular-nums text-[var(--text-muted)]">{fmtVndShort(r.session.actualGmv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h4 className={H4}>Giờ &amp; kỷ luật</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs mt-2">
              <tbody>
                {hoursRow.some((p) => p && p.hostHours > 0) && <KV k={`Giờ host ${monthShort(months[0])}–${monthShort(month)} (h)`} v={hoursRow.map((p) => fmtFixed(p?.hostHours ?? 0, 0)).join(" · ")} />}
                {hoursRow.some((p) => p && p.assistantHours > 0) && <KV k={`Giờ trợ ${monthShort(months[0])}–${monthShort(month)} (h)`} v={hoursRow.map((p) => fmtFixed(p?.assistantHours ?? 0, 0)).join(" · ")} />}
                <tr className="border-t border-[var(--border)]/60">
                  <td colSpan={2} className="py-1.5">
                    <span className="text-[var(--text-muted)]">Kênh {monthShort(month)}</span>
                    <span className="flex flex-wrap gap-1 mt-1">
                      {curP
                        ? [...curP.channelHours].sort((a, b) => b[1] - a[1]).map(([k, h]) => {
                            const [b, pl, role] = k.split("|");
                            const label = channelLabel(channels.get(`${b}|${pl}`));
                            return (
                              <span key={k} className="text-2xs px-1.5 py-px rounded-md border border-[var(--border)] bg-[var(--surface-base)] tabular-nums">
                                {role === "co_host" ? "trợ " : ""}{label === "—" ? pl : label} <b>{fmtFixed(h, 0)}h</b>
                              </span>
                            );
                          })
                        : <span className="text-[var(--text-faint)]">không có ca</span>}
                    </span>
                  </td>
                </tr>
                <KV k="Ca trễ tính cho người này" v={String(curP?.late ?? 0)} />
                <KV k="Nhường ca" v={`${gave} được duyệt · được nhờ nhận ${asked}`} />
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className={SECTION}>
        <ReviewNote talentId={id} month={month} />
      </div>
    </div>
  );
};

const KV: React.FC<{ k: string; v: string }> = ({ k, v }) => (
  <tr className="border-t border-[var(--border)]/60 first:border-t-0">
    <td className="py-1.5 pr-3 text-[var(--text-muted)] whitespace-nowrap">{k}</td>
    <td className="py-1.5 text-right tabular-nums">{v}</td>
  </tr>
);

const IndexChart: React.FC<{ series: { key: string; cells: (IndexCell | null)[] }[]; months: string[]; color: (k: string) => string; channels: Map<string, ReviewChannel> }> = ({ series, months, color, channels }) => {
  const W = 520, H = 190, m = { l: 34, r: 12, t: 10, b: 22 };
  const vals = series.flatMap((s) => s.cells.filter(Boolean).map((c) => c!.value));
  const lo = 0.3, hi = Math.min(2.5, Math.ceil(Math.max(1.5, ...vals) * 2) / 2 + 0.1);
  const clamp = (v: number) => Math.max(lo, Math.min(hi, v));
  const X = (i: number) => m.l + (i * (W - m.l - m.r)) / Math.max(1, months.length - 1);
  const Y = (v: number) => m.t + ((hi - clamp(v)) / (hi - lo)) * (H - m.t - m.b);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto mt-2" role="img" aria-label="Chỉ số theo kênh qua các tháng">
      {[0.5, 1, 1.5, 2, 2.5].filter((t) => t <= hi).map((t) => (
        <g key={t}>
          <line x1={m.l} x2={W - m.r} y1={Y(t)} y2={Y(t)} stroke="var(--border)" strokeDasharray={t === 1 ? "4 3" : undefined} strokeWidth={t === 1 ? 1.5 : 1} />
          <text x={m.l - 5} y={Y(t) + 4} fontSize="11" fill="var(--text-faint)" textAnchor="end">{fx(t)}</text>
        </g>
      ))}
      {months.map((mo, i) => <text key={mo} x={X(i)} y={H - 5} fontSize="11" fill="var(--text-faint)" textAnchor="middle">{monthShort(mo)}</text>)}
      {series.map((s) => {
        const col = color(s.key);
        const pts = s.cells.map((c, i) => (c ? { x: X(i), y: Y(c.value), c } : null)).filter((p): p is { x: number; y: number; c: IndexCell } => !!p);
        const plat = channels.get(s.key)?.platform;
        const dash = plat ? LINE_DASH[plat] : undefined;
        return (
          <g key={s.key}>
            <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={col} strokeWidth="2" strokeDasharray={dash} />
            {pts.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="4.5" fill={col} fillOpacity={p.c.shifts < MIN_SHIFTS_MONTH ? 0.3 : 1}>
                <title>{`${channelLabel(channels.get(s.key))}: ${fx(p.c.value)} · ${p.c.shifts} ca`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
};

const ReviewNote: React.FC<{ talentId: string; month: string }> = ({ talentId, month }) => {
  const { showToast } = useToast();
  const [rows, setRows] = useState<TalentReview[] | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [action, setAction] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchTalentReviews(talentId, shiftMonth(month, -2), month)
      .then((r) => {
        if (!alive) return;
        setRows(r);
        const mine = r?.find((x) => x.month === month);
        setNote(mine?.note ?? "");
        setAction(mine?.action ?? "");
      })
      .catch(() => alive && setRows(null));
    return () => { alive = false; };
  }, [talentId, month]);
  if (rows === undefined) return <p className="text-xs text-[var(--text-faint)]">Đang tải ghi chú review…</p>;
  if (rows === null) return <p className="text-xs text-[var(--text-faint)]">{featureOffText("ghi chú review")}</p>;
  const saved = rows.find((x) => x.month === month);
  const earlier = rows.filter((x) => x.month < month);
  const dirty = note.trim() !== (saved?.note ?? "") || action.trim() !== (saved?.action ?? "");
  const save = async () => {
    setSaving(true);
    try {
      const r = await saveTalentReview(month, talentId, note, action);
      setRows([...(r ? [r] : []), ...rows.filter((x) => x.month !== month)].sort((a, b) => b.month.localeCompare(a.month)));
      showToast(r ? "Đã lưu review" : "Đã xoá review tháng này", "success");
    } catch (e) {
      showToast(`Không lưu được: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };
  const area = "w-full bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-3 py-2 text-base sm:text-sm text-[var(--text)] focus:outline-none focus:border-[var(--accent)]";
  return (
    <div>
      <h4 className="text-xs font-black text-[var(--text)]">Review {fmtMonth(month)} <span className="font-normal text-[var(--text-faint)]">· tuỳ chọn, chỉ trainer / quản lý thấy</span></h4>
      {earlier.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {earlier.map((r) => (
            <div key={r.month} className="text-xs rounded-lg bg-[var(--surface-base)] border border-[var(--border)] px-3 py-2">
              <p className="text-2xs font-bold text-[var(--text-muted)]">{fmtMonth(r.month)}</p>
              {r.note && <p className="text-[var(--text)] whitespace-pre-wrap">{r.note}</p>}
              {r.action && <p className="text-[var(--text-muted)] whitespace-pre-wrap mt-0.5"><b>Việc cần làm:</b> {r.action}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        <label className="text-2xs font-bold text-[var(--text-muted)]">Đánh giá
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className={`${area} mt-1`} placeholder="Điểm mạnh, điểm cần cải thiện tháng này" />
        </label>
        <label className="text-2xs font-bold text-[var(--text-muted)]">Việc cần làm (tháng sau đối chiếu)
          <textarea value={action} onChange={(e) => setAction(e.target.value)} rows={3} maxLength={1000} className={`${area} mt-1`} placeholder="Ví dụ: xem lại 3 ca hiệu suất thấp nhất, tập mở ca giữ chân" />
        </label>
      </div>
      <div className="mt-2 flex items-center justify-end gap-3">
        {saved && <span className="text-2xs text-[var(--text-faint)]">Lưu lúc {new Date(saved.updatedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}</span>}
        <button type="button" onClick={save} disabled={!dirty || saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold seg-on disabled:opacity-40 min-h-[32px]">
          <Save className="w-3.5 h-3.5" /> {saving ? "Đang lưu…" : "Lưu review"}
        </button>
      </div>
    </div>
  );
};

