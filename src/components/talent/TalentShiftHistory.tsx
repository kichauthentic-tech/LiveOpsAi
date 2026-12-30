import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ExternalLink, LayoutList, Table2 } from "lucide-react";
import type { Brand, LiveSession, Talent } from "../../types";
import { getTodayDate } from "../../lib/dateUtils";
import { fmtDateVn, fmtFixed } from "../../lib/format";
import { METRIC } from "../../lib/metricGlossary";
import { errorMessage } from "../../lib/errorMessage";
import { channelKey, historyMonths, historyRows, lateMap, myTimesheet, talentMap, type HistoryRow } from "../../lib/shiftLog/history";
import type { FeedLate } from "../../lib/shiftLog/sheetRows";
import { fetchSessionTimeChecksFor } from "../../lib/db/sessionTimeChecks";
import { fetchLateReasons } from "../../lib/db/lateReasons";
import { isMine } from "../../lib/talent/myShifts";
import { AdsCostInput } from "../AdsCostInput";

// "Lịch sử ca" (23/12, host/trợ xin một màn giống Google Sheet REPORT_Tracking): sổ ca cùng cột với tab từng kênh + bảng công tháng
// của chính mình. Ca của mình có ô nhập Ads cost. Ca cũ người khác tải theo brand × tháng khi chọn kênh (loadTalentPast).

interface Props {
  /** Danh sách thô (gồm ca loại khỏi báo cáo) — cùng mảng với thu nhập ở tab Tôi, để giờ công không ra hai số. */
  sessions: LiveSession[];
  pastSessions: LiveSession[];
  onNeedPast: (brandId: string, month: string) => Promise<void>;
  brands: Brand[];
  talents: Talent[];
  myTalentId?: string;
  onSessionsUpdated: (sessions: LiveSession[]) => void;
}

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const weekday = (d: string) => WEEKDAY[new Date(`${d}T00:00:00`).getDay()];
const int = (v: number | null | undefined) => (v == null ? "" : Math.round(v).toLocaleString("vi-VN"));
const pct = (v: number | null) => (v == null ? "" : `${fmtFixed(v * 100, 2)}%`);
const hours = (min: number) => (min > 0 ? (Math.round((min / 60) * 100) / 100).toLocaleString("vi-VN") : "");

interface Col {
  label: string;
  cell: (r: HistoryRow) => React.ReactNode;
  only?: "TikTok" | "Shopee";
  text?: boolean;
  title?: string;
}

/** Tên cột theo sàn đang hiện trong bảng; bảng có cả hai sàn thì ghi cả hai tên. */
const both = (platforms: Set<string>, tiktok: string, shopee: string) => [platforms.has("TikTok") && tiktok, platforms.has("Shopee") && shopee].filter(Boolean).join(" / ") || tiktok;

const COLS = (platforms: Set<string>, onSaved: (s: LiveSession) => void): Col[] => [
  // Đứng đầu để điện thoại 375px thấy ô nhập mà không phải kéo ngang.
  { label: "Ads cost", cell: (r) => (r.canEnterAds ? <AdsCostInput session={r.session} onSaved={onSaved} /> : int(r.session.report?.adsCost)) },
  { label: "Giờ live", cell: (r) => (r.state === "cancelled" ? "" : hours(r.liveMinutes)) },
  { label: "Host", text: true, cell: (r) => r.host },
  { label: "Trợ", text: true, cell: (r) => r.tro },
  { label: "GMV Live", cell: (r) => <b className="text-[var(--text)]">{int(r.gmvLive)}</b> },
  { label: "GMV/giờ", cell: (r) => int(r.gmvPerHour) },
  { label: both(platforms, METRIC.aov, METRIC.abs), cell: (r) => int(r.aov) },
  { label: "ATC", only: "Shopee", cell: (r) => int(r.atc) },
  { label: both(platforms, METRIC.views, METRIC.viewers), cell: (r) => int(r.views) },
  { label: METRIC.liveImpressions, only: "TikTok", cell: (r) => int(r.impressions) },
  { label: METRIC.err, only: "TikTok", cell: (r) => pct(r.err) },
  { label: METRIC.liveCtr, only: "TikTok", cell: (r) => pct(r.ctrLive) },
  { label: METRIC.ctor, only: "TikTok", cell: (r) => pct(r.ctor) },
  { label: both(platforms, METRIC.avgView, METRIC.avgViewingDuration), title: "Giây", cell: (r) => int(r.avgView) },
  { label: "GPM", only: "Shopee", cell: (r) => int(r.gpm) },
  { label: "Trễ", text: true, title: "Giờ room bật trễ chỉ có ở ca của bạn", cell: (r) => r.late },
  { label: "Ghi chú ca", text: true, cell: (r) => r.statusLive },
  {
    label: "Link",
    text: true,
    cell: (r) =>
      [r.link1, r.link2].filter((l) => /^https?:\/\//i.test(l)).map((l, i) => (
        <a key={l} href={l} target="_blank" rel="noreferrer" className="mr-2 inline-flex items-center gap-1 font-bold text-[var(--accent-text)]">
          {i + 1}
          <ExternalLink className="w-3 h-3" />
        </a>
      ))
  },
  { label: "Nguồn số", text: true, cell: (r) => r.source }
];

