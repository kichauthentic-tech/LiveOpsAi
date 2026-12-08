import React, { useMemo } from "react";
import { Card, money } from "../dashboard/shared";
import { aggregate, driverSplit, filterRows, lossStats, prevMonthOf, returnSensitivity, type PnlData, type PnlFilter } from "../../lib/pnlDashboard";
import { AccLabel, HBars, Legend, Swatch, HATCH, accColor, pctText, signed, tone } from "./ui";

// Tab Phân tích: kế hoạch so với thực tế, lãi đổi vì đâu, lãi mất vì ca huỷ, ca lỗ, độ nhạy % hoàn, cơ cấu công.

const tLabel = (m: string) => `T${+m.slice(5)}`;
const HOST_COLOR = "#fb7185";
const TRO_COLOR = "#fdba74";

const Block: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Card>
    <h3 className="text-base font-black mb-3">{title}</h3>
    {children}
  </Card>
);

export const PnlAnalysis: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const live = f.month === data.liveMonth;
  const stats = useMemo(() => (data.byMonth.get(f.month)?.stats ?? []).filter((s) => f.key == null || s.account.key === f.key), [data, f]);
  const rows = useMemo(() => filterRows(data.rows, f), [data.rows, f]);
  const keys = useMemo(() => [...new Set(rows.filter((r) => r.state === "done").map((r) => r.key))], [rows]);
  const label = (k: string) => <AccLabel a={data.accounts.get(k)} />;
  // Dưới hoà vốn = lãi ca chưa đủ phần chi phí công ty của số giờ ca đó (08/12).
  const underOf = (k: string) => rows.filter((r) => r.state === "done" && r.key === k && r.profit < r.hours * (data.overheads?.get(r.date.slice(0, 7))?.perHour ?? 0)).length;

  // Lãi đổi vì đâu: tháng đang chạy chưa đủ tháng ⇒ so hai tháng đã đóng gần nhất.
  const cur = live ? prevMonthOf(f.month) : f.month;
  const pm = prevMonthOf(cur);
  const drivers = useMemo(() => {
    if (!data.byMonth.has(cur) || !data.byMonth.has(pm)) return null;
    const a = filterRows(data.rows, f, pm).filter((r) => r.state === "done");
    const b = filterRows(data.rows, f, cur).filter((r) => r.state === "done");
    const ks = [...new Set(b.map((r) => r.key))];
    return ks
      .map((k) => ({ k, d: driverSplit(aggregate(a.filter((r) => r.key === k)), aggregate(b.filter((r) => r.key === k))) }))
      .filter((x): x is { k: string; d: NonNullable<ReturnType<typeof driverSplit>> } => !!x.d)
      .sort((x, y) => x.d.total - y.d.total);
  }, [data, f, cur, pm]);
  const sgn = (v: number) => <span className={tone(v)}>{signed(v)}</span>;

  return (
    <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
      <Block title={live ? `Kế hoạch so với dự báo · ${tLabel(f.month)}` : `Kế hoạch so với thực tế · ${tLabel(f.month)}`}>
        <HBars
          empty="Chưa có target GMV tháng ở Kế Hoạch Tháng."
          rows={stats
            .filter((s) => s.planProfit != null)
            .map((s) => {
              const act = live ? s.account.forecastProfit : s.account.profit;
              const d = act - s.planProfit!;
              return { id: s.account.key, label: label(s.account.key), value: act, outline: s.planProfit, hatch: live, color: accColor(s.account), text: <>{money(act)} {sgn(d)}</> };
            })}
        />
        <Legend>
          <Swatch style={{ border: "2px solid var(--text)" }} label="Lãi theo target tháng" />
          {live ? <Swatch style={HATCH} label="Dự báo" /> : <Swatch style={{ background: "var(--success)" }} label="Thực tế" />}
        </Legend>
      </Block>

      <Block title={drivers ? `Lãi đổi vì đâu · ${tLabel(pm)} → ${tLabel(cur)}` : "Lãi đổi vì đâu"}>
        {!drivers?.length ? (
          <p className="text-sm text-[var(--text-faint)]">Chưa có tháng trước để so.</p>
        ) : (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                  <th className="px-2 py-1.5 text-left font-semibold">Account</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Số giờ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Doanh thu/giờ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Công/giờ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Δ lãi</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map(({ k, d }) => (
                  <tr key={k} className="border-b border-[var(--border)] tabular-nums">
                    <td className="px-2 py-1.5">{label(k)}</td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">{sgn(d.hours)}</td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">{sgn(d.revPerHour)}</td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap">{sgn(d.costPerHour)}</td>
                    <td className="px-2 py-1.5 text-right whitespace-nowrap font-black">{sgn(d.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Block>

      <Block title="Lãi mất vì ca huỷ">
        <HBars
          empty="Không có ca huỷ."
          rows={[...new Set(rows.filter((r) => r.state === "cancelled").map((r) => r.key))]
            .map((k) => {
              const c = aggregate(rows.filter((r) => r.state === "cancelled" && r.key === k));
              return { id: k, label: label(k), value: c.profit, color: "var(--text-faint)", text: <>{money(c.profit)} <span className="text-2xs font-medium text-[var(--text-faint)]">{c.sessions} ca</span></> };
            })
            .sort((a, b) => b.value - a.value)}
        />
      </Block>

      <Block title="Ca lỗ">
        <HBars
          rows={keys
            .map((k) => {
              const l = lossStats(rows.filter((r) => r.key === k));
              const under = underOf(k);
              return {
                id: k,
                label: label(k),
                value: l.loss,
                color: "var(--danger)",
                text: (
                  <>
                    {l.loss ? `${l.loss}/${l.total} · ${money(l.lossProfit)}` : "0"}
                    {under ? <span className="text-2xs font-medium text-[var(--text-faint)]"> {under}/{l.total} dưới hoà vốn</span> : null}
                  </>
                )
              };
            })
            .sort((a, b) => b.value - a.value)}
        />
      </Block>

      <Block title="% hoàn lệch 5 điểm thì lãi đổi bao nhiêu">
        <HBars
          empty="Không có account % NMV."
          rows={keys
            .filter((k) => data.accounts.get(k)?.model === "nmv")
            .map((k) => {
              const a = aggregate(rows.filter((r) => r.key === k && r.state === "done"));
              const v = returnSensitivity(a.gmv, data.accounts.get(k)?.pct ?? 0);
              return { id: k, label: label(k), value: v, color: "var(--accent)", text: <>±{money(v)} <span className="text-2xs font-medium text-[var(--text-faint)]">{a.profit > 0 ? `${pctText(v / a.profit)} lãi` : ""}</span></> };
            })}
        />
      </Block>

      <Block title="Cơ cấu công">
        <HBars
          max={100}
          rows={keys.map((k) => {
            const a = rows.filter((r) => r.key === k && r.state === "done");
            const rev = a.reduce((t, r) => t + r.revenue, 0);
            const host = a.reduce((t, r) => t + r.host, 0);
            const tro = a.reduce((t, r) => t + r.coHost, 0);
            return {
              id: k,
              label: label(k),
              value: rev ? (host / rev) * 100 : 0,
              value2: rev ? (tro / rev) * 100 : 0,
              color: HOST_COLOR,
              color2: TRO_COLOR,
              text: rev ? `${pctText((host + tro) / rev)} doanh thu` : "—"
            };
          })}
        />
        <Legend>
          <Swatch style={{ background: HOST_COLOR }} label="Host" />
          <Swatch style={{ background: TRO_COLOR }} label="Trợ" />
        </Legend>
      </Block>
    </div>
  );
};
