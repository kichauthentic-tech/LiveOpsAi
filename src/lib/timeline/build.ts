import { type SchedulePlatform } from "../reportPlatform";
import { addDays } from "../dateUtils";
import { getCampaignDayInfo, resolveCampBucketType, type CampOverrides, campNames } from "../campaignDays";
import { daysBetween, dm, mil, span, vn } from "./dates";
import type { NumLane, TimelineSpec, Words } from "./spec";
import type { ChangePoint, Finding, GiftSales, SegKey, Stage, TimelineBar, TimelineDay } from "./types";

const TIKTOK_WORDS: Words = { gmv: "GMV", live: "LIVE GMV", visit: "khách vào shop" };

const avg = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
/** Doanh số thì bỏ ngày có đơn rất lớn: mọi mức "mỗi ngày" là mức của ngày thường. */
const nums = (days: TimelineDay[], k: keyof TimelineDay): number[] => days.filter((d) => k !== "gmv" || !d.bigOrders).map((d) => d[k]).filter((x): x is number => typeof x === "number");
export const mean = (days: TimelineDay[], k: keyof TimelineDay): number | null => avg(nums(days, k));
export const between = (days: TimelineDay[], a: string, b: string): TimelineDay[] => days.filter((d) => d.date >= a && d.date <= b);

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
/**
 * Đánh dấu ngày có vài đơn rất lớn: doanh số VÀ giá trị mỗi đơn đều trên 3 lần ngày giữa của kỳ. Ngày campaign bán nhiều đơn cỡ thường thì
 * không dính (giá trị đơn không đổi). Thiếu luật này thì 2 đơn 100M đủ biến một quãng ế thành "mạnh nhất".
 */
export function markBigOrders(days: TimelineDay[]): TimelineDay[] {
  const ds = days.filter((d) => (d.gmv ?? 0) > 0 && (d.orders ?? 0) > 0);
  if (ds.length < 10) return days;
  const sales = middle(ds.map((d) => d.gmv!)), value = middle(ds.map((d) => d.gmv! / d.orders!));
  return days.map((d) => (d.gmv != null && d.orders && d.gmv > sales * 3 && d.gmv / d.orders > value * 3 ? { ...d, bigOrders: true } : d));
}

/** Cả kỳ chưa có số cả shop mà đã có số phiên ⇒ đọc theo LIVE GMV, để màn vẫn dùng được trong lúc chờ file. */
export const isLiveOnly = (days: TimelineDay[]): boolean => days.every((d) => d.gmv == null) && days.some((d) => d.liveGmv != null);
export const asLiveBasis = (days: TimelineDay[]): TimelineDay[] => days.map((d) => ({ ...d, gmv: d.liveGmv ?? 0 }));

export type CampOf = (date: string) => CampOverrides | undefined;

const CAMP_NAME = { midmonth: "Giữa tháng", payday: "Payday" } as const;

/** Khung campaign của kỳ (theo Kế Hoạch Tháng, thiếu thì lịch cố định) thành thanh. */
export function campBars(start: string, end: string, platform: SchedulePlatform, campOf: CampOf): TimelineBar[] {
  const out: TimelineBar[] = [];
  for (const d of daysBetween(start, end)) {
    const type = resolveCampBucketType(d, platform, campOf(d));
    if (type === "daily") continue;
    const info = getCampaignDayInfo(d, platform);
    // Đợt ngày đôi mang tên ngày đôi; 30–31/12 và 31/1 thuộc đợt của tháng sau.
    const dd = info?.type === "dday" ? info.label.replace(/^D-Day /, "").replace("/", ".") : `${+d.slice(5, 7)}.${+d.slice(5, 7)}`;
    const name = campNames({ ...CAMP_NAME, dday: dd }, d.slice(0, 7), platform)[type];
    const last = out[out.length - 1];
    if (last && last.name === name && addDays(last.end, 1) === d) last.end = d;
    else out.push({ id: `c${d}`, lane: "camp", name, start: d, end: d, orders: null, gmv: null });
  }
  return out;
}

const SPLIT_RATIO = 2;
const SPLIT_MIN_DAYS = 2;

