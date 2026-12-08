import React from "react";
import { chartColor, money } from "../dashboard/shared";
import { PlatformChip } from "../common/PlatformChip";
import { otHourOf, type AccountProfit } from "../../lib/opsProfit";
import type { ReportPlatform } from "../../lib/reportPlatform";
import type { PnlData, PnlRow } from "../../lib/pnlDashboard";
import { fmtNum } from "../../lib/format";
import { rowNeed } from "../../lib/pnlOverhead";

// Phần trình bày dùng chung của màn P&L (06/12). Không có luật số — số nằm ở lib/pnlDashboard.ts.

export const seg = (on: boolean) =>
  `px-3 py-1.5 rounded-lg border text-xs font-bold min-h-[32px] whitespace-nowrap transition-colors ${on ? "seg-on" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"}`;

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, React.ReactNode])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 max-w-full" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={seg(value === v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

const lighten = (hex: string, k: number) => {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  const c = [0, 2, 4].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) + (255 - parseInt(h.slice(i, i + 2), 16)) * k));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};
/** Màu account: màu brand; kênh Shopee nhạt hơn để hai kênh cùng brand đứng cạnh nhau vẫn phân biệt được. */
const PLATFORM_TINT: Record<ReportPlatform, number> = { TikTok: 0, Shopee: 0.4 };
const PLATFORM_SHORT: Record<ReportPlatform, string> = { TikTok: "TT", Shopee: "SP" };
// chartColor trả xám cho brand màu gần đen (Franklin, JOCKEY) — trên line nhiều account thì xám lẫn vào lưới, nên đổi sang
// một màu cố định theo tên brand.
const SPARE = ["#5b8def", "#a78bfa", "#2dd4bf", "#f59e0b"];
const brandColor = (name: string) => {
  const c = chartColor(name);
  if (c !== "#94a3b8") return c;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length];
};
export const accColor = (a: Pick<AccountProfit, "brandName" | "platform"> | undefined) => (a ? lighten(brandColor(a.brandName), PLATFORM_TINT[a.platform] ?? 0) : "#94a3b8");
export const accShort = (a: Pick<AccountProfit, "brandName" | "platform"> | undefined) => (a ? `${a.brandName} ${PLATFORM_SHORT[a.platform] ?? a.platform}` : "—");
/** Toạ độ SVG làm tròn 1 chữ số (chuỗi máy, không phải chữ hiển thị). */
export const r1 = (v: number) => Math.round(v * 10) / 10;
export const accFull = (a: Pick<AccountProfit, "brandName" | "platform"> | undefined) => (a ? `${a.brandName} ${a.platform}` : "—");

export const Dot: React.FC<{ color: string }> = ({ color }) => <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />;

export const AccLabel: React.FC<{ a: AccountProfit | undefined; short?: boolean }> = ({ a, short }) => (
  <span className="inline-flex items-center gap-1.5 min-w-0">
    <Dot color={accColor(a)} />
    <span className="font-bold truncate">{a?.brandName ?? "—"}</span>
    {!short && a && <PlatformChip platform={a.platform} />}
  </span>
);

