import React from "react";
import { dm, vn } from "../../../lib/timeline/dates";
import { campFresh, followerShare, freshShare, peakDay, shortProducts, spendEach, type CustomerBook, type Pull, type Side } from "../../../lib/customers/customerBook";
import { DemoLegend, DemoPanel, DemoTable, Html, type DemoKpi } from "../report/DemoBlocks";
import { bandLabel, columns, esc, fmtM, fmtP, hbars, svg, tbl, TX } from "../report/demoCharts";

// Tab Khách hàng của Analytics (27/12/2026): khách mới và khách quen, ai chi nhiều hơn, cái gì kéo họ vào.
// Số tính ở lib/customers/customerBook.ts, ở đây chỉ vẽ. Màn nội bộ, không có bản tiếng Anh. `word`: "GMV" hoặc "Doanh số" theo sàn.

const FRESH = "var(--gold)", BACK = "var(--blue)";
const pct = (v: number) => fmtP(v, 0, false);
const money = (v: number | null) => (v == null ? "—" : fmtM(v));

export const customerHeadline = (b: CustomerBook): string => { const s = freshShare(b); return s == null ? "Chưa có người mua" : `${pct(s)} người mua là khách mới`; };
export const customerSpan = (b: CustomerBook): string => `Số từ ${dm(b.from)} đến ${dm(b.to)}`;

export function customerKpis(b: CustomerBook, prev: CustomerBook | null): DemoKpi[] {
  // Người mua là số không trùng trong kỳ, không chia đều theo ngày được ⇒ nêu số tháng trước kèm số ngày của nó.
  const was = (n: (p: CustomerBook) => string) => (prev ? `Tháng trước ${n(prev)}${prev.days !== b.days ? `, đủ ${prev.days} ngày` : ""}` : "");
  const spend = (side: Side) => { const v = spendEach(b, side); return { val: money(v), note: v != null ? (prev && spendEach(prev, side) != null ? `Tháng trước ${money(spendEach(prev, side))}` : "") : b[side].gmv == null ? "Chưa có Sales Composition" : "Lẫn quà tặng ghi giá, chưa tính được" }; };
  return [
    { lab: "Khách mới", val: vn(b.fresh.n), note: was((p) => vn(p.fresh.n)) },
    { lab: "Khách quen quay lại", val: vn(b.back.n), note: was((p) => vn(p.back.n)) },
    { lab: "Mỗi khách mới chi", ...spend("fresh") },
    { lab: "Mỗi khách quen chi", ...spend("back") }
  ];
}

const Legend: React.FC<{ camp?: boolean }> = ({ camp }) => <DemoLegend><span><i style={{ background: FRESH }} />Khách mới</span><span><i style={{ background: BACK }} />Khách quen</span>{camp && <span>Ngày in đậm: campaign</span>}</DemoLegend>;

const DayPanel: React.FC<{ b: CustomerBook; isCamp: (date: string) => boolean }> = ({ b, isCamp }) => {
  const W = 1240, H = 220, top = 24, bot = H - 26, gw = W / b.daily.length, bw = Math.min(26, gw * 0.7);
  const max = Math.max(1, ...b.daily.map((d) => d.fresh + d.back)), h = (v: number) => (v / max) * (bot - top), c = campFresh(b, isCamp), peak = peakDay(b);
  const bars = b.daily.map((d, i) => {
    const x = i * gw + (gw - bw) / 2, cx = x + bw / 2, f = h(d.fresh), k = h(d.back), camp = isCamp(d.date);
    return `<rect x="${x}" y="${bot - f}" width="${bw}" height="${f}" style="fill:${FRESH}"/><rect x="${x}" y="${bot - f - k}" width="${bw}" height="${k}" style="fill:${BACK}"/>`
      + (d.fresh + d.back ? TX(cx, bot - f - k - 6, vn(d.fresh + d.back), { c: "var(--cream)", w: 700, s: 12 }) : "") + TX(cx, H - 8, dm(d.date), camp ? { c: "var(--cream)", w: 700, s: 12 } : { s: 12 });
  }).join("");
  return (
    <DemoPanel title="Người mua mỗi ngày" sub={peak ? `Riêng ${dm(peak.date)} có ${vn(peak.n)} khách mới, ${pct(peak.share)} cả kỳ.` : c ? `Ngày campaign ${vn(c.camp, 1)} khách mới, ngày thường ${vn(c.normal, 1)}.` : undefined}>
      <Legend camp={!!c} />
      <Html html={svg(W, H, `<line x1="0" x2="${W}" y1="${bot}" y2="${bot}" style="stroke:var(--muted)"/>${bars}`)} />
    </DemoPanel>
  );
};