/** Điểm tách rõ nhất trong một quãng ngày thường: hai phía lệch nhau từ 2 lần trở lên và đáng kể so với cả kỳ. */
function splitPoint(days: TimelineDay[], periodAvg: number): number | null {
  if (days.length < SPLIT_MIN_DAYS * 2 || days.some((d) => d.gmv == null)) return null;
  let best: { i: number; diff: number } | null = null;
  for (let i = SPLIT_MIN_DAYS; i <= days.length - SPLIT_MIN_DAYS; i++) {
    const a = mean(days.slice(0, i), "gmv"), b = mean(days.slice(i), "gmv");
    if (a == null || b == null) continue;
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (hi - lo < periodAvg * 0.5 || hi < lo * SPLIT_RATIO) continue;
    if (!best || hi - lo > best.diff) best = { i, diff: hi - lo };
  }
  return best?.i ?? null;
}

/** Giai đoạn = từng đợt campaign, và các quãng giữa hai đợt (tách đôi khi GMV đổi hẳn ở giữa). */
export function buildStages(days: TimelineDay[], camps: TimelineBar[]): Stage[] {
  if (!days.length) return [];
  const start = days[0].date, end = days[days.length - 1].date;
  const periodAvg = mean(days, "gmv") ?? 0;
  const cuts: { start: string; end: string; label: string }[] = [];
  let cur = start;
  for (const c of camps) {
    if (c.end < start || c.start > end) continue;
    const s = c.start < start ? start : c.start, e = c.end > end ? end : c.end;
    // Khoảng hở một ngày giữa hai đợt (12/11 giữa 11.11 và giữa tháng) không thành giai đoạn riêng: nhập vào đợt trước.
    if (cur < s) {
      if (cuts.length && addDays(cur, 1) === s) cuts[cuts.length - 1].end = cur;
      else cuts.push({ start: cur, end: addDays(s, -1), label: "" });
    }
    cuts.push({ start: s, end: e, label: c.name });
    cur = addDays(e, 1);
  }
  if (cur <= end) cuts.push({ start: cur, end, label: "" });
  const out: Stage[] = [];
  // Giai đoạn vắt qua chỗ hết file (3 tháng, tháng cuối chưa có số) thì cắt tại đó: ngày không có số không được tính là yếu.
  const known = cuts.flatMap((c) => {
    const ds = between(days, c.start, c.end);
    const i = ds.findIndex((d, k) => k > 0 && (d.gmv == null) !== (ds[k - 1].gmv == null));
    return i < 0 ? [c] : [{ ...c, end: ds[i - 1].date }, { ...c, start: ds[i].date }];
  });
  for (const c of known) {
    const ds = between(days, c.start, c.end);
    const i = c.label ? null : splitPoint(ds, periodAvg);
    if (i == null) out.push(stageOf(ds, c.label || "Giữa các đợt"));
    else out.push(stageOf(ds.slice(0, i), "Giữa các đợt"), stageOf(ds.slice(i), "Giữa các đợt"));
  }
  for (const s of out) {
    if (s.gmvPerDay == null || periodAvg <= 0) continue;
    if (s.gmvPerDay >= periodAvg * 1.5) s.tone = "high";
    else if (s.gmvPerDay <= periodAvg * 0.6) s.tone = "low";
  }
  return out;
}

function stageOf(ds: TimelineDay[], label: string): Stage {
  const n = ds.length;
  return {
    start: ds[0].date, end: ds[n - 1].date, label, days: n,
    gmvPerDay: mean(ds, "gmv"), hoursPerDay: nums(ds, "hours").reduce((a, b) => a + b, 0) / n, tone: "normal"
  };
}
/** Chuyển đổi của một quãng = tổng đơn ÷ tổng lượt nhấp, không lấy trung bình các tỷ lệ ngày. */
function conversion(ds: TimelineDay[]): number | null {
  const v = ds.filter((d) => d.conv != null).reduce((a, d) => a + (d.clicks ?? 0), 0);
  return v > 0 ? (ds.reduce((a, d) => a + (d.orders ?? 0), 0) / v) * 100 : null;
}

export const overlaps = (b: TimelineBar, a: string, z: string): boolean => b.start <= z && b.end >= a;
/** Chương trình "có chạy" trong giai đoạn: phủ từ nửa số ngày, và có ra đơn (hoặc lớp không đếm đơn). */
const runsThrough = (b: TimelineBar, s: Pick<Stage, "start" | "end">): boolean =>
  b.orders !== 0 && daysBetween(b.start > s.start ? b.start : s.start, b.end < s.end ? b.end : s.end).length * 2 >= daysBetween(s.start, s.end).length;

