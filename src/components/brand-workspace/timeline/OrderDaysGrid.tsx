import React, { useMemo, useState } from "react";
import { dm, mil, vn } from "../../../lib/timeline/dates";
import { foldRows, ORDER_GROUPS, shareOfDay, topDay, type OrderGroup, type OrderRow } from "../../../lib/timeline/orderDays";
import type { TimelineBar } from "../../../lib/timeline/types";

// Bảng "Đơn từng ngày" của Analytics: mỗi yếu tố một dòng, mỗi ngày một ô ghi số đơn, ô càng đậm càng nhiều đơn (so trong cùng nhóm).

interface Props {
  rows: OrderRow[];
  dates: string[];
  /** Chiến dịch và hàng hết: không tự có đơn, vẽ thành thanh để đọc cùng. */
  bars: TimelineBar[];
  /** Tên nhóm khi sàn gọi khác. */
  labels?: Partial<Record<OrderGroup, string>>;
}
type Sel = { id: string; i: number };

const WD = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Shopee chia một đơn cho nhiều kênh nên có số lẻ. */
const one = (n: number) => (Number.isInteger(n) ? vn(n) : n.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const unit = (r: OrderRow) => (r.perItem ? "sản phẩm" : "đơn");

/** Xếp thanh vào ít hàng nhất, trả về các ô colSpan của mỗi hàng. */
function bands(bars: TimelineBar[], dates: string[]): { bar: TimelineBar | null; span: number }[][] {
  const rows: { bar: TimelineBar | null; span: number }[][] = [], used: number[] = [];
  for (const b of bars) {
    const a = Math.max(0, dates.findIndex((d) => d >= b.start)), z = dates.reduce((k, d, i) => (d <= b.end ? i : k), -1);
    if (z < a || b.start > dates[dates.length - 1]) continue;
    let k = used.findIndex((u) => u <= a);
    if (k < 0) { k = rows.push([]) - 1; used.push(0); }
    if (a > used[k]) rows[k].push({ bar: null, span: a - used[k] });
    rows[k].push({ bar: b, span: z - a + 1 });
    used[k] = z + 1;
  }
  return rows.map((r, k) => (used[k] < dates.length ? [...r, { bar: null, span: dates.length - used[k] }] : r));
}

export const OrderDaysGrid: React.FC<Props> = ({ rows, dates, bars, labels }) => {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Sel | null>(null);
  const all = rows.find((r) => r.group === "all");
  const top = useMemo(() => topDay(rows, dates), [rows, dates]);
  const row = sel && rows.find((r) => r.id === sel.id);
  const pick = (e: React.MouseEvent) => {
    const td = (e.target as HTMLElement).closest<HTMLElement>("td[data-i]");
    if (td) setSel({ id: td.dataset.row!, i: +td.dataset.i! });
  };
  const line = (r: OrderRow, color: string, max: number) => {
    return (
      <tr key={r.id}>
        <th scope="row" title={r.name}><i style={{ background: color }} /><span>{r.name}</span>{r.perItem && <small>theo sản phẩm</small>}</th>
        {r.cells.map((n, i) => {
          const on = sel?.id === r.id && sel.i === i, d = dm(dates[i]);
          const say = n === undefined ? "chưa có số liệu" : n === null ? "không chạy" : `${one(n)} ${unit(r)}`;
          return (
            <td key={i} data-row={r.id} data-i={i} title={`${d}: ${say}`} className={`${n === undefined ? "na" : n === null ? "off" : n === 0 ? "zero" : ""}${on ? " on" : ""}`}
              style={n ? { background: `color-mix(in srgb, ${color} ${Math.round(14 + 56 * (n / max))}%, transparent)` } : undefined}>
              {n == null ? "" : n < 10 ? one(n) : vn(n)}
            </td>
          );
        })}
        <td className="sum">{vn(r.total)}</td>
      </tr>
    );
  };
  const band = (key: string, label: string, list: TimelineBar[], color: string) => bands(list, dates).map((cells, k) => (
    <tr key={`${key}${k}`} className="band">
      <th scope="row">{k === 0 && <><i style={{ background: color }} /><span>{label}</span></>}</th>
      {cells.map((c, j) => (
        <td key={j} colSpan={c.span}>{c.bar && <div title={`${c.bar.name}, ${dm(c.bar.start)} đến ${dm(c.bar.end)}`} style={{ background: `color-mix(in srgb, ${color} 26%, transparent)` }}>{c.bar.name}</div>}</td>
      ))}
      <td className="sum" />
    </tr>
  ));

  const n = row ? row.cells[sel!.i] : null, share = row ? shareOfDay(row, all, sel!.i) : null, money = row?.money?.[sel!.i];
  return (
    <div className="space-y-3">
      <div className="tl-ostrip" aria-live="polite">
        {row ? (
          <>
            <b>{row.name}, {dm(dates[sel!.i])}</b>
            <span>{n === undefined ? "Chưa có số liệu" : n === null ? "Không chạy ngày này" : `${one(n)} ${unit(row)}`}</span>
            {share != null && <span>{vn(share)}% đơn toàn shop ngày đó</span>}
            {!!money?.sales && <span>Doanh số {mil(money.sales)}</span>}
            {!!money?.cut && <span>Giảm giá {mil(money.cut)}</span>}
            <button className="tl-btn" onClick={() => setSel(null)}>Bỏ chọn</button>
          </>
        ) : top ? (
          <><b>Nhiều đơn nhất: {dm(top.date)}, {vn(top.orders)} đơn</b>{top.by && <span>Tăng nhiều nhất so với 7 ngày trước: {top.by.name}, {vn(top.by.n)} đơn</span>}<span className="mute">Bấm một ô để xem doanh số và tiền giảm</span></>
        ) : <span className="mute">Bấm một ô để xem doanh số và tiền giảm</span>}
      </div>
      <div className="tl-chart">
        <div className="tl-scroll">
          <table className="tl-od" onClick={pick}>
            <thead>
              <tr>
                <th scope="col">Đơn mỗi ngày</th>
                {dates.map((d) => <th scope="col" key={d} className={weekday(d) % 6 === 0 ? "we" : undefined}><small>{WD[weekday(d)]}</small>{dates.length > 31 && +d.slice(8) === 1 ? dm(d) : +d.slice(8)}</th>)}
                <th scope="col" className="sum">Tổng</th>
              </tr>
            </thead>
            <tbody>
              {band("camp", "Chiến dịch", bars.filter((b) => b.lane === "camp"), "var(--accent)")}
              {ORDER_GROUPS.map((g) => {
                const list = rows.filter((r) => r.group === g.key);
                if (!list.length) return null;
                const max = Math.max(1, ...list.flatMap((r) => r.cells.map((x) => x ?? 0)));
                const { shown, folded } = foldRows(list, g.max), quiet = folded.filter((r) => !r.total).length;
                const what = !quiet ? `${folded.length} dòng ít đơn hơn` : quiet === folded.length ? `${quiet} dòng không có đơn` : `${folded.length} dòng còn lại`;
                return (
                  <React.Fragment key={g.key}>
                    {g.key !== "all" && <tr className="grp"><th scope="rowgroup">{labels?.[g.key] ?? g.label}</th><td colSpan={dates.length + 1} /></tr>}
                    {shown.map((r) => line(r, g.color, max))}
                    {open[g.key] && folded.map((r) => line(r, g.color, max))}
                    {folded.length > 0 && <tr className="more"><th scope="row"><button aria-expanded={!!open[g.key]} onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}>{open[g.key] ? "Thu gọn" : `Xem ${what}`}</button></th><td colSpan={dates.length + 1} /></tr>}
                  </React.Fragment>
                );
              })}
              {bars.some((b) => b.lane === "stock") && <tr className="grp"><th scope="rowgroup">Kho</th><td colSpan={dates.length + 1} /></tr>}
              {band("stock", "Hết hàng", bars.filter((b) => b.lane === "stock"), "var(--danger)")}
            </tbody>
          </table>
        </div>
      </div>
      <div className="tl-key">
        <span><i className="k0">0</i>Có chạy, không có đơn</span>
        <span><i className="kb" />Không chạy</span>
        <span><i className="kn" />Chưa có số liệu</span>
        <span>Một đơn có thể nằm ở nhiều dòng, không cộng các dòng với nhau</span>
        {rows.some((r) => r.group === "channel" && r.cells.some((x) => x != null && !Number.isInteger(x))) && <span>Số lẻ ở Kênh: Shopee chia một đơn cho nhiều kênh</span>}
      </div>
    </div>
  );
};
