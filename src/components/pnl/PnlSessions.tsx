import React, { useMemo, useState } from "react";
import { Card, money } from "../dashboard/shared";
import { daysInMonth, filterRows, type PnlData, type PnlFilter, type PnlRow } from "../../lib/pnlDashboard";
import { AccLabel, Legend, Seg, Slip, accColor, accFull, accShort, moneyColor, needOfRow, niceTicks, tone, useSize } from "./ui";
import { fmtNum } from "../../lib/format";
import { accountPerHour, netProfit, overheadOn } from "../../lib/pnlOverhead";

const shortName = (n: string) => n.split(" ").slice(-2).join(" ");

// Tab Từng ca: lãi từng ca theo ngày (mỗi chấm một ca), GMV/giờ so với hoà vốn (account % NMV), bảng ca lỗ / lãi nhất.

const Strip: React.FC<{ data: PnlData; rows: PnlRow[]; month: string; onSelect: (id: string) => void; selected: string | null }> = ({ data, rows, month, onSelect, selected }) => {
  const [ref, { w: W, h: H }] = useSize<HTMLDivElement>();
  const nd = daysInMonth(month);
  const net = (r: PnlRow) => netProfit(r, data.overheads);
  const t = niceTicks(Math.min(0, ...rows.map(net)), Math.max(1, ...rows.map(net)), 5);
  const L = W < 520 ? 40 : 52, R = 10, T = 10, B = 22;
  const X = (d: number) => L + ((d - 0.5) / nd) * (W - L - R);
  const Y = (v: number) => T + ((t.hi - v) / (t.hi - t.lo || 1)) * (H - T - B);
  const ticks: number[] = [];
  for (let v = t.lo; v <= t.hi + t.step / 2; v += t.step) ticks.push(v);
  const keys = [...new Set(rows.map((r) => r.key))];
  return (
    <>
      <div ref={ref} className="relative h-[300px]">
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label="Lãi từng ca theo ngày" className="absolute inset-0">
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={v === 0 ? "var(--text-muted)" : "var(--border)"} />
                <text x={L - 5} y={Y(v) + 4} fontSize={11} textAnchor="end" fill="var(--text-faint)">{money(v)}</text>
              </g>
            ))}
            {[1, 8, 15, 22, nd].map((d) => (
              <text key={d} x={X(d)} y={H - 5} fontSize={11} textAnchor={d === 1 ? "start" : d === nd ? "end" : "middle"} fill="var(--text-faint)">{d}/{+month.slice(5)}</text>
            ))}
            {rows.map((r, i) => {
              const jit = ((((i * 37) % 11) - 5) / 11) * ((W - L - R) / nd) * 0.6;
              const c = accColor(data.accounts.get(r.key));
              const up = r.state === "upcoming";
              return (
                <circle
                  key={r.id}
                  onClick={() => onSelect(r.id)}
                  className="cursor-pointer"
                  cx={X(+r.date.slice(8)) + jit}
                  cy={Y(net(r))}
                  r={selected === r.id ? 8 : Math.max(3, Math.min(7, r.hours * 1.6))}
                  fill={up ? "none" : c}
                  fillOpacity={net(r) < 0 ? 1 : 0.75}
                  stroke={net(r) < 0 ? "var(--danger)" : up ? c : selected === r.id ? "var(--text)" : "none"}
                  strokeWidth={net(r) < 0 ? 2 : 1.4}
                  strokeDasharray={up ? "2 2" : undefined}
                >
                  <title>{`${accFull(data.accounts.get(r.key))} · ${r.date.slice(8)}/${r.date.slice(5, 7)} ${r.start}: ${money(net(r))}`}</title>
                </circle>
              );
            })}
          </svg>
        )}
      </div>
      <Legend>
        {keys.map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: accColor(data.accounts.get(k)) }} />{accFull(data.accounts.get(k))}</span>
        ))}
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-full border-2 border-[var(--danger)]" />ca lỗ</span>
        {rows.some((r) => r.state === "upcoming") && <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-full border border-dashed border-[var(--success)]" />chưa live</span>}
      </Legend>
    </>
  );
};