/** Khung Flash Sale không ra đơn, campaign sàn đã hết sản phẩm: vẫn vẽ, nhưng không phải thứ làm GMV đổi. */
const silent = (b: TimelineBar): boolean => !!b.idle || (b.lane === "flash" && b.orders === 0);
const VERB = (b: TimelineBar): string => (b.lane === "camp" ? `Mở ${b.name}` : b.lane === "stock" ? b.name : `Bật ${b.name}`);

/** Mốc đánh số: ngày có nhiều thứ đổi hoặc hàng hết / về, xếp theo mức GMV đổi quanh ngày đó. */
export function changePoints(days: TimelineDay[], bars: TimelineBar[], max = 9): ChangePoint[] {
  if (!days.length) return [];
  const start = days[0].date, end = days[days.length - 1].date;
  const map = new Map<string, { items: string[]; w: number }>();
  const push = (d: string, text: string, w: number) => {
    if (d <= start || d > end) return;
    const e = map.get(d) ?? { items: [], w: 0 };
    e.items.push(text); e.w += w;
    map.set(d, e);
  };
  for (const b of [...bars].sort((a, c) => (c.orders ?? 1e9) - (a.orders ?? 1e9))) {
    if (b.lane === "note" || b.undated || silent(b)) continue;
    push(b.start, VERB(b), b.lane === "camp" ? 2 : b.lane === "stock" ? 2.5 : 1);
    if (b.lane !== "stock" && b.lane !== "camp" && !b.endEstimated) push(addDays(b.end, 1), `Hết ${b.name}`, 1);
  }
  for (const s of adsSwitches(days)) push(s.date, s.on ? "Bật Ads" : "Tắt Ads", 2.5);
  const scored = [...map.entries()].filter(([, e]) => e.w >= 2).map(([date, e]) => {
    const a = mean(between(days, addDays(date, -7), addDays(date, -1)), "gmv"), z = mean(between(days, date, addDays(date, 6)), "gmv");
    const shift = a && z ? Math.min(3, Math.abs(Math.log2(Math.max(z, 1) / Math.max(a, 1)))) : 0.5;
    return { date, e, score: e.w * (0.5 + shift) };
  });
  const picked: typeof scored = [];
  for (const s of scored.sort((a, b) => b.score - a.score)) {
    if (picked.length >= max) break;
    if (!picked.some((p) => Math.abs(daysBetween(p.date < s.date ? p.date : s.date, p.date < s.date ? s.date : p.date).length - 1) < 2)) picked.push(s);
  }
  return picked.sort((a, b) => a.date.localeCompare(b.date)).map(({ date, e }) => ({
    date, items: e.items, text: e.items.slice(0, 2).join(". ") + (e.items.length > 2 ? ` và ${e.items.length - 2} thay đổi khác` : "")
  }));
}

/** Ngày Ads tắt hẳn hoặc bật lại: hai phía mốc đều kéo dài từ 3 ngày. Dưới 15% mức thường ngày coi là tắt. */
export function adsSwitches(days: TimelineDay[]): { date: string; on: boolean }[] {
  const ds = days.filter((d) => d.ads != null);
  const spent = ds.map((d) => d.ads!).filter((v) => v > 0).sort((a, b) => a - b);
  if (spent.length < 5) return [];
  const floor = spent[Math.floor(spent.length / 2)] * 0.15;
  const runs: { on: boolean; start: string; n: number }[] = [];
  for (const d of ds) {
    const on = d.ads! >= floor, last = runs[runs.length - 1];
    if (last?.on === on) last.n++; else runs.push({ on, start: d.date, n: 1 });
  }
  // Một hai ngày bật lẻ giữa quãng tắt (hoặc ngược lại) không phải là đổi trạng thái.
  const solid = runs.filter((r) => r.n >= 3);
  return solid.filter((r, i) => i > 0 && solid[i - 1].on !== r.on).map((r) => ({ date: r.start, on: r.on }));
}