// Thứ chỉ kéo được một khách thì không nói lên gì, không liệt kê.
const TOP = 8;
const liveName = (p: Pull) => { const m = p.id.match(/^\d+\/(\d+)\/(\d+) (\d+):(\d+)/); return m ? `${+m[2]}/${+m[1]}, ${+m[3]}h${m[4]}` : p.id; };
const cut = (s: string) => (s.length > 46 ? `${s.slice(0, 45)}…` : s);
const PullPanel: React.FC<{ title: string; b: CustomerBook; kind: Pull["kind"]; side: Side; names?: Map<string, string> }> = ({ title, b, kind, side, names }) => {
  const list = b.pulls.filter((p) => p.kind === kind && p.side === side && p.n > 1).slice(0, TOP), all = b[side].n;
  if (!list.length) return null;
  const label = (p: Pull) => (kind === "live" ? { name: liveName(p), sub: cut(p.name) } : { name: cut(names?.get(p.name) ?? p.name) });
  return (
    <DemoPanel title={title} sub={all > 0 ? `Đứng đầu: ${label(list[0]).name}, ${pct((list[0].n / all) * 100)} số khách.` : undefined}>
      <div className="hb"><Html style={{ display: "contents" }} html={hbars(list.map((p) => ({ ...label(p), value: p.n, text: `${vn(p.n)} khách`, cls: side === "back" ? "blue" : undefined })))} /></div>
    </DemoPanel>
  );
};

const FollowPanel: React.FC<{ b: CustomerBook; word: string }> = ({ b, word }) => {
  const f = b.followers, share = followerShare(b);
  if (!f || share == null) return null;
  const all = (b.fresh.gmv ?? 0) + (b.back.gmv ?? 0), rest = Math.max(0, all - (f.fresh.gmv ?? 0) - (f.old.gmv ?? 0));
  const row = (name: string, n: number | null, gmv: number) => [name, n == null ? "—" : vn(n), fmtM(gmv), pct((gmv / all) * 100)];
  return (
    <DemoPanel title="Người theo dõi shop có mua không" sub={`Người theo dõi mang về ${pct(share)} ${word}.`}>
      <DemoTable html={tbl(["Nhóm", "Số người", word, "Tỷ trọng"], [row("Theo dõi từ trước", f.old.n, f.old.gmv ?? 0), row("Mới theo dõi trong kỳ", f.fresh.n, f.fresh.gmv ?? 0), row("Còn lại", null, rest)])} />
    </DemoPanel>
  );
};

const PricePanel: React.FC<{ b: CustomerBook }> = ({ b }) => {
  if (!b.prices.length) return null;
  const top = [...b.prices].sort((x, y) => y.buyers - x.buyers)[0], all = b.prices.reduce((a, p) => a + p.buyers, 0);
  return (
    <DemoPanel title="Khách mua tầm giá nào" sub={`Đông nhất: ${bandLabel(top.band)}, ${pct((top.buyers / all) * 100)}.`}>
      <div className="hb"><Html style={{ display: "contents" }} html={hbars(b.prices.map((p) => ({ name: bandLabel(p.band), value: p.buyers, text: `${vn(p.buyers)} khách` })))} /></div>
    </DemoPanel>
  );
};

export const CustomerPanels: React.FC<{ b: CustomerBook; brand: string; word: string; isCamp: (date: string) => boolean }> = ({ b, brand, word, isCamp }) => {
  const names = shortProducts([...new Set(b.pulls.filter((p) => p.kind === "product").map((p) => p.name))], brand);
  return (
    <>
      {b.daily.length > 0 && <DayPanel b={b} isCamp={isCamp} />}
      {b.pulls.length > 0 && (
        <>
          <div className="g2">
            <PullPanel title="Khách mới mua gì" b={b} kind="product" side="fresh" names={names} />
            <PullPanel title="Khách quen mua gì" b={b} kind="product" side="back" names={names} />
          </div>
          <div className="g2">
            <PullPanel title="Phiên live kéo khách mới" b={b} kind="live" side="fresh" />
            <PullPanel title="Phiên live kéo khách quen" b={b} kind="live" side="back" />
          </div>
        </>
      )}
      <div className="g2">
        <PullPanel title="Video kéo khách mới" b={b} kind="video" side="fresh" />
        <FollowPanel b={b} word={word} />
        <PricePanel b={b} />
      </div>
    </>
  );
};

/** Xem nhiều tháng: để cạnh nhau, không cộng, vì khách quen mua hai tháng được đếm ở cả hai. */
export const CustomerMonths: React.FC<{ books: CustomerBook[] }> = ({ books }) => {
  const max = Math.max(1, ...books.flatMap((b) => [b.fresh.n, b.back.n])), name = (b: CustomerBook) => `Tháng ${+b.from.slice(5, 7)}`;
  return (
    <div className="g2">
      <DemoPanel title="Khách mới và khách quen từng tháng"><Legend /><Html html={columns(books.map((b) => ({ l: name(b), v: [b.fresh.n, b.back.n] })), [{ color: FRESH }, { color: BACK }], { max, min: 0, fmt: (v) => vn(v) })} /></DemoPanel>
      <DemoPanel title="Mỗi khách chi bao nhiêu">
        <DemoTable html={tbl(["Tháng", "Đến ngày", "Khách mới", "Khách quen"], books.map((b) => [esc(name(b)), dm(b.to), money(spendEach(b, "fresh")), money(spendEach(b, "back"))]))} />
      </DemoPanel>
    </div>
  );
};
