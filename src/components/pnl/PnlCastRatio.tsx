import React, { useMemo } from "react";
import { Card, money } from "../dashboard/shared";
import { fmtNum } from "../../lib/format";
import { prevMonthOf, type PnlData, type PnlFilter } from "../../lib/pnlDashboard";
import { CAST_LIMIT, castRatios, ratioDrivers, ratioWithoutLeft, revenueBasis, type CastRow } from "../../lib/pnlCastRatio";
import { AccLabel, Legend, Swatch, pctText, signed } from "./ui";

// Tab "Công / doanh thu" (23/12): account nào vượt mức 40%, vì sao tỷ lệ đổi, doanh thu tính từ đâu, ca còn lại kéo đi đâu.

const tLabel = (m: string) => `T${+m.slice(5)}`;
const over = (v: number | null) => v != null && v > CAST_LIMIT;
const th = "px-2 py-2 text-right text-xs font-semibold text-[var(--text-muted)] whitespace-nowrap";
const td = "px-2 py-2 text-right tabular-nums whitespace-nowrap";
const danger = (on: boolean) => (on ? "text-[var(--danger)]" : "");

const Table: React.FC<{ title: string; head: string[]; children: React.ReactNode; note?: React.ReactNode }> = ({ title, head, children, note }) => (
  <Card>
    <h3 className="text-base font-black mb-2">{title}</h3>
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-[var(--border)]">
            {head.map((h, i) => <th key={h} className={`${th} ${i ? "" : "!text-left"}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
    {note && <p className="mt-2 text-xs text-[var(--text-muted)]">{note}</p>}
  </Card>
);

/** Chấm tháng này (kèm khoảng dự báo) cạnh chấm tháng trước, trên cùng trục với vạch 40%. */
const RatioChart: React.FC<{ data: PnlData; f: PnlFilter; rows: CastRow[] }> = ({ data, f, rows }) => {
  const live = f.month === data.liveMonth;
  const pm = prevMonthOf(f.month);
  const top = Math.max(0.6, ...rows.flatMap((r) => [r.ratio ?? 0, r.prev?.ratio ?? 0, r.range?.[1] ?? 0])) * 1.04;
  const X = (v: number) => `${(Math.min(v, top) / top) * 100}%`;
  const hasRange = rows.some((r) => r.range);
  return (
    <Card>
      <h3 className="text-base font-black mb-3">Công host + trợ trên doanh thu · {tLabel(f.month)}{live ? " dự báo cả tháng" : ""}</h3>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2 sm:gap-x-3 items-center text-sm">
        <span />
        <div className="relative h-5 text-2xs font-bold text-[var(--text-muted)]">
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: X(CAST_LIMIT) }}>tối đa {pctText(CAST_LIMIT)}</span>
        </div>
        <span />
        {rows.map((r) => {
          const c = over(r.ratio) ? "var(--danger)" : "var(--accent)";
          return (
            <React.Fragment key={r.key ?? "all"}>
              <span className="min-w-0 truncate">{r.key ? <><span className="sm:hidden"><AccLabel a={data.accounts.get(r.key)} short /> <span className="text-2xs text-[var(--text-muted)]">{data.accounts.get(r.key)?.platform}</span></span><span className="hidden sm:inline"><AccLabel a={data.accounts.get(r.key)} /></span></> : <b>Cả agency</b>}</span>
              <div className="relative h-9">
                <div className="absolute inset-x-0 top-1/2 h-px bg-[var(--border)]" />
                <div className="absolute inset-y-0 border-l border-dashed border-[var(--text)]" style={{ left: X(CAST_LIMIT) }} />
                {r.range && (
                  <div
                    className="absolute top-1/2 h-3 -translate-y-1/2 rounded-full opacity-30"
                    style={{ left: X(r.range[0]), width: `${((Math.min(r.range[1], top) - r.range[0]) / top) * 100}%`, background: c }}
                  />
                )}
                {r.prev && <div className="absolute top-1/2 w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--text-muted)] bg-[var(--surface)]" style={{ left: X(r.prev.ratio) }} />}
                {r.ratio != null && <div className="absolute top-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--surface)]" style={{ left: X(r.ratio), background: c }} />}
              </div>
              <span className={`text-right font-black tabular-nums ${danger(over(r.ratio))}`}>{pctText(r.ratio, 1)}</span>
            </React.Fragment>
          );
        })}
      </div>
      <Legend>
        <Swatch style={{ background: "var(--accent)" }} label={live ? "Dự báo" : tLabel(f.month)} />
        <Swatch style={{ background: "var(--danger)" }} label="Vượt mức" />
        {rows.some((r) => r.prev) && <Swatch style={{ border: "2px solid var(--text-muted)" }} label={tLabel(pm)} />}
        {hasRange && <Swatch style={{ background: "var(--accent)", opacity: 0.3 }} label="Khoảng dự báo 80%" />}
      </Legend>
    </Card>
  );
};

export const PnlCastRatio: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const live = f.month === data.liveMonth;
  const pm = prevMonthOf(f.month);
  const { accounts, total } = useMemo(() => castRatios(data, f), [data, f]);
  const basis = useMemo(() => revenueBasis(data, f), [data, f]);
  const mine = f.key ? accounts.filter((r) => r.key === f.key) : accounts;
  const rows = [total, ...mine];
  const label = (k: string | null) => (k ? <AccLabel a={data.accounts.get(k)} /> : "Cả agency");
  const drivers = rows.map((r) => ({ r, d: ratioDrivers(r) })).filter((x) => x.d);
  const left = mine.filter((r) => r.left.sessions > 0);
  const web = data.byMonth.get(f.month)?.scheduleOnly;
  const line = "border-b border-[var(--border)]";
  // Tỷ lệ TĂNG là xấu nên đỏ — ngược với `tone`.
  const points = (v: number) => (
    <span className={Math.abs(v) < 0.0005 ? "text-[var(--text-faint)]" : v > 0 ? "text-[var(--danger)]" : "text-[var(--success)]"}>
      {v >= 0 ? "+" : "−"}{fmtNum(Math.abs(v) * 100, 1)}
    </span>
  );

  if (!accounts.length) return <p className="text-sm text-[var(--text-faint)]">Không có ca trong bộ lọc này.</p>;

  return (
    <div className="space-y-3">
      <RatioChart data={data} f={f} rows={rows} />

      <Table
        title={`Số chi tiết · ${tLabel(f.month)}${live ? " dự báo cả tháng" : ""}`}
        head={["Account", "Doanh thu", "Công host", "Công trợ", "Tổng công", "% doanh thu", ...(live ? ["Khoảng dự báo"] : []), `So mức ${pctText(CAST_LIMIT)}`]}
        note={web && web.sessions > 0 && !f.key && f.camp === "all" ? `Chưa gồm ${web.sessions} ca Website: công ${money(web.cost)}, chưa có giá thu.` : undefined}
      >
        {[...mine, total].map((r) => (
          <tr key={r.key ?? "all"} className={r.key ? line : "font-black"}>
            <td className="px-2 py-2">{label(r.key)}</td>
            <td className={td}>{money(r.revenue)}</td>
            <td className={td}>{money(r.host)}</td>
            <td className={td}>{money(r.coHost)}</td>
            <td className={td}>{money(r.cost)}</td>
            <td className={`${td} font-black ${danger(over(r.ratio))}`}>{pctText(r.ratio, 1)}</td>
            {live && <td className={td}>{r.range ? `${fmtNum(r.range[0] * 100, 1)}–${pctText(r.range[1], 1)}` : <span className="text-[var(--text-faint)]">—</span>}</td>}
            <td className={`${td} ${danger(r.over > 0)}`}>{signed(r.over)}</td>
          </tr>
        ))}
      </Table>

      {drivers.length > 0 && (
        <Table title={`Nguyên nhân thay đổi tỷ lệ · ${tLabel(pm)} → ${tLabel(f.month)}${live ? " dự báo" : ""}`} head={["Account", "Tổng công", "Doanh thu/giờ", "Công/giờ", "Do doanh thu/giờ", "Do công/giờ", "Đổi (điểm %)"]}>
          {drivers.map(({ r, d }) => (
            <tr key={r.key ?? "all"} className={`${line} ${r.key ? "" : "font-bold"}`}>
              <td className="px-2 py-2">{label(r.key)}</td>
              <td className={td}>{money(r.prev!.cost)} → {money(r.cost)}</td>
              <td className={td}>{money(d!.revPerHour[0])} → {money(d!.revPerHour[1])}</td>
              <td className={td}>{money(d!.costPerHour[0])} → {money(d!.costPerHour[1])}</td>
              <td className={td}>{points(d!.byRevenue)}</td>
              <td className={td}>{points(d!.byCost)}</td>
              <td className={`${td} font-black`}>{points(d!.total)}</td>
            </tr>
          ))}
        </Table>
      )}

      {live && left.length > 0 && (
        <Table title="Ca còn lại trong tháng" head={["Account", "Ca", "Giờ", "Doanh thu dự báo", "Công", "% doanh thu", "Cả agency nếu dừng"]}>
          {left.map((r) => {
            const v = r.left.revenue > 0 ? r.left.cost / r.left.revenue : null;
            const w = ratioWithoutLeft(total, r);
            return (
              <tr key={r.key} className={line}>
                <td className="px-2 py-2">{label(r.key)}</td>
                <td className={td}>{r.left.sessions}</td>
                <td className={td}>{fmtNum(r.left.hours, 1)}</td>
                <td className={td}>{money(r.left.revenue)}</td>
                <td className={td}>{money(r.left.cost)}</td>
                <td className={`${td} font-black ${danger(over(v))}`}>{pctText(v, 1)}</td>
                <td className={`${td} ${danger(over(w))}`}>{pctText(w, 1)}</td>
              </tr>
            );
          })}
        </Table>
      )}

      <Table title={`Doanh thu tính từ đâu · ${tLabel(f.month)}${live ? " gồm dự báo" : ""}`} head={["Account", "Cách tính", "Doanh thu"]} note="Chưa gồm phí quản lý Ads và thưởng GMV.">
        {basis.map((b) => {
          const a = b.account;
          return (
            <tr key={b.key} className={line}>
              <td className="px-2 py-2">{label(b.key)}</td>
              <td className={`${td} !whitespace-normal`}>
                {a?.model === "hourly"
                  ? `${fmtNum(b.hours, 1)} giờ lịch × ${money(b.hours ? b.revenue / b.hours : a.ratePerHour)}`
                  : `${money(b.gmv)} GMV − hoàn ${fmtNum(a?.returnRate ?? 0, 1)}% = ${money(b.nmv)} × phí ${fmtNum(a?.pct ?? 0, 1)}%`}
              </td>
              <td className={`${td} font-black`}>{money(b.revenue)}</td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
};