/** So 7 ngày trước / trong lúc này / 7 ngày sau, kèm thứ khác đổi trong 2 ngày quanh mốc. */
export function compareAround(days: TimelineDay[], bars: TimelineBar[], a: string, b: string, exclude?: TimelineBar) {
  const near: { bar: TimelineBar; kind: "on" | "off" | "short" }[] = [];
  const lo = addDays(a, -2), hi = addDays(a, 2);
  const start = days[0]?.date ?? a;
  for (const x of bars) {
    if (x === exclude || x.lane === "note" || x.undated || silent(x)) continue;
    if (x.lane === "stock" && x.tone === "bad" && x.start < lo && x.end >= a) near.unshift({ bar: x, kind: "short" });
    else if (x.start >= lo && x.start <= hi && x.start > start) near.push({ bar: x, kind: "on" });
    else if (x.lane !== "stock" && x.lane !== "camp" && addDays(x.end, 1) >= lo && addDays(x.end, 1) <= hi) near.push({ bar: x, kind: "off" });
  }
  const w = (s: string, e: string) => between(days, s, e);
  const pick = (s: string, e: string) => ({ gmv: mean(w(s, e), "gmv"), hours: mean(w(s, e), "hours") });
  return { before: pick(addDays(a, -7), addDays(a, -1)), during: pick(a, b), after: pick(addDays(b, 1), addDays(b, 7)), near };
}

const list = (xs: string[], n = 2): string => xs.slice(0, n).join(", ") + (xs.length > n ? ` và ${xs.length - n} yếu tố khác` : "");

/** Quãng yếu nhất = chuỗi giai đoạn "low" liền nhau hụt nhiều tiền nhất so với mức trung bình của kỳ (hai đợt yếu sát nhau là một). */
export function weakest(days: TimelineDay[], stages: Stage[]): Stage | null {
  const base = mean(days, "gmv") ?? 0;
  const runs: Stage[][] = [];
  stages.forEach((s, i) => { if (s.tone !== "low") return; if (i > 0 && stages[i - 1].tone === "low" && runs.length) runs[runs.length - 1].push(s); else runs.push([s]); });
  let best: { s: Stage; lack: number } | null = null;
  for (const r of runs) {
    const ds = between(days, r[0].start, r[r.length - 1].end);
    const lack = nums(ds, "gmv").reduce((a, g) => a + base - g, 0);
    if (ds.length >= 3 && (!best || lack > best.lack)) best = { s: { ...stageOf(ds, r.length > 1 ? "Giai đoạn yếu" : r[0].label), tone: "low" }, lack };
  }
  return best?.s ?? null;
}