const Scatter: React.FC<{ data: PnlData; rows: PnlRow[]; month: string; onSelect: (id: string) => void }> = ({ data, rows, month, onSelect }) => {
  const [ref, { w: W, h: H }] = useSize<HTMLDivElement>();
  const stats = data.byMonth.get(month)?.stats ?? [];
  const nmv = (k: string) => data.accounts.get(k)?.model === "nmv";
  const pts = rows.filter((r) => r.state === "done" && r.hours > 0 && nmv(r.key));
  const keys = [...new Set(pts.map((r) => r.key))];
  const xs = pts.map((r) => r.gmv / r.hours);
  const ys = pts.map((r) => r.profit / r.hours);
  // Có phí quản lý: mốc GMV khác nhau theo cặp nên KHÔNG vẽ vạch đứng. Đường ngang (phí/giờ mà lãi/giờ phải vượt) chỉ khi đang xem MỘT
  // account — mỗi account một mức phí/giờ (lib/pnlOverhead); nhiều account thì ca lỗ có viền đỏ.
  const hasFees = !!data.overheads?.get(month);
  const perHour = keys.length === 1 ? accountPerHour(data.overheads, month, keys[0]) : 0;
  const xm = Math.max(1, ...xs) * 1.05;
  const ylo = Math.min(0, ...ys), yhi = Math.max(1, perHour ?? 0, ...ys);
  const L = W < 520 ? 40 : 52, R = 10, T = 10, B = 24;
  const X = (v: number) => L + (v / xm) * (W - L - R);
  const Y = (v: number) => T + ((yhi - v) / (yhi - ylo || 1)) * (H - T - B);
  return (
    <div ref={ref} className="relative h-[300px]">
      {!pts.length ? (
        <p className="text-sm text-[var(--text-faint)]">Account tính theo giờ: doanh thu không phụ thuộc GMV.</p>
      ) : (
        W > 0 && (
          <svg width={W} height={H} role="img" aria-label="GMV/giờ và lãi/giờ của từng ca" className="absolute inset-0">
            <line x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} stroke="var(--text-muted)" />
            {!hasFees && keys.map((k, i) => {
              const acc = stats.find((s) => s.account.key === k)?.account;
              const be = acc?.breakEvenGmvPerHour;
              if (!be || be >= xm) return null;
              return (
                <g key={k}>
                  <line x1={X(be)} x2={X(be)} y1={T} y2={H - B} stroke={accColor(data.accounts.get(k))} strokeDasharray="4 3" />
                  <text x={X(be) + 4} y={T + 12 + i * 13} fontSize={11} fill="var(--text-muted)">hoà vốn trung bình {accShort(data.accounts.get(k))} {money(be)}</text>
                </g>
              );
            })}
            {perHour ? (
              <g>
                <line x1={L} x2={W - R} y1={Y(perHour)} y2={Y(perHour)} stroke="var(--warning)" strokeDasharray="6 4" />
                <text x={W - R} y={Y(perHour) - 4} fontSize={11} textAnchor="end" fill="var(--warning)">hoà vốn: lãi {money(perHour)}/giờ</text>
              </g>
            ) : null}
            {[0, 1, 2, 3, 4].map((k) => (
              <text key={k} x={X((xm / 4) * k)} y={H - 6} fontSize={11} textAnchor={k === 0 ? "start" : k === 4 ? "end" : "middle"} fill="var(--text-faint)">{money((xm / 4) * k)}</text>
            ))}
            <text x={L - 5} y={Y(yhi) + 10} fontSize={11} textAnchor="end" fill="var(--text-faint)">{money(yhi)}</text>
            <text x={L - 5} y={Y(0) + 4} fontSize={11} textAnchor="end" fill="var(--text-faint)">0</text>
            {pts.map((r) => (
              <circle key={r.id} onClick={() => onSelect(r.id)} className="cursor-pointer" cx={X(r.gmv / r.hours)} cy={Y(r.profit / r.hours)} r={4} fill={accColor(data.accounts.get(r.key))} fillOpacity={0.75} stroke={netProfit(r, data.overheads) < 0 ? "var(--danger)" : "none"} strokeWidth={2}>
                <title>{`${accFull(data.accounts.get(r.key))} · ${r.date.slice(8)}/${r.date.slice(5, 7)}: GMV/giờ ${money(r.gmv / r.hours)}, lãi/giờ ${money(r.profit / r.hours)}, hoà vốn ${money(needOfRow(data, r))}`}</title>
              </circle>
            ))}
            <text x={W - R} y={H - B - 6} fontSize={11} textAnchor="end" fill="var(--text-faint)">GMV/giờ →</text>
            <text x={L + 4} y={T + 40} fontSize={11} fill="var(--text-faint)">lãi/giờ</text>
          </svg>
        )
      )}
    </div>
  );
};