const selectCls = "min-h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] px-2 text-xs font-bold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]";
const TH = "py-2.5 px-2.5 font-semibold whitespace-nowrap";
const TD = "py-2 px-2.5 whitespace-nowrap tabular-nums";

export const TalentShiftHistory: React.FC<Props> = ({ sessions, pastSessions, onNeedPast, brands, talents, myTalentId, onSessionsUpdated }) => {
  const today = getTodayDate();
  const [view, setView] = useState<"log" | "timesheet">("log");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [channel, setChannel] = useState(""); // "" = ca của tôi, mọi kênh
  const [onlyMissingAds, setOnlyMissingAds] = useState(false);
  const [mobileLayout, setMobileLayout] = useState<"cards" | "table">("cards");
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const names = useMemo(() => talentMap(talents), [talents]);
  const months = useMemo(() => historyMonths(sessions, today), [sessions, today]);

  const all = useMemo(() => {
    const have = new Set(sessions.map((s) => s.id));
    return [...sessions, ...pastSessions.filter((s) => !have.has(s.id))];
  }, [sessions, pastSessions]);

  const channels = useMemo(() => {
    const visible = new Map(brands.map((b) => [b.id, b.name]));
    const out = new Map<string, string>();
    for (const s of sessions) if (visible.has(s.brandId)) out.set(channelKey(s), `${visible.get(s.brandId)} · ${s.platform || "TikTok"}`);
    return [...out].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [sessions, brands]);

  // Kênh: xin tải ca cũ của brand trong tháng (đã có thì trả ngay).
  const brandId = channel.split("|")[0];
  const [load, setLoad] = useState<{ key: string; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const wanted = view === "log" && brandId ? `${brandId}|${month}|${retry}` : "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    onNeedPast(brandId, month).then(
      () => { if (alive) setLoad({ key: wanted }); },
      (e) => { if (alive) setLoad({ key: wanted, error: errorMessage(e) }); }
    );
    return () => { alive = false; };
  }, [wanted, onNeedPast, brandId, month]);
  const loading = !!wanted && load?.key !== wanted;
  const loadError = wanted && load?.key === wanted ? load.error : undefined;

  // Trễ thật + lý do: chỉ hỏi ca của mình trong tháng (RLS chặn ca người khác). Lỗi ⇒ cột Trễ chỉ còn phần đã khai.
  const myIds = useMemo(() => sessions.filter((s) => s.date.startsWith(month) && s.date <= today && isMine(s, myTalentId)).map((s) => s.id).sort().join(","), [sessions, month, today, myTalentId]);
  const [lateRaw, setLateRaw] = useState<{ ids: string; checks: Awaited<ReturnType<typeof fetchSessionTimeChecksFor>>; reasons: Awaited<ReturnType<typeof fetchLateReasons>> } | null>(null);
  useEffect(() => {
    if (!myIds) return;
    let alive = true;
    const ids = myIds.split(",");
    Promise.all([fetchSessionTimeChecksFor(ids).catch(() => []), fetchLateReasons(ids).catch(() => null)]).then(([checks, reasons]) => {
      if (alive) setLateRaw({ ids: myIds, checks, reasons });
    });
    return () => { alive = false; };
  }, [myIds]);
  const lates = useMemo<Map<string, FeedLate>>(() => (lateRaw && lateRaw.ids === myIds ? lateMap(sessions, lateRaw.checks, lateRaw.reasons) : new Map()), [lateRaw, myIds, sessions]);

  const rows = useMemo(() => historyRows({ sessions: all, month, channel: channel || null, today, myTalentId, talents: names, lates }), [all, month, channel, today, myTalentId, names, lates]);
  const sheet = useMemo(() => myTimesheet(sessions, month, today, myTalentId, names), [sessions, month, today, myTalentId, names]);

  const missingAds = rows.filter((r) => r.canEnterAds && r.session.report?.adsCost == null).length;
  const shownRows = onlyMissingAds && missingAds > 0 ? rows.filter((r) => r.canEnterAds && r.session.report?.adsCost == null) : rows;
  const platforms = new Set(shownRows.map((r) => r.platform));
  const onSavedSession = (s: LiveSession) => onSessionsUpdated([s]);
  const cols = COLS(platforms, onSavedSession).filter((c) => !c.only || platforms.has(c.only));
  const active = shownRows.filter((r) => r.state !== "cancelled");
  const monthText = (m: string) => `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto px-1 text-lg font-black text-[var(--text)]">Lịch sử ca</h2>
        <div className="flex rounded-lg border border-[var(--border)] overflow-hidden" role="group" aria-label="Cách xem">
          {([["log", "Sổ ca"], ["timesheet", "Bảng công"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`min-h-10 px-3 text-xs font-bold ${view === id ? "seg-on" : "text-[var(--text-muted)]"}`}>
              {label}
            </button>
          ))}
        </div>
        <select aria-label="Tháng" value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls}>
          {months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}
        </select>
        {view === "log" && (
          <select aria-label="Kênh" value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
            <option value="">Ca của tôi, mọi kênh</option>
            {channels.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        )}
      </div>

      {view === "log" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-xs text-[var(--text-muted)]">
              {active.length} ca · {hours(active.reduce((a, r) => a + r.liveMinutes, 0)) || 0} giờ
              {channel && ` · GMV ${int(active.reduce((a, r) => a + (r.gmvLive ?? 0), 0))}`}
              {loading && " · đang tải ca cũ..."}
            </p>
            <div className="flex items-center gap-2">
              {missingAds > 0 && (
                <button
                  type="button"
                  aria-pressed={onlyMissingAds}
                  onClick={() => setOnlyMissingAds((v) => !v)}
                  className={`min-h-8 px-2.5 rounded-full border text-xs font-bold transition-colors ${
                    onlyMissingAds
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  }`}
                >
                  Chưa nhập Ads ({missingAds})
                </button>
              )}
              <div className="flex md:hidden rounded-lg border border-[var(--border)] overflow-hidden" role="group" aria-label="Kiểu hiển thị">
                <button
                  type="button"
                  aria-pressed={mobileLayout === "cards"}
                  onClick={() => setMobileLayout("cards")}
                  title="Dạng thẻ"
                  className={`p-1.5 min-h-8 ${mobileLayout === "cards" ? "seg-on" : "text-[var(--text-muted)]"}`}
                >
                  <LayoutList className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-pressed={mobileLayout === "table"}
                  onClick={() => setMobileLayout("table")}
                  title="Dạng bảng"
                  className={`p-1.5 min-h-8 ${mobileLayout === "table" ? "seg-on" : "text-[var(--text-muted)]"}`}
                >
                  <Table2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          {loadError && (
            <p role="alert" className="text-xs text-rose-300">
              Chưa tải được ca cũ: {loadError}{" "}
              <button type="button" onClick={() => setRetry((x) => x + 1)} className="font-bold underline">Thử lại</button>
            </p>
          )}

          {/* Mobile Card view: dễ đọc trên điện thoại & nhập Ads cost không bị chạm nhầm khi cuộn ngang. */}
          {mobileLayout === "cards" && (
            <div className="md:hidden space-y-2">
              {shownRows.map((r) => {
                const open = expandedCardId === r.id;
                const links = [r.link1, r.link2].filter((l) => /^https?:\/\//i.test(l));
                return (
                  <article
                    key={r.id}
                    className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5 ${r.state === "active" ? "" : "opacity-65"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-black text-[var(--text)]">
                          {weekday(r.date)} {fmtDateVn(r.date, false)} · <span className="font-mono">{r.start}–{r.end}</span>
                        </p>
                        <p className="text-2xs text-[var(--text-muted)] truncate">
                          {r.brand} · {r.platform}
                          {r.liveMinutes > 0 && ` · ${hours(r.liveMinutes)}g`}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-black tabular-nums text-[var(--text)]">{r.gmvLive != null ? int(r.gmvLive) : "—"}</p>
                        <p className="text-2xs tabular-nums text-[var(--text-faint)]">{r.gmvPerHour != null ? `${int(r.gmvPerHour)}/g` : "GMV Live"}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-muted)]">
                      <div className="text-2xs text-[var(--text-muted)] min-w-0">
                        {r.host && <span>Host: <b className="text-[var(--text)]">{r.host}</b></span>}
                        {r.tro && <span>{r.host ? " · " : ""}Trợ: <b className="text-[var(--text)]">{r.tro}</b></span>}
                      </div>
                      {r.canEnterAds ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-2xs font-bold text-[var(--text-faint)]">Ads:</span>
                          <AdsCostInput session={r.session} onSaved={onSavedSession} className="w-28" />
                        </div>
                      ) : r.session.report?.adsCost != null ? (
                        <span className="text-2xs tabular-nums text-[var(--text-muted)]">Ads: <b>{int(r.session.report.adsCost)}</b></span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedCardId(open ? null : r.id)}
                      aria-expanded={open}
                      className="w-full flex items-center justify-between pt-1 text-2xs font-bold text-[var(--text-faint)] hover:text-[var(--text)]"
                    >
                      <span>{open ? "Thu gọn chỉ số" : "Xem thêm chỉ số"}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
                    </button>

                    {open && (
                      <div className="pt-2 border-t border-[var(--border-muted)] grid grid-cols-2 gap-x-3 gap-y-1.5 text-2xs text-[var(--text-muted)]">
                        <div>{r.platform === "Shopee" ? METRIC.abs : METRIC.aov}: <b className="text-[var(--text)] tabular-nums">{int(r.aov) || "—"}</b></div>
                        <div>{r.platform === "Shopee" ? METRIC.viewers : METRIC.views}: <b className="text-[var(--text)] tabular-nums">{int(r.views) || "—"}</b></div>
                        {r.platform === "TikTok" && (
                          <>
                            <div>{METRIC.liveImpressions}: <b className="text-[var(--text)] tabular-nums">{int(r.impressions) || "—"}</b></div>
                            <div>{METRIC.err}: <b className="text-[var(--text)] tabular-nums">{pct(r.err) || "—"}</b></div>
                            <div>{METRIC.liveCtr}: <b className="text-[var(--text)] tabular-nums">{pct(r.ctrLive) || "—"}</b></div>
                            <div>{METRIC.ctor}: <b className="text-[var(--text)] tabular-nums">{pct(r.ctor) || "—"}</b></div>
                          </>
                        )}
                        {r.platform === "Shopee" && (
                          <>
                            <div>ATC: <b className="text-[var(--text)] tabular-nums">{int(r.atc) || "—"}</b></div>
                            <div>GPM: <b className="text-[var(--text)] tabular-nums">{int(r.gpm) || "—"}</b></div>
                          </>
                        )}
                        <div>{r.platform === "Shopee" ? METRIC.avgViewingDuration : METRIC.avgView}: <b className="text-[var(--text)] tabular-nums">{int(r.avgView) ? `${int(r.avgView)}s` : "—"}</b></div>
                        <div>Nguồn: <b className="text-[var(--text)]">{r.source || "—"}</b></div>
                        {r.late && <div className="col-span-2 text-amber-300">Trễ: {r.late}</div>}
                        {r.statusLive && <div className="col-span-2">Ghi chú: {r.statusLive}</div>}
                        {links.length > 0 && (
                          <div className="col-span-2 flex items-center gap-3">
                            {links.map((l, i) => (
                              <a key={l} href={l} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[var(--accent-text)]">
                                Link {i + 1} <ExternalLink className="w-3 h-3" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
              {shownRows.length === 0 && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
                  {loading ? "Đang tải..." : `Không có ca nào trong ${monthText(month).toLowerCase()}.`}
                </div>
              )}
            </div>
          )}

          <div className={`${mobileLayout === "cards" ? "hidden md:block" : ""} overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]`}>
            <table className="w-full text-xs text-[var(--text-muted)]">
              <thead>
                <tr className="border-b border-[var(--border)] text-2xs text-[var(--text-faint)]">
                  <th className={`${TH} sticky-col text-left`}>Ca</th>
                  {!channel && <th className={`${TH} text-left`}>Kênh</th>}
                  {cols.map((c) => <th key={c.label} title={c.title} className={`${TH} ${c.text ? "text-left" : "text-right"}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr key={r.id} data-open={!!channel && r.mine} className={`border-b border-[var(--border-muted)] last:border-0 ${r.state === "active" ? "" : "opacity-60"}`}>
                    <td className={`${TD} sticky-col`}>
                      <b className="text-[var(--text)]">{weekday(r.date)} {fmtDateVn(r.date, false)}</b>
                      <span className="block text-2xs">{r.start}–{r.end}</span>
                    </td>
                    {!channel && <td className={TD}>{r.brand} · {r.platform}</td>}
                    {cols.map((c) => <td key={c.label} className={`${TD} ${c.text ? "text-left" : "text-right"}`}>{c.cell(r)}</td>)}
                  </tr>
                ))}
                {shownRows.length === 0 && (
                  <tr><td colSpan={cols.length + 2} className="p-6 text-center">{loading ? "Đang tải..." : `Không có ca nào trong ${monthText(month).toLowerCase()}.`}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full text-xs text-[var(--text-muted)]">
            <thead>
              <tr className="border-b border-[var(--border)] text-2xs text-[var(--text-faint)]">
                <th className={`${TH} sticky-col text-left`}>Vai</th>
                <th className={`${TH} text-right`}>Số ca</th>
                <th className={`${TH} text-right`}>Giờ công</th>
                <th className={`${TH} text-right`} title="Host sau 00:00, trợ sau 23:00. Đã nằm trong Giờ công.">Giờ đêm</th>
                <th className={`${TH} text-right`}>OT (giờ)</th>
                <th className={`${TH} text-right`}>KT sớm (giờ)</th>
                <th className={`${TH} text-right`}>Trễ (lần)</th>
                {sheet[0]?.days.map((_, i) => {
                  const d = `${month}-${String(i + 1).padStart(2, "0")}`;
                  return <th key={d} className={`${TH} text-right ${weekday(d) === "CN" ? "text-rose-300" : ""}`}>{i + 1}<span className="block font-normal">{weekday(d)}</span></th>;
                })}
              </tr>
            </thead>
            <tbody>
              {sheet.map((r) => (
                <tr key={r.role} className="border-b border-[var(--border-muted)] last:border-0">
                  <td className={`${TD} sticky-col font-bold text-[var(--text)]`}>{r.role === "host" ? "Host" : "Trợ"}</td>
                  <td className={`${TD} text-right`}>{r.shifts}</td>
                  <td className={`${TD} text-right font-bold text-[var(--text)]`}>{hours(r.minutes)}</td>
                  <td className={`${TD} text-right`}>{hours(r.night)}</td>
                  <td className={`${TD} text-right`}>{hours(r.ot)}</td>
                  <td className={`${TD} text-right`}>{hours(r.early)}</td>
                  <td className={`${TD} text-right`}>{r.lateCount || ""}</td>
                  {r.days.map((m, i) => <td key={i} className={`${TD} text-right`}>{hours(m)}</td>)}
                </tr>
              ))}
              {sheet.length === 0 && <tr><td colSpan={7} className="p-6 text-center">Chưa có giờ công trong {monthText(month).toLowerCase()}.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