/** Câu đọc tự động: chỉ nói điều số liệu cho thấy, không khẳng định nguyên nhân khi nhiều thứ đổi cùng lúc. */
export function buildFindings(days: TimelineDay[], bars: TimelineBar[], stages: Stage[], { liveOnly = false, nums: lanes = [], noPromo, spec, gifts }: { gifts?: GiftSales[];  liveOnly?: boolean; nums?: NumLane[]; /** Tháng chưa có file khuyến mãi. */ noPromo?: Set<string>; spec?: TimelineSpec } = {}): Finding[] {
  const w = spec?.words ?? TIKTOK_WORDS;
  const why = (s: Stage) => (spec?.drivers && !liveOnly ? drivers(days, s, spec) : []);
  const who = liveOnly ? "livestream " : "";
  const out: Finding[] = [];
  const rated = stages.filter((s) => s.gmvPerDay != null);
  const big = liveOnly ? null : bigOrders(days, w, spec, gifts);
  if (big) out.push(big);
  // Tỷ trọng kênh và Ads theo loại: vài đơn rất lớn làm lệch hẳn ⇒ tính trên ngày thường, và nói ra.
  const usual = days.filter((d) => !d.bigOrders);
  const started = (s: Stage) => bars.filter((b) => b.lane !== "camp" && b.lane !== "note" && !b.undated && b.start >= addDays(s.start, -2) && b.start <= s.end && b.start > days[0].date && b.tone !== "bad" && b.tone !== "mid" && b.orders !== 0);
  const ended = (s: Stage) => bars.filter((b) => b.orders !== 0 && !b.undated && b.lane !== "camp" && b.lane !== "stock" && b.lane !== "note" && !b.endEstimated && addDays(b.end, 1) >= addDays(s.start, -2) && addDays(b.end, 1) <= addDays(s.start, 2));
  // Hàng hết từ đầu kỳ không giải thích được vì sao riêng quãng này yếu.
  const short = (s: Stage) => bars.filter((b) => b.lane === "stock" && b.tone === "bad" && b.start > days[0].date && runsThrough(b, s));
  const blind = (s: Stage) => !!noPromo?.has(s.start.slice(0, 7)) || !!noPromo?.has(s.end.slice(0, 7));
  const BLIND = "Chưa có file khuyến mãi nên chưa biết chương trình nào bắt đầu hay kết thúc lúc đó.";
  if (rated.length >= 3) {
    const top = [...rated].sort((a, b) => b.gmvPerDay! - a.gmvPerDay!)[0];
    const low = weakest(days, stages);
    const on = started(top);
    const programs = on.length === 0 ? `${blind(top) ? BLIND : "Không có chương trình hoặc đợt về hàng nào quanh thời điểm đó."} Giờ live ${vn(top.hoursPerDay, 1)} giờ mỗi ngày.`
        : on.length === 1 ? `Cùng lúc có ${on[0].name}.`
        : `Cùng lúc có ${list(on.map((b) => b.name), 3)}. Nhiều yếu tố đổi cùng lúc nên chưa tách được yếu tố nào tác động mạnh nhất.`;
    const up = why(top);
    out.push({
      title: `${span(top.start, top.end)} ${who}bán mạnh nhất, ${mil(top.gmvPerDay!)} mỗi ngày`,
      body: up.length ? `${up.join(". ")}.${on.length ? ` Cùng lúc có ${list(on.map((b) => b.name), 2)}.` : ""}` : programs,
      start: top.start, end: top.end
    });
    if (low) {
      const parts: string[] = why(low);
      const s = short(low), e = ended(low), before = [...stages].reverse().find((x) => x.end < low.start);
      if (s.length) parts.push(list(s.map((b) => b.name)));
      if (e.length) parts.push(`Vừa kết thúc ${list(e.map((b) => b.name))}`);
      if (before && before.hoursPerDay > low.hoursPerDay * 1.25) parts.push(`Giờ live từ ${vn(before.hoursPerDay, 1)} còn ${vn(low.hoursPerDay, 1)} giờ mỗi ngày`);
      out.push({ title: `${span(low.start, low.end)} ${who}yếu nhất, ${mil(low.gmvPerDay!)} mỗi ngày`, body: parts.length ? `${parts.join(". ")}.` : blind(low) ? BLIND : "Không có chương trình nào kết thúc hoặc sản phẩm nào hết hàng quanh thời điểm đó.", start: low.start, end: low.end });
    }
  }
  for (const b of bars.filter((x) => x.lane === "stock" && x.tone === "bad").slice(0, 2)) {
    out.push({ title: `${b.name} từ ${dm(b.start)}`, body: `${b.detail ?? ""}. Kéo dài ${daysBetween(b.start, b.end).length} ngày, tới ${dm(b.end)}.`.replace(/^\. /, ""), start: b.start, end: b.end });
  }
  for (const l of lanes.filter((x) => x.unit === "money")) {
    // Đã có số chi thì chỉ nói chi; bán qua Ads tụt theo là chuyện đương nhiên.
    if (l.key === "adsSales" && days.some((x) => x.ads != null)) continue;
    const d = moneyDrop(days, l.key);
    // Tụt vài trăm nghìn so với GMV cả shop thì không đáng một nhận xét.
    if (!d || d.before - d.now < (mean(days, "gmv") ?? 0) * (l.alert ?? 0.15)) continue;
    const move = (k: "gmv" | "clicks", name: string, f: (v: number) => string) => {
      const was = mean(between(days, addDays(d.start, -7), addDays(d.start, -1)), k), now = mean(between(days, d.start, d.end), k);
      return was && now != null ? ` ${name} cùng lúc từ ${f(was)} ${now < was ? "còn" : "lên"} ${f(now)} mỗi ngày.` : "";
    };
    const off = d.now < d.before * 0.1;
    out.push({
      title: `${l.short} ${off ? "gần như tắt" : "giảm"} ở ${span(d.start, d.end)}`,
      body: `${off ? "" : `Còn ${mil(d.now)} mỗi ngày. `}7 ngày trước đó thường khoảng ${mil(d.before)} mỗi ngày.${move("clicks", "Lượt nhấp", vn)}${move("gmv", liveOnly ? w.live : w.gmv, mil)}`,
      start: d.start, end: d.end
    });
  }
  out.push(...[adsByKind(usual, lanes), flashShare(days, w), spec?.drivers && !liveOnly ? channelMix(usual, spec) : null].filter((x): x is Finding => !!x).map((f) => (usual.length < days.length && !f.title.startsWith("Flash") ? { ...f, body: `${f.body} Không tính ngày có đơn rất lớn.` } : f)));
  const idle = bars.filter((x) => x.lane === "stock" && x.tone === "mid");
  if (idle.length) out.push({ title: "Còn hàng nhưng không có đơn", body: idle.slice(0, 3).map((b) => `${b.item ?? b.name} (${(b.detail ?? "").replace("Tồn ", "còn ")}, ${span(b.start, b.end)})`).join("; ") + ".", start: idle[0].start, end: idle[0].end });
  const zero = bars.filter((b) => (b.lane === "voucher" || b.lane === "gift" || b.lane === "combo") && b.orders === 0 && daysBetween(b.start, b.end).length >= 5);
  if (zero.length) out.push({ title: `${zero.length} chương trình có chạy nhưng không có đơn`, body: `${list(zero.map((b) => b.name), 3)}.`, start: zero[0].start, end: zero[0].end });
  const hours = days.reduce((a, d) => a + d.hours, 0), z = days.reduce((a, d) => a + d.zeroHours, 0);
  if (hours > 0 && z / hours >= 0.08) {
    const worst = [...stages].sort((a, b) => zeroHours(days, b) - zeroHours(days, a))[0];
    out.push({ title: `${vn(z, 0)} giờ live không có đơn`, body: `Bằng ${vn((z / hours) * 100)}% giờ live của kỳ, nhiều nhất ở ${span(worst.start, worst.end)} (${vn(zeroHours(days, worst), 0)} giờ).`, start: worst.start, end: worst.end });
  }
  return out.slice(0, 6);
}