export const PnlSessions: React.FC<{ data: PnlData; f: PnlFilter; selected: string | null; onSelect: (id: string | null) => void }> = ({ data, f, selected, onSelect }) => {
  const [sort, setSort] = useState<"lo" | "hi">("lo");
  const rows = useMemo(() => filterRows(data.rows, f).filter((r) => r.state !== "cancelled"), [data.rows, f]);
  const list = useMemo(() => rows.filter((r) => r.state === "done").sort((a, b) => (sort === "lo" ? 1 : -1) * (netProfit(a, data.overheads) - netProfit(b, data.overheads))).slice(0, 12), [rows, sort, data.overheads]);
  const sel = rows.find((r) => r.id === selected) ?? null;
  const td = "px-2 py-1.5 text-right tabular-nums whitespace-nowrap";
  const gate = (r: PnlRow) => {
    const need = needOfRow(data, r);
    const gph = r.hours ? r.gmv / r.hours : 0;
    if (!need) return <span className="text-[var(--text-faint)]">{money(gph)}</span>;
    const share = overheadOn([r], data.overheads);
    return <><b style={{ color: moneyColor(r.profit, share) }}>{money(gph)}</b> / {money(need)}</>;
  };
  return (
    <div className="space-y-3">
      <Card>
        <h3 className="text-base font-black mb-2">Lãi từng ca theo ngày{data.overheads?.has(f.month) ? " · sau phí quản lý" : ""}</h3>
        <Strip data={data} rows={rows} month={f.month} onSelect={onSelect} selected={selected} />
      </Card>
      <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <h3 className="text-base font-black mb-2">GMV/giờ từng ca so với hoà vốn</h3>
          <Scatter data={data} rows={rows} month={f.month} onSelect={onSelect} />
        </Card>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-base font-black">Ca</h3>
            <Seg label="Sắp xếp" value={sort} onChange={setSort} options={[["lo", "Lỗ nhiều nhất"], ["hi", "Lãi nhiều nhất"]] as const} />
          </div>
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                  <th className="px-2 py-1.5 text-left font-semibold">Ngày</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Account</th>
                  <th className="px-2 py-1.5 text-right font-semibold whitespace-nowrap">{data.overheads?.has(f.month) ? "Sau chi phí" : "Lãi"}</th>
                  <th className="px-2 py-1.5 text-right font-semibold whitespace-nowrap">GMV/giờ · hoà vốn</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Giờ</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Doanh thu</th>
                  <th className="px-2 py-1.5 text-right font-semibold">Công</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} onClick={() => onSelect(r.id)} className={`border-b border-[var(--border)] cursor-pointer hover:bg-[var(--surface-hover)] ${selected === r.id ? "bg-[var(--surface-base)]" : ""}`}>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.date.slice(8)}/{r.date.slice(5, 7)} {r.start}</td>
                    <td className="px-2 py-1.5">
                      <AccLabel a={data.accounts.get(r.key)} />
                      <span className="block text-2xs text-[var(--text-faint)] whitespace-nowrap">{[r.hostName, r.coHostName].filter(Boolean).map(shortName).join(" · ")}</span>
                    </td>
                    <td className={`${td} font-black ${tone(netProfit(r, data.overheads))}`}>{money(netProfit(r, data.overheads))}</td>
                    <td className={td}>{gate(r)}</td>
                    <td className={td}>{fmtNum(r.hours, 1)}</td>
                    <td className={td}>{money(r.revenue)}</td>
                    <td className={td}>{money(r.host + r.coHost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sel && <Slip row={sel} data={data} />}
        </Card>
      </div>
    </div>
  );
};