export const signed = (v: number) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v))}`;
export const tone = (v: number | null | undefined) => (v == null ? "" : v < 0 ? "text-[var(--danger)]" : "text-[var(--success)]");
export const pctText = (v: number | null | undefined, d = 0) => (v == null || !isFinite(v) ? "—" : `${fmtNum(v * 100, d)}%`);

/** ▲/▼ % so kỳ trước; `goodUp` = tăng là tốt (công thì ngược). */
export const Delta: React.FC<{ cur: number | null | undefined; prev: number | null | undefined; goodUp?: boolean }> = ({ cur, prev, goodUp = true }) => {
  if (cur == null || prev == null || !prev) return <span className="text-[var(--text-faint)]">—</span>;
  const r = (cur - prev) / Math.abs(prev);
  const up = r >= 0;
  const cls = Math.abs(r) < 0.005 ? "text-[var(--text-faint)]" : up === goodUp ? "text-[var(--success)]" : "text-[var(--danger)]";
  return <span className={`font-bold ${cls}`}>{up ? "▲" : "▼"} {fmtNum(Math.abs(r) * 100, 0)}%</span>;
};

export const Legend: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-2xs text-[var(--text-muted)]">{children}</div>;
export const Swatch: React.FC<{ style: React.CSSProperties; label: React.ReactNode }> = ({ style, label }) => (
  <span className="inline-flex items-center gap-1.5"><i className="inline-block w-4 h-2.5 rounded-sm" style={style} />{label}</span>
);
export const HATCH: React.CSSProperties = { background: "repeating-linear-gradient(135deg, var(--success) 0 2px, transparent 2px 5px)", border: "1px solid var(--success)" };
export const CANCEL: React.CSSProperties = { background: "transparent", border: "1px dashed var(--text-faint)" };

/** Thanh ngang có nhãn trái + số phải — dùng cho các khối Phân tích. */
export interface HBar {
  id: string;
  label: React.ReactNode;
  value: number;
  /** Phần nối tiếp (vd công trợ sau công host). */
  value2?: number;
  /** Khung rỗng (kế hoạch). */
  outline?: number | null;
  color?: string;
  color2?: string;
  hatch?: boolean;
  text: React.ReactNode;
}
export const HBars: React.FC<{ rows: HBar[]; max?: number; empty?: React.ReactNode }> = ({ rows, max, empty = "—" }) => {
  if (!rows.length) return <p className="text-sm text-[var(--text-faint)]">{empty}</p>;
  const mx = max ?? Math.max(1, ...rows.flatMap((r) => [Math.abs(r.value) + (r.value2 ?? 0), Math.abs(r.outline ?? 0)]));
  return (
    <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 items-center text-sm">
      {rows.map((r) => (
        <React.Fragment key={r.id}>
          <span className="min-w-0 truncate">{r.label}</span>
          <div className="relative h-4 rounded bg-[var(--surface-base)]">
            {r.outline != null && <div className="absolute inset-y-0 left-0 rounded border-2 border-[var(--text)]" style={{ width: `${(Math.max(0, r.outline) / mx) * 100}%` }} />}
            <div
              className={`absolute left-0 rounded ${r.outline != null ? "top-1 bottom-1" : "inset-y-0"}`}
              style={{ width: `${Math.max(0.5, (Math.abs(r.value) / mx) * 100)}%`, ...(r.hatch ? HATCH : { background: r.color ?? (r.value < 0 ? "var(--danger)" : "var(--success)") }) }}
            />
            {r.value2 != null && <div className="absolute inset-y-0 rounded" style={{ left: `${(Math.abs(r.value) / mx) * 100}%`, width: `${(r.value2 / mx) * 100}%`, background: r.color2 }} />}
          </div>
          <span className="text-right font-bold tabular-nums sm:whitespace-nowrap">{r.text}</span>
        </React.Fragment>
      ))}
    </div>
  );
};

/** Account (điều khoản của đúng tháng) của một ca. */
export const accountOfRow = (data: PnlData, r: PnlRow) => data.byMonth.get(r.date.slice(0, 7))?.stats.find((x) => x.account.key === r.key)?.account ?? data.accounts.get(r.key);

/** GMV/giờ ca này cần theo công của cặp đã đứng ca; `company` = cộng phần chi phí công ty. */
export const needOfRow = (data: PnlData, r: PnlRow, company = true) => rowNeed(r, accountOfRow(data, r), company ? data.overheads?.get(r.date.slice(0, 7))?.perHour : 0);

/** Màu theo TIỀN: lỗ công ⇒ đỏ; có lãi gộp nhưng chưa đủ phần chi phí công ty ⇒ vàng; đủ ⇒ xanh. */
export const moneyColor = (profit: number, share: number) => (profit < 0 ? "var(--danger)" : profit < share ? "var(--warning)" : "var(--success)");

/** Phiếu P&L của một ca. */
export const Slip: React.FC<{ row: PnlRow; data: PnlData }> = ({ row, data }) => {
  const st = accountOfRow(data, row);
  const gph = row.hours ? row.gmv / row.hours : 0;
  const perHour = data.overheads?.get(row.date.slice(0, 7))?.perHour;
  const be = needOfRow(data, row, false);
  const full = perHour ? needOfRow(data, row) : undefined;
  const target = full ?? be;
  const share = (perHour ?? 0) * row.hours;
  const barColor = moneyColor(row.profit, share);
  const kind = row.state === "done" ? "Đã live" : row.state === "upcoming" ? "Chưa live · dự báo" : "Đã huỷ · lãi mất (ước)";
  const mx = Math.max(gph, target ?? 0) * 1.2 || 1;
  const line = (l: React.ReactNode, v: React.ReactNode) => (
    <div className="flex justify-between gap-2 py-1 border-b border-dashed border-[var(--border)] last:border-0 text-sm">
      <span className="min-w-0">{l}</span>
      <b className="tabular-nums whitespace-nowrap">{v}</b>
    </div>
  );
  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="inline-flex items-center gap-1.5 text-sm">
          <Dot color={accColor(st)} />
          {accFull(st)} · {row.date.slice(8)}/{row.date.slice(5, 7)} {row.start}–{row.end}
        </b>
        <span className="text-2xs font-bold px-2 py-0.5 rounded-full seg-on">{kind}</span>
      </div>
      <p className="text-xs text-[var(--text-faint)] mt-0.5 mb-2">
        Host {row.hostName || "—"} · Trợ {row.coHostName || "—"}
        {row.otMinutes ? ` · OT ${row.otMinutes} phút` : ""}
      </p>
      {line(
        <>
          Doanh thu agency{" "}
          <span className="text-[var(--text-faint)] text-xs">
            {st?.model === "hourly" ? `${money(st.ratePerHour)}/giờ × ${fmtNum(row.hours, 2)} giờ` : st ? `${money(row.gmv)} GMV × ${fmtNum(st.pct, 1)}% × (1 − ${fmtNum(st.returnRate, 1)}%)` : ""}
          </span>
        </>,
        money(row.revenue)
      )}
      {line("Công host", `−${money(row.host)}`)}
      {line("Công trợ", `−${money(row.coHost)}`)}
      {line(
        <>
          <b>Lãi ca</b> <span className="text-[var(--text-faint)] text-xs">· {money(row.hours ? row.profit / row.hours : 0)}/giờ</span>
        </>,
        <span className={tone(row.profit)}>{money(row.profit)}</span>
      )}
      {perHour && row.state !== "cancelled" ? (
        <>
          {line("Chi phí công ty (ước)", `−${money(share)}`)}
          {line("Sau chi phí công ty", <span className={tone(row.profit - share)}>{money(row.profit - share)}</span>)}
        </>
      ) : null}
      {st && st.costPerHour > 0 && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          1 giờ OT (TB account): công {money(otHourOf(st).cost)}
          {otHourOf(st).revenue != null ? ` · brand trả ${money(otHourOf(st).revenue)}` : otHourOf(st).needGmv ? ` · cần ${money(otHourOf(st).needGmv)} GMV để không lỗ` : ""}
        </p>
      )}
      {st?.model === "nmv" && be && target ? (
        <div className="mt-2 text-sm">
          GMV/giờ <b style={{ color: barColor }}>{money(gph)}</b> · cặp này cần: hoà vốn công {money(be)}
          {full ? <> · đủ chi phí <b>{money(full)}</b></> : null} · <b style={{ color: barColor }}>×{fmtNum(gph / target, 2)}</b>
          <div className="relative h-3 mt-1.5 rounded bg-[var(--surface)]">
            <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${(gph / mx) * 100}%`, background: barColor }} />
            <div className="absolute -top-1 -bottom-1 w-[3px] bg-[var(--text)]" style={{ left: `${(target / mx) * 100}%` }} />
          </div>
        </div>
      ) : null}
    </div>
  );
};

/** Bước trục đẹp (1, 2, 2,5, 5 × 10ⁿ) cho khoảng [lo, hi] chia ~`n` nấc. */
export function niceTicks(lo: number, hi: number, n = 5): { lo: number; hi: number; step: number } {
  const raw = (hi - lo) / n || 1;
  const pw = 10 ** Math.floor(Math.log10(Math.abs(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pw).find((k) => k >= raw) ?? raw;
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}

/** Kích thước SVG theo khung (vẽ theo pixel thật, không méo chữ). */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = React.useRef<T | null>(null);
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}