/** So một giai đoạn với các ngày còn lại của kỳ: kênh lệch nhiều nhất, rồi lượt nhấp / chuyển đổi / giá trị đơn cái nào đổi nhiều nhất, rồi Ads. */
export function drivers(days: TimelineDay[], s: Pick<Stage, "start" | "end">, spec: TimelineSpec): string[] {
  const known = days.filter((d) => d.gmv != null && !d.bigOrders);
  const a = between(known, s.start, s.end), b = known.filter((d) => d.date < s.start || d.date > s.end);
  if (!a.length || b.length < 3) return [];
  const out: string[] = [];
  const gap = mean(a, "gmv")! - mean(b, "gmv")!;
  const by = spec.segments.map((g) => ({ g, now: mean(a, g.key) ?? 0, was: mean(b, g.key) ?? 0 })).sort((x, y) => (gap < 0 ? x.now - x.was - (y.now - y.was) : y.now - y.was - (x.now - x.was)))[0];
  if (by && gap !== 0 && (by.now - by.was) / gap >= 0.35) out.push(`${gap < 0 ? "Hụt" : "Tăng"} nhiều nhất ở ${by.g.label}: ${mil(by.now)} mỗi ngày, các ngày khác ${mil(by.was)}`);
  const sum = (ds: TimelineDay[], k: "clicks" | "orders" | "gmv") => ds.reduce((t, d) => t + (d[k] ?? 0), 0);
  const [va, vb, oa, ob] = [sum(a, "clicks") / a.length, sum(b, "clicks") / b.length, sum(a, "orders"), sum(b, "orders")];
  if (va > 0 && vb > 0 && oa > 0 && ob > 0) {
    const ca = conversion(a), cb = conversion(b), pa = sum(a, "gmv") / oa, pb = sum(b, "gmv") / ob;
    const f = [
      { t: `Lượt nhấp ${vn(va)} mỗi ngày, các ngày khác ${vn(vb)}`, r: va / vb },
      ...(ca && cb ? [{ t: `Chuyển đổi ${pct(ca)}, các ngày khác ${pct(cb)}`, r: ca / cb }] : []),
      { t: `AOV ${mil(pa)}, các ngày khác ${mil(pb)}`, r: pa / pb }
    ].map((x) => ({ ...x, l: Math.log(x.r) * Math.sign(gap) })).sort((x, y) => y.l - x.l);
    if (f[0].l > 0.15) out.push(f[0].t);
  }
  const ada = mean(a, "ads"), adb = mean(b, "ads");
  if (ada != null && adb != null && Math.max(ada, adb) > 0 && (gap < 0 ? ada < adb * 0.5 : adb < ada * 0.67)) out.push(`Chi Ads ${mil(ada)} mỗi ngày, các ngày khác ${mil(adb)}`);
  return out;
}
/** Vài đơn rất lớn làm nên bao nhiêu doanh số. File ghi rõ hàng quà tặng bị tính giá thì nói đúng tên nó, không gọi là đơn lớn. */
export function bigOrders(days: TimelineDay[], w: Words, spec?: TimelineSpec, gifts: GiftSales[] = []): Finding | null {
  const ds = days.filter((d) => d.bigOrders), known = days.filter((d) => d.gmv != null), usual = known.filter((d) => !d.bigOrders);
  const sum = (xs: TimelineDay[], k: "gmv" | "orders" | "cancelled" | SegKey) => xs.reduce((a, d) => a + (d[k] ?? 0), 0);
  const total = sum(known, "gmv"), gift = gifts.reduce((a, g) => a + g.sales, 0);
  const name = w.gmv === "GMV" ? "GMV" : w.gmv.toLowerCase(), dates = ds.map((d) => dm(d.date)).join(", ");
  if (gift >= total * 0.05 && gift < total) {
    const top = [...gifts].sort((a, b) => b.sales - a.sales)[0], at = ds.length ? ds : known;
    const same = ds.length > 0 && gift <= sum(ds, "gmv") && gift >= sum(ds, "gmv") * 0.6;
    return {
      title: `${mil(gift)} ${name} là quà tặng, ${vn((gift / total) * 100)}% cả kỳ`,
      body: `${top.name.replace(/^\(quà tặng không bán\)\s*/i, "").replace(/\s*\([^)]*\)?$/, "").slice(0, 50).trim()}, sàn vẫn ghi giá vào ${name}. Sau khi trừ còn ${mil(total - gift)}.${same ? ` Nằm ở ${ds.length} ngày có đơn rất lớn: ${dates}${sum(ds, "cancelled") >= gift * 0.98 ? ", đơn đã huỷ" : ""}.` : ""}`,
      start: at[0].date, end: at[at.length - 1].date
    };
  }
  if (!ds.length) return null;
  const all = sum(ds, "gmv"), n = sum(ds, "orders");
  const by = (spec?.segments ?? []).map((g) => ({ g, v: sum(ds, g.key) / all })).sort((a, b) => b.v - a.v)[0];
  return {
    title: `${ds.length} ngày có đơn rất lớn: ${mil(all)}, ${vn((all / total) * 100)}% ${name}`,
    body: `${dates}: ${vn(n)} đơn, trung bình ${mil(all / n)} một đơn, ngày khác ${mil(sum(usual, "gmv") / Math.max(1, sum(usual, "orders")))}.${by && by.v >= 0.6 ? ` ${vn(by.v * 100)}% vào qua ${by.g.label}.` : ""} Mức mỗi ngày của các giai đoạn không tính những ngày này.`,
    start: ds[0].date, end: ds[ds.length - 1].date
  };
}
const pct = (v: number): string => `${vn(v, v < 1 ? 2 : 1)}%`;

/** Loại Ads ăn từ 10% tiền trở lên mà mỗi đồng bán ra chưa bằng một phần ba mức chung. Chỉ tính ngày có đủ cả chi lẫn bán. */
export function adsByKind(days: TimelineDay[], lanes: NumLane[]): Finding | null {
  const parts = lanes.find((l) => l.key === "ads")?.parts;
  const ds = days.filter((d) => d.stacks?.ads && d.stacks.adsSales);
  if (!parts || ds.length < 7) return null;
  const rows = parts.map((p) => ({ p, chi: ds.reduce((a, d) => a + (d.stacks!.ads![p.key] ?? 0), 0), ban: ds.reduce((a, d) => a + (d.stacks!.adsSales![p.key] ?? 0), 0) }));
  const chi = rows.reduce((a, r) => a + r.chi, 0), ban = rows.reduce((a, r) => a + r.ban, 0);
  if (chi <= 0) return null;
  const bad = rows.filter((r) => r.chi >= chi * 0.1 && r.ban / r.chi < ban / chi / 3).sort((x, y) => y.chi - x.chi)[0];
  const best = rows.filter((r) => r !== bad && r.chi > 0).sort((x, y) => y.ban - x.ban)[0];
  if (!bad || !best) return null;
  return { title: `Ads ${bad.p.label.toLowerCase()} chi ${mil(bad.chi)}, bán được ${mil(bad.ban)}`, body: `Ads ${best.p.label.toLowerCase().replace("shop+", "Shop+")} chi ${mil(best.chi)}, bán được ${mil(best.ban)}.`, start: ds[0].date, end: ds[ds.length - 1].date };
}

/** Kênh nào bán nhiều nhất cả kỳ, các kênh còn lại bao nhiêu phần. */
export function channelMix(days: TimelineDay[], spec: TimelineSpec): Finding | null {
  const ds = days.filter((d) => d.gmv != null), all = ds.reduce((a, d) => a + d.gmv!, 0);
  if (!(all > 0)) return null;
  const by = spec.segments.map((g) => ({ g, v: ds.reduce((a, d) => a + (d[g.key] ?? 0), 0) / all })).sort((a, b) => b.v - a.v);
  return { title: `${by[0].g.label} bán nhiều nhất, ${vn(by[0].v * 100)}% ${spec.words.gmv.toLowerCase()}`, body: `${by.slice(1).filter((x) => x.v >= 0.005).map((x) => `${x.g.label} ${vn(x.v * 100)}%`).join(", ")}.`, start: ds[0].date, end: ds[ds.length - 1].date };
}

/** Flash Sale của shop chiếm bao nhiêu doanh số, ngày nào mạnh nhất. Dưới 5% thì không nói. */
export function flashShare(days: TimelineDay[], w: Words): Finding | null {
  const ds = days.filter((d) => d.flash != null && d.gmv != null);
  const all = ds.reduce((a, d) => a + d.gmv!, 0), f = ds.reduce((a, d) => a + d.flash!, 0);
  if (!(all > 0) || f / all < 0.05) return null;
  const top = [...ds].sort((a, b) => b.flash! - a.flash!)[0];
  return { title: `Flash Sale của shop chiếm ${vn((f / all) * 100)}% ${w.gmv.toLowerCase()}`, body: `Mạnh nhất ${dm(top.date)}: ${mil(top.flash!)}, bằng ${vn((top.flash! / Math.max(top.gmv!, 1)) * 100)}% ngày đó.`, start: top.date, end: top.date };
}

/** Quãng tụt sâu nhất của một làn tiền: từ 2 ngày liền chỉ còn dưới 40% mức 7 ngày trước đó. */
export function moneyDrop(days: TimelineDay[], k: NumLane["key"]): { start: string; end: string; now: number; before: number } | null {
  let best: { start: string; end: string; now: number; before: number } | null = null;
  for (let i = 5; i < days.length - 1; i++) {
    const before = median(nums(days.slice(Math.max(0, i - 7), i), k));
    if (!before) continue;
    let j = i;
    while (j < days.length && days[j][k] != null && (days[j][k] as number) < before * 0.4) j++;
    if (j - i < 2) continue;
    const now = mean(days.slice(i, j), k)!;
    if (!best || (before - now) * (j - i) > (best.before - best.now) * daysBetween(best.start, best.end).length) best = { start: days[i].date, end: days[j - 1].date, now, before };
    i = j;
  }
  return best;
}
const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b); return s.length >= 4 ? s[Math.floor(s.length / 2)] : 0; };
const zeroHours = (days: TimelineDay[], s: Stage) => between(days, s.start, s.end).reduce((a, d) => a + d.zeroHours, 0);

/** Tiêu đề kết luận của cả kỳ. */
export function headline(days: TimelineDay[], stages: Stage[], liveOnly = false, w: Words = TIKTOK_WORDS): string {
  const r = stages.filter((s) => s.gmvPerDay != null);
  if (!r.length) return "Chưa có số liệu cho kỳ này";
  const g = liveOnly ? w.live : w.gmv, lead = liveOnly ? "Livestream mạnh nhất" : "Mạnh nhất";
  const top = [...r].sort((a, b) => b.gmvPerDay! - a.gmvPerDay!)[0];
  const low = weakest(days, stages);
  const all = mil(mean(days, "gmv")!);
  if (r.length < 3 || (!low && top.tone !== "high")) return `${g} khá đều, khoảng ${all} mỗi ngày`;
  if (!low) return `${lead} ${span(top.start, top.end)}, ${mil(top.gmvPerDay!)} mỗi ngày. Cả kỳ khoảng ${all}`;
  return `${lead} ${span(top.start, top.end)}, ${mil(top.gmvPerDay!)} mỗi ngày. Yếu nhất ${span(low.start, low.end)}, ${mil(low.gmvPerDay!)}`;
}
