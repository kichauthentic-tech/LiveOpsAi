import React, { useEffect, useMemo, useState } from "react";
import { byChannel, byContent, byDay, byProduct, byStatus, clicksNoOrder, comparable, MIN_CLICKS, AFF_CHANNELS, type AffBook, type AffContent, type AffCreator } from "../../lib/affiliate/affiliateBook";
import type { AffChannel, AffStatus } from "../../lib/dataraw/affiliateOrders";
import type { ContentStat } from "../../lib/dataraw/affiliateContent";
import { contentView, liveByCreator } from "../../lib/affiliate/contentStats";
import { loadAffBook, loadContents, type ContentFile } from "../../lib/affiliate/load";
import type { DataRawReportType } from "../../types";
import { eachDay } from "../../lib/dateUtils";
import { errorMessage } from "../../lib/errorMessage";
import { fmtDateVn, fmtFixed, fmtMonth, fmtNum, fmtVndFull, fmtVndShort } from "../../lib/format";
import { profileOf } from "../../lib/platforms/profiles";
import { monthEndIso } from "../../lib/refundStatus";
import type { ReportPlatform } from "../../lib/reportPlatform";
import { Pager, usePaged } from "../common/Pager";
import { StatTile } from "../common/StatTile";
import { FeatureOffNote } from "../common/FeatureOffNote";
import { creatorKey, mergeMarks, pickBook, pickContents, yfbTest, type AffMark, type AffSide } from "../../lib/affiliate/yfbMarks";
import { fetchYfbMarks, saveYfbMarks } from "../../lib/db/affiliateYfbMarks";
import { AffiliateYfbPicker } from "./AffiliateYfbPicker";

// Ba phần số liệu của màn Affiliate (27/12/2026): Tổng quan, Creator, Đơn và hoa hồng. Số từ file của sàn (lib/affiliate/affiliateBook.ts), ở đây chỉ vẽ.
// Shopee tháng chưa có file đơn thì dùng file KOL (tổng tháng): không có ngày, kênh, trạng thái đơn ⇒ các phần cần thứ đó không hiện, không vẽ số 0.

export type AffiliateDataTab = "overview" | "creators" | "content" | "orders" | "yfb";

const CH_NAME: Record<AffChannel, string> = { video: "Video", live: "LIVE", card: "Trang trưng bày", external: "Quảng cáo ngoài TikTok", facebook: "Facebook", social: "Zalo, Instagram, TikTok, YouTube", web: "Website, app hoàn tiền", other: "Khác" };
const CH_COLOR: Record<AffChannel, string> = { video: "#199e70", live: "#3987e5", card: "#c98500", external: "#9a6fd8", facebook: "#9a6fd8", social: "#d1608f", web: "#c98500", other: "#8d93a3" };
const ST_NAME: Record<AffStatus, string> = { settled: "Đã trả hoa hồng", pending: "Chờ trả hoa hồng", unpaid: "Khách chưa thanh toán", void: "Huỷ hoặc trả hàng", invalid: "Không hợp lệ", other: "Trạng thái khác" };

const pct = (a: number, b: number, d = 0) => (b > 0 ? `${fmtFixed((a / b) * 100, d)}%` : "—");
const shiftMonth = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number), d = new Date(Date.UTC(y, mo - 1 + k, 1)); return d.toISOString().slice(0, 7); };
const dm = (d: string) => fmtDateVn(d, false);

const Card: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-3 min-w-0">
    <div>
      <h3 className="font-bold text-sm text-[var(--text)]">{title}</h3>
      {note && <p className="text-xs text-[var(--text-muted)] mt-0.5">{note}</p>}
    </div>
    {children}
  </section>
);

interface Col { h: string; left?: boolean }
const Table: React.FC<{ cols: Col[]; rows: { key: string; cells: React.ReactNode[] }[] }> = ({ cols, rows }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-xs tabular-nums">
      <thead>
        <tr className="text-[var(--text-muted)] border-b border-[var(--border)]">
          {cols.map((c) => <th key={c.h} scope="col" className={`py-2 px-2 font-semibold whitespace-nowrap ${c.left ? "text-left" : "text-right"}`}>{c.h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-[var(--border-muted)] last:border-0">
            {r.cells.map((c, i) => <td key={i} className={`py-2 px-2 ${cols[i].left ? "text-left text-[var(--text)]" : "text-right whitespace-nowrap text-[var(--text)]"}`}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Bảng dài: chia trang trong ô, chỉ vẽ dòng của trang đang xem. */
function PagedTable<T>({ cols, list, id, cells, label, size = 10 }: { cols: Col[]; list: T[]; id: (x: T, i: number) => string; cells: (x: T) => React.ReactNode[]; label: string; size?: number }) {
  const n = list.length, paged = usePaged(list, size, n ? `${n}|${id(list[0], 0)}|${id(list[n - 1], n - 1)}` : "");
  return (
    <div className="space-y-2">
      <Table cols={cols} rows={paged.rows.map((x, i) => ({ key: id(x, paged.page * size + i), cells: cells(x) }))} />
      <Pager of={paged} label={label} />
    </div>
  );
}

const Dot: React.FC<{ ch: AffChannel }> = ({ ch }) => <span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-middle" style={{ background: CH_COLOR[ch] }} />;

/** GMV mỗi ngày, xếp chồng theo kênh. */
const DayChart: React.FC<{ book: AffBook }> = ({ book }) => {
  const days = eachDay(book.from, book.to), m = byDay(book.lines!), shown = AFF_CHANNELS.filter((c) => [...m.values()].some((d) => d[c]));
  const total = (d: string) => Object.values(m.get(d) ?? {}).reduce((a, v) => a + (v ?? 0), 0);
  const top = Math.max(...days.map(total), 1), best = days.reduce((a, d) => (total(d) > total(a) ? d : a), days[0]);
  const W = 960, H = 170, B = 150, w = W / days.length;
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)] mb-2">{shown.map((c) => <span key={c}><Dot ch={c} />{CH_NAME[c]}</span>)}</div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H + 4}`} className="w-full min-w-[560px]" role="img" aria-label={`GMV mỗi ngày, cao nhất ${dm(best)} ${fmtVndShort(total(best))}`}>
          <line x1={0} x2={W} y1={B} y2={B} stroke="var(--border)" />
          {days.map((d, i) => {
            let y = B;
            return (
              <g key={d}>
                <title>{`${dm(d)}: ${fmtVndFull(total(d))}${shown.filter((c) => m.get(d)?.[c]).map((c) => `\n${CH_NAME[c]} ${fmtVndFull(m.get(d)![c])}`).join("")}`}</title>
                <rect x={i * w} y={0} width={w} height={B} fill="transparent" />
                {shown.map((c) => {
                  const h = ((m.get(d)?.[c] ?? 0) / top) * (B - 20);
                  if (!h) return null;
                  y -= h;
                  return <rect key={c} x={i * w + 2} y={y} width={w - 4} height={h} fill={CH_COLOR[c]} />;
                })}
                {d === best && total(d) > 0 && <text x={Math.min(Math.max(i * w + w / 2, 20), W - 20)} y={y - 5} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--text)">{fmtVndShort(total(d))}</text>}
                <text x={i * w + w / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--text-muted)">{+d.slice(8)}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

const Overview: React.FC<{ book: AffBook; prev: AffBook | null; prevLabel: string; noun: string }> = ({ book, prev, prevLabel, noun }) => {
  const { sum, lines } = book, sellers = (b: AffBook) => b.creators.filter((c) => c.orders > 0).length;
  const was = (f: (b: AffBook) => string) => (prev ? `${prevLabel}: ${f(prev)}` : undefined);
  const top3 = book.creators.slice(0, 3).reduce((a, c) => a + c.gmv, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile frame="card" label={`GMV từ ${noun}`} value={fmtVndShort(sum.gmv)} hint={was((b) => fmtVndShort(b.sum.gmv))} title={lines ? "Gồm cả đơn sau đó huỷ hoặc trả" : "Cột Doanh thu trong file KOL của Shopee"} />
        {lines && <StatTile frame="card" label="Huỷ hoặc trả hàng" value={pct(sum.void, sum.gmv)} hint={was((b) => pct(b.sum.void, b.sum.gmv)) ?? fmtVndShort(sum.void)} title={`${fmtVndFull(sum.void)} trên ${fmtVndFull(sum.gmv)}`} />}
        {!lines && <StatTile frame="card" label="Lượt nhấp" value={fmtNum(book.creators.reduce((a, c) => a + (c.clicks ?? 0), 0), 0)} hint={was((b) => fmtNum(b.creators.reduce((a, c) => a + (c.clicks ?? 0), 0), 0))} />}
        <StatTile frame="card" label="Số đơn" value={fmtNum(sum.orders, 0)} hint={was((b) => fmtNum(b.sum.orders, 0))} />
        <StatTile frame="card" label={`${noun} có đơn`} value={fmtNum(sellers(book), 0)} hint={was((b) => fmtNum(sellers(b), 0))} />
        <StatTile frame="card" label={lines ? "Hoa hồng phải trả" : "Hoa hồng ước tính"} value={fmtVndShort(sum.paid + sum.due)} hint={`${pct(sum.paid + sum.due, sum.kept, 1)} ${lines ? "GMV không bị huỷ" : "GMV"}`} title={lines ? "Đã trả cộng còn chờ, không tính đơn huỷ" : undefined} />
      </div>
      {lines && <Card title="GMV mỗi ngày"><DayChart book={book} /></Card>}
      <div className={lines ? "grid lg:grid-cols-2 gap-4" : ""}>
        {lines && (
          <Card title="Kênh khách mua">
            <Table cols={[{ h: "Kênh", left: true }, { h: "GMV" }, { h: "Tỷ trọng" }, { h: "Huỷ, trả" }, { h: "Đơn" }]}
              rows={byChannel(lines).sort((a, b) => b.s.gmv - a.s.gmv).map(({ ch, s }) => ({ key: ch, cells: [<><Dot ch={ch} />{CH_NAME[ch]}</>, fmtVndShort(s.gmv), pct(s.gmv, sum.gmv), pct(s.void, s.gmv), fmtNum(s.orders, 0)] }))} />
          </Card>
        )}
        <Card title={`${noun} bán nhiều nhất`} note={`3 ${noun} đầu chiếm ${pct(top3, sum.gmv)} GMV.`}>
          <Table cols={[{ h: noun, left: true }, { h: "GMV" }, { h: "Tỷ trọng" }, { h: "Đơn" }]} rows={book.creators.filter((c) => c.gmv > 0).slice(0, 5).map((c) => ({ key: c.who + (c.account ?? ""), cells: [c.who, fmtVndShort(c.gmv), pct(c.gmv, sum.gmv), fmtNum(c.orders, 0)] }))} />
        </Card>
      </div>
      {lines && (
        <Card title={`Sản phẩm ${noun === "KOL" ? noun : "creator"} bán được`} note="Mỗi dòng là một sản phẩm trên shop, gộp mọi phân loại.">
          <PagedTable label="sản phẩm" cols={[{ h: "Sản phẩm", left: true }, { h: "GMV" }, { h: "Huỷ, trả" }, { h: "Số lượng bán" }]} list={byProduct(lines)} id={(p) => p.pid} cells={(p) => [p.name, fmtVndShort(p.s.gmv), pct(p.s.void, p.s.gmv), fmtNum(p.s.items, 0)]} />
        </Card>
      )}
    </div>
  );
};

/** Phần YFB đứng cạnh cả shop. Chỉ hiện khi đang xem toàn shop; chọn riêng một phần thì các ô bên dưới đã là số của phần đó. */
const Compare: React.FC<Record<"whole" | "yfb" | "rest", AffBook> & { was: Record<"whole" | "yfb" | "rest", AffBook> | null; prevLabel: string; noun: string }> = ({ was, prevLabel, noun, ...books }) => {
  const orders = !!books.whole.lines;
  return (
    <Card title="YFB campaign so với toàn shop">
      <Table cols={[{ h: "Phần", left: true }, { h: "GMV" }, { h: "Tỷ trọng" }, ...(was ? [{ h: prevLabel }] : []), { h: "Đơn" }, { h: "GMV mỗi đơn" }, ...(orders ? [{ h: "Huỷ, trả" }] : []), { h: `${noun} có đơn` }, { h: "Hoa hồng" }, { h: "% hoa hồng" }]}
        rows={([["yfb", "YFB campaign"], ["rest", "Ngoài YFB"], ["whole", "Toàn shop"]] as const).map(([k, label]) => {
          const { sum, creators } = books[k];
          return { key: k, cells: [<b>{label}</b>, fmtVndShort(sum.gmv), pct(sum.gmv, books.whole.sum.gmv), ...(was ? [fmtVndShort(was[k].sum.gmv)] : []), fmtNum(sum.orders, 0), sum.orders ? fmtVndShort(sum.gmv / sum.orders) : "—", ...(orders ? [pct(sum.void, sum.gmv)] : []), fmtNum(creators.filter((c) => c.orders > 0).length, 0), fmtVndShort(sum.paid + sum.due), pct(sum.paid + sum.due, sum.kept, 1)] };
        })} />
    </Card>
  );
};

const Creators: React.FC<{ book: AffBook; prev: AffBook | null; prevLabel: string; noun: string; /** Để gắn nhãn YFB; đang lọc rồi thì không truyền. */ marks?: AffMark[] }> = ({ book, prev, prevLabel, noun, marks = [] }) => {
  const mine = yfbTest(marks);
  const [q, setQ] = useState("");
  const id = (c: AffCreator) => c.account ?? c.who, old = new Map((prev?.creators ?? []).map((c) => [id(c), c]));
  const orders = !!book.lines, traffic = !orders || !!book.trafficTo, views = book.creators.some((c) => c.views !== undefined), buyers = book.creators.some((c) => c.newBuyers !== undefined), find = q.trim().toLowerCase();
  // File creator có cả trăm người chưa bán được gì: chỉ hiện khi tìm đúng tên, người đáng chú ý nằm ở bảng nhấp mà chưa ra đơn.
  const list = book.creators.filter((c) => (find ? `${c.who} ${c.account ?? ""}`.toLowerCase().includes(find) : !book.trafficTo || c.orders > 0 || c.gmv > 0));
  const idle = orders ? clicksNoOrder(book) : [], extra = book.creators.filter((c) => (c.unmatched?.gmv ?? 0) > 0);
  const gone = prev ? prev.creators.filter((c) => c.gmv > 0 && !book.creators.some((x) => id(x) === id(c) && x.gmv > 0)) : [];
  const cols: Col[] = [{ h: noun, left: true }, ...(orders ? [{ h: "Kênh chính", left: true }] : []), { h: "GMV" }, ...(prev ? [{ h: prevLabel }] : []), ...(orders ? [{ h: "Huỷ, trả" }] : []), ...(views ? [{ h: "Lượt xem video" }] : []), ...(traffic ? [{ h: "Lượt nhấp" }] : []), { h: "Đơn" }, ...(buyers ? [{ h: "Khách mới" }] : []), { h: "Hoa hồng" }, { h: "% hoa hồng" }];
  return (
    <div className="space-y-4">
      <Card title={`${fmtNum(book.creators.length, 0)} ${noun}, ${fmtNum(book.creators.filter((c) => c.orders > 0).length, 0)} có đơn`}>
        {orders && !book.trafficTo && <p className="text-xs text-[var(--text-muted)]">Chưa có file {noun === "KOL" ? "KOL nên thiếu lượt nhấp" : "Creator affiliate nên thiếu lượt xem, lượt nhấp"}.</p>}
        {book.trafficTo && book.trafficTo !== book.to && <p className="text-xs text-[var(--text-muted)]">{views ? "Lượt xem, lượt nhấp" : "Lượt nhấp"} tính đến {dm(book.trafficTo)}.</p>}
        {extra.length > 0 && <p className="text-xs text-[var(--text-muted)]">File {noun} có thêm {extra.map((c) => `${c.who} ${fmtVndShort(c.unmatched!.gmv)}`).join(", ")}, file đơn không có nên chưa cộng.</p>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Tìm ${noun}`} aria-label={`Tìm ${noun}`} className="w-full sm:w-64 min-h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-sm text-[var(--text)]" />
        <PagedTable label={noun} cols={cols} list={list} id={id} cells={(c) => [
            <><b>{c.who}</b>{c.account && <span className="text-[var(--text-muted)]"> {c.account}</span>}{mine({ who: creatorKey(c) }) && <span className="ml-1.5 px-1.5 py-0.5 rounded text-2xs font-bold border border-[var(--border)] text-[var(--accent-text)]">YFB</span>}</>,
            ...(orders ? [c.main ? <><Dot ch={c.main} />{CH_NAME[c.main]}</> : "—"] : []),
            fmtVndShort(c.gmv),
            ...(prev ? [old.has(id(c)) ? fmtVndShort(old.get(id(c))!.gmv) : "—"] : []),
            ...(orders ? [pct(c.void, c.gmv)] : []),
            ...(views ? [c.views === undefined ? "—" : fmtNum(c.views, 0)] : []),
            ...(traffic ? [c.clicks === undefined ? "—" : fmtNum(c.clicks, 0)] : []),
            fmtNum(c.orders, 0),
            ...(buyers ? [c.newBuyers === undefined ? "—" : fmtNum(c.newBuyers, 0)] : []),
            fmtVndShort(c.paid + c.due), pct(c.paid + c.due, c.kept, 1)
          ]} />
        {list.length === 0 && <p className="text-xs text-[var(--text-muted)]">Không có {noun} nào khớp.</p>}
      </Card>
      {idle.length > 0 && (
        <Card title={`${fmtNum(idle.length, 0)} ${noun} có lượt nhấp nhưng chưa có đơn`}>
          <PagedTable cols={[{ h: noun, left: true }, { h: "Lượt nhấp" }, { h: "Lượt xem video" }, { h: "Video mới" }, { h: "Buổi LIVE" }]} label={`${noun} chưa có đơn`} list={idle} id={id} cells={(c) => [c.who, fmtNum(c.clicks, 0), fmtNum(c.views, 0), fmtNum(c.videos, 0), fmtNum(c.lives, 0)]} />
        </Card>
      )}
      {gone.length > 0 && (
        <Card title={`${fmtNum(gone.length, 0)} ${noun} có đơn ở ${prevLabel}, kỳ này chưa có`}>
          <PagedTable label={`${noun} kỳ này chưa có đơn`} cols={[{ h: noun, left: true }, { h: `GMV ${prevLabel}` }, { h: "Đơn" }]} list={gone} id={id} cells={(c) => [c.who, fmtVndShort(c.gmv), fmtNum(c.orders, 0)]} />
        </Card>
      )}
    </div>
  );
};

const VideoLink: React.FC<{ who: string; id: string; children: React.ReactNode }> = ({ who, id, children }) => (
  <a href={`https://www.tiktok.com/@${encodeURIComponent(who)}/video/${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer" className="font-bold text-[var(--accent-text)] hover:underline">{children}</a>
);
/** Tên video và creator. Chưa có file Video thì chỉ có tên creator. */
const VideoName: React.FC<{ who: string; id: string; title?: string }> = ({ who, id, title }) => (title
  ? <><VideoLink who={who} id={id}><span className="line-clamp-1 max-w-72">{title}</span></VideoLink><span className="text-[var(--text-muted)]">{who}</span></>
  : <VideoLink who={who} id={id}>{who}</VideoLink>);
const hours = (min: number) => (min < 60 ? `${min} phút` : `${fmtNum(min / 60, 1)} giờ`);

/** Video, buổi live nào ra đơn (file đơn), và nội dung nào có người xem, nhấp mà chưa ra đơn (file Video, Live affiliate). */
const Contents: React.FC<{ book: AffBook; prev: AffBook | null; prevLabel: string; brandId: string; types: { video: DataRawReportType; live: DataRawReportType }; /** Đang xem riêng phần YFB hoặc phần còn lại: file Video, Live cũng phải lọc theo. */ only?: (list: ContentStat[]) => ContentStat[] }> = ({ book, prev, prevLabel, brandId, types, only }) => {
  const month = book.from.slice(0, 7), key = `${brandId}|${month}`;
  const [loaded, setLoaded] = useState<{ key: string; video: ContentFile; live: ContentFile; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadContents(brandId, types.video, month), loadContents(brandId, types.live, month)])
      .then(([video, live]) => alive && setLoaded({ key, video, live, error: null }))
      .catch((e) => alive && setLoaded({ key, video: null, live: null, error: errorMessage(e, "Không đọc được file Video, Live affiliate") }));
    return () => { alive = false; };
  }, [brandId, month, key, types]);
  if (loaded?.key !== key) return <p className="text-sm text-[var(--text-muted)]">Đang tải số liệu…</p>;

  const side = (ch: "video" | "live") => {
    const raw = loaded[ch], file = raw && only ? { ...raw, list: only(raw.list) } : raw, view = contentView(byContent(book.lines!, ch), file?.list ?? [], month), old = new Map((prev ? byContent(prev.lines ?? [], ch) : []).map((c) => [c.cid, c.s.gmv]));
    const made = file ? view.posted : book.trafficTo ? book.creators.reduce((a, c) => a + (c[ch === "video" ? "videos" : "lives"] ?? 0), 0) : null;
    return { file, view, old, both: view.sold.some((c) => old.has(c.cid)), made, gmv: view.sold.reduce((a, c) => a + c.s.gmv, 0) };
  };
  const video = side("video"), live = side("live");
  const was = (s: typeof video, id: string) => (s.both ? [s.old.has(id) ? fmtVndShort(s.old.get(id)!) : "—"] : []);
  const products = (c: AffContent) => <>{c.products[0]}{c.products.length > 1 && <span className="text-[var(--text-muted)]"> và {c.products.length - 1} sản phẩm khác</span>}</>;
  const days = (c: AffContent) => (c.first === c.last ? dm(c.first) : `${dm(c.first)} – ${dm(c.last)}`);
  const day = (s?: ContentStat) => (s?.at ? dm(s.at.slice(0, 10)) : "—");
  const stat = (f: ContentFile, s: ContentStat | undefined) => (f ? [s ? fmtNum(s.seen, 0) : "—", s ? fmtNum(s.clicks, 0) : "—"] : []);
  const note = (s: typeof video, name: string) => (
    <>
      {!s.file && <p className="text-xs text-[var(--text-muted)]">Chưa có file {name} nên thiếu lượt xem, lượt nhấp.</p>}
      {s.file && s.file.to !== book.to && <p className="text-xs text-[var(--text-muted)]">Lượt xem, lượt nhấp tính đến {dm(s.file.to)}.</p>}
      {s.view.unmatched.length > 0 && <p className="text-xs text-[var(--text-muted)]">File {name} có thêm {s.view.unmatched.map((c) => `${c.who} ${fmtVndShort(c.gmv)}`).join(", ")}, file đơn không có nên chưa cộng.</p>}
    </>
  );
  const lives = live.file ? liveByCreator(live.view, live.file.list) : [];
  return (
    <div className="space-y-4">
      {loaded.error && <p className="text-sm text-[var(--danger)]">{loaded.error}</p>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile frame="card" label="Video có đơn" value={fmtNum(video.view.sold.length, 0)} hint={video.made === null ? undefined : `Đăng trong tháng: ${fmtNum(video.made, 0)}`} title="Video có đơn có thể đã đăng từ tháng trước" />
        <StatTile frame="card" label="GMV từ video" value={fmtVndShort(video.gmv)} hint={video.file && video.gmv > 0 ? `${pct(video.view.oldGmv, video.gmv)} từ video đăng trước tháng ${+month.slice(5)}` : `${pct(video.gmv, book.sum.gmv)} GMV affiliate`} title={`${pct(video.gmv, book.sum.gmv)} GMV affiliate`} />
        <StatTile frame="card" label="Buổi live có đơn" value={fmtNum(live.view.sold.length, 0)} hint={live.made === null ? undefined : `Đã live: ${fmtNum(live.made, 0)} buổi`} />
        <StatTile frame="card" label="GMV từ buổi live" value={fmtVndShort(live.gmv)} hint={`${pct(live.gmv, book.sum.gmv)} GMV affiliate`} />
      </div>
      <Card title="Video có đơn" note="Bấm tên để mở video trên TikTok.">
        {note(video, "Video affiliate")}
        {video.view.sold.length > 0 && <PagedTable label="video có đơn" cols={[{ h: video.file ? "Video" : "Creator", left: true }, { h: "Sản phẩm", left: true }, { h: video.file ? "Ngày đăng" : "Ngày có đơn" }, ...(video.file ? [{ h: "Lượt xem" }, { h: "Lượt nhấp" }] : []), { h: "GMV" }, ...(video.both ? [{ h: prevLabel }] : []), { h: "Huỷ, trả" }, { h: "Đơn" }, { h: "Hoa hồng" }]}
          list={video.view.sold} id={(c) => c.cid} cells={(c) => [
            <VideoName who={c.who} id={c.cid} title={c.stat?.title} />, products(c), video.file ? (day(c.stat)) : days(c), ...stat(video.file, c.stat),
            fmtVndShort(c.s.gmv), ...was(video, c.cid), pct(c.s.void, c.s.gmv), fmtNum(c.s.orders, 0), fmtVndShort(c.s.paid + c.s.due)
          ]} />}
        {video.view.sold.length === 0 && <p className="text-xs text-[var(--text-muted)]">Tháng này chưa có đơn từ video.</p>}
      </Card>
      {video.view.idle.length > 0 && (
        <Card title={`${fmtNum(video.view.idle.length, 0)} video có lượt nhấp nhưng chưa có đơn`} note={`Từ ${MIN_CLICKS} lượt nhấp trở lên.`}>
          <PagedTable label="video chưa có đơn" cols={[{ h: "Video", left: true }, { h: "Ngày đăng" }, { h: "Lượt xem" }, { h: "Lượt nhấp" }]} list={video.view.idle} id={(c) => c.id} cells={(c) => [<VideoName who={c.who} id={c.id} title={c.title} />, day(c), fmtNum(c.seen, 0), fmtNum(c.clicks, 0)]} />
        </Card>
      )}
      <Card title="Buổi live có đơn">
        {note(live, "Live affiliate")}
        {live.view.sold.length > 0 && <PagedTable label="buổi live có đơn" cols={[{ h: "Creator", left: true }, { h: "Sản phẩm", left: true }, { h: live.file ? "Bắt đầu" : "Ngày có đơn" }, ...(live.file ? [{ h: "Thời lượng" }, { h: "Hiển thị" }, { h: "Lượt nhấp" }] : []), { h: "GMV" }, ...(live.both ? [{ h: prevLabel }] : []), { h: "Huỷ, trả" }, { h: "Đơn" }, { h: "Hoa hồng" }]}
          list={live.view.sold} id={(c) => c.cid} cells={(c) => [
            <b>{c.who}</b>, products(c), live.file ? (c.stat ? `${dm(c.stat.at.slice(0, 10))} ${c.stat.at.slice(11)}` : "—") : days(c), ...(live.file ? [c.stat ? hours(c.stat.minutes) : "—"] : []), ...stat(live.file, c.stat),
            fmtVndShort(c.s.gmv), ...was(live, c.cid), pct(c.s.void, c.s.gmv), fmtNum(c.s.orders, 0), fmtVndShort(c.s.paid + c.s.due)
          ]} />}
        {live.view.sold.length === 0 && <p className="text-xs text-[var(--text-muted)]">Tháng này chưa có đơn từ buổi live.</p>}
      </Card>
      {lives.length > 0 && (
        <Card title="Kết quả live của từng creator">
          <PagedTable label="creator có live" cols={[{ h: "Creator", left: true }, { h: "Buổi live" }, { h: "Thời lượng" }, { h: "Hiển thị" }, { h: "Lượt nhấp" }, { h: "Buổi có đơn" }, { h: "GMV" }]}
            list={lives} id={(c) => c.who} cells={(c) => [<b>{c.who}</b>, fmtNum(c.lives, 0), hours(c.minutes), fmtNum(c.seen, 0), fmtNum(c.clicks, 0), fmtNum(c.sold, 0), fmtVndShort(c.gmv)]} />
        </Card>
      )}
    </div>
  );
};

const Orders: React.FC<{ book: AffBook; noun: string }> = ({ book, noun }) => {
  const [st, setSt] = useState<AffStatus | null>(null);
  const lines = book.lines!, stats = byStatus(lines);
  const list = lines.filter((l) => !st || l.st === st).sort((a, b) => b.d.localeCompare(a.d) || b.gmv - a.gmv);
  const seg = (on: boolean) => `text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`;
  return (
    <div className="space-y-4">
      <Card title="Đơn và hoa hồng theo trạng thái" note="Đơn huỷ hoặc trả hàng không phải trả hoa hồng. Phần chờ trả là số ước tính.">
        <Table cols={[{ h: "Trạng thái", left: true }, { h: "Đơn" }, { h: "GMV" }, { h: "Hoa hồng" }]} rows={stats.map((x) => ({ key: x.st, cells: [ST_NAME[x.st], fmtNum(x.orders, 0), fmtVndFull(x.gmv), x.st === "void" ? "—" : fmtVndFull(x.commission)] }))} />
      </Card>
      <Card title="Chi tiết" note={`Gộp theo ngày, ${noun}, sản phẩm. App không lưu mã đơn.`}>
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Lọc trạng thái">
          {[null, ...stats.map((x) => x.st)].map((x) => <button key={x ?? "all"} aria-pressed={st === x} onClick={() => setSt(x)} className={seg(st === x)}>{x ? ST_NAME[x] : "Tất cả"}</button>)}
        </div>
        <PagedTable key={st ?? "all"} label="chi tiết đơn" cols={[{ h: "Ngày", left: true }, { h: noun, left: true }, { h: "Sản phẩm", left: true }, { h: "Kênh", left: true }, { h: "Trạng thái", left: true }, { h: "Số lượng bán" }, { h: "GMV" }, { h: "Hoa hồng" }]}
          list={list} id={(l, i) => `${i}|${l.d}|${l.who}|${l.pid}`} cells={(l) => [dm(l.d), l.name || l.who, l.product, <span className="whitespace-nowrap"><Dot ch={l.ch} />{CH_NAME[l.ch]}</span>, ST_NAME[l.st], fmtNum(l.items, 0), fmtVndFull(l.gmv), l.st === "void" ? "—" : fmtVndFull(l.st === "settled" ? l.act : l.est)]} />
      </Card>
    </div>
  );
};

export const AffiliateBoard: React.FC<{ tab: AffiliateDataTab; platform: ReportPlatform; brandId: string; month: string; handles: string[]; onOpenDataRaw?: () => void; /** Mở tab đánh dấu creator của YFB. */ onOpenYfb?: () => void }> = ({ tab, platform, brandId, month, handles, onOpenDataRaw, onOpenYfb }) => {
  const key = `${platform}|${brandId}|${month}`, { creatorNoun: noun, missingHint, contents, rateHints } = profileOf(platform).affiliate;
  const own = [...new Set(handles)].sort().join("|");
  const [loaded, setLoaded] = useState<{ key: string; book: AffBook | null; prev: AffBook | null; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadAffBook(platform, brandId, month, own ? own.split("|") : []), loadAffBook(platform, brandId, shiftMonth(month, -1))])
      .then(([book, prev]) => alive && setLoaded({ key, book, prev, error: null }))
      .catch((e) => alive && setLoaded({ key, book: null, prev: null, error: errorMessage(e, "Không đọc được số liệu Affiliate") }));
    return () => { alive = false; };
  }, [platform, brandId, month, key, own]);
  const ready = loaded?.key === key ? loaded : null, whole = ready?.book ?? null;
  const full = !!whole && whole.to === monthEndIso(month);
  const before = useMemo(() => (whole ? comparable(ready!.prev, whole, full) : null), [ready, whole, full]);

  // Phần YFB book: đánh dấu theo (brand, sàn), dùng chung mọi tháng. null = DB chưa có chỗ lưu.
  const channel = `${platform}|${brandId}`;
  const [marksAt, setMarksAt] = useState<{ channel: string; marks: AffMark[] | null; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchYfbMarks(brandId, platform).then((marks) => alive && setMarksAt({ channel, marks, error: null }))
      .catch((e) => alive && setMarksAt({ channel, marks: null, error: errorMessage(e, "Không đọc được danh sách creator YFB") }));
    return () => { alive = false; };
  }, [brandId, platform, channel]);
  const at = marksAt?.channel === channel ? marksAt : null, marks = useMemo(() => at?.marks ?? [], [at]);
  const [picked, setSide] = useState<AffSide | null>(null);
  const any = marks.some((m) => m.yfb), side = any ? picked : null;
  const parts = useMemo(() => (whole && any ? { yfb: pickBook(whole, marks, "yfb"), rest: pickBook(whole, marks, "rest") } : null), [whole, marks, any]);
  const book = side && parts ? parts[side] : whole;
  const prev = useMemo(() => (before && side ? pickBook(before, marks, side) : before), [before, marks, side]);
  const save = async (add: AffMark[]) => {
    await saveYfbMarks(brandId, platform, add);
    setMarksAt((o) => (o?.channel === channel ? { ...o, marks: mergeMarks(o.marks ?? [], add) } : o));
  };

  if (!ready) return <p className="text-sm text-[var(--text-muted)]">Đang tải số liệu…</p>;
  if (ready.error) return <p className="text-sm text-[var(--danger)]">{ready.error}</p>;
  if (!book || !whole) return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-sm text-[var(--text-muted)] space-y-3">
      <p className="font-bold text-[var(--text)]">Chưa có số liệu Affiliate tháng {fmtMonth(month)}</p>
      <p>{missingHint}</p>
      {onOpenDataRaw && <button onClick={onOpenDataRaw} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-bold">Mở Dữ Liệu Gốc</button>}
    </div>
  );
  const seg = (on: boolean) => `text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`;
  const pm = +shiftMonth(month, -1).slice(5), otherFile = " Hai tháng khác loại file nên chưa so sánh được.", prevLabel = full ? `Tháng ${pm}` : `Tháng ${pm} cùng kỳ`;
  return (
    <div className="space-y-4">
      {at?.error && <p className="text-sm text-[var(--danger)]">{at.error}</p>}
      {at?.marks && tab !== "yfb" && (
        <div role="group" aria-label="Xem số của" className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap mr-1">Xem số của</span>
          {([[null, "Toàn shop", whole], ["yfb", "YFB campaign", parts?.yfb], ["rest", "Ngoài YFB", parts?.rest]] as const).map(([id, label, b]) => (b ? (
            <button key={label} aria-pressed={side === id} onClick={() => setSide(id)} className={seg(side === id)}>
              {label} <span className="tabular-nums">{fmtVndShort(b.sum.gmv)}{id && ` (${pct(b.sum.gmv, whole.sum.gmv)})`}</span>
            </button>
          ) : id === "yfb" && <button key={label} onClick={onOpenYfb} className={seg(false)}>{label}: chọn {noun}</button>))}
        </div>
      )}
      {side === "yfb" && tab !== "yfb" && book.sum.gmv === 0 && <p className="text-sm text-[var(--text)]">{noun} YFB chưa có đơn kỳ này.</p>}
      {!full && <p className="text-xs text-[var(--text-muted)]">Số từ {dm(book.from)} đến {dm(book.to)}.{!prev && ready.prev ? (!ready.prev.lines !== !book.lines ? otherFile : " Chưa so sánh được với tháng trước vì tháng này chưa hết.") : ""}</p>}
      {full && !prev && ready.prev && <p className="text-xs text-[var(--text-muted)]">{otherFile.trim()}</p>}
      {book.invalid && <p className="text-xs text-[var(--text-muted)]">Chưa cộng {fmtNum(book.invalid.orders, 0)} đơn Shopee ghi không hợp lệ ({fmtVndShort(book.invalid.gmv)}).</p>}
      {tab === "yfb" && at && !at.error && (at.marks
        ? <AffiliateYfbPicker key={key} book={whole} prev={ready.prev} marks={marks} noun={noun} byRate={rateHints} yfbGmv={parts?.yfb.sum.gmv ?? 0} onSave={save} />
        : <FeatureOffNote what={`tách ${noun} do YFB book`} />)}
      {tab === "overview" && parts && !side && <Compare whole={whole} yfb={parts.yfb} rest={parts.rest} prevLabel={prevLabel} noun={noun} was={before && { whole: before, yfb: pickBook(before, marks, "yfb"), rest: pickBook(before, marks, "rest") }} />}
      {tab === "overview" && <Overview book={book} prev={prev} prevLabel={prevLabel} noun={noun} />}
      {tab === "creators" && <Creators book={book} prev={prev} prevLabel={prevLabel} noun={noun} marks={side ? undefined : marks} />}
      {tab === "content" && book.lines && contents && <Contents book={book} prev={prev} prevLabel={prevLabel} brandId={brandId} types={contents} only={side ? (list) => pickContents(list, whole.lines ?? [], marks, side) : undefined} />}
      {tab === "orders" && book.lines && <Orders book={book} noun={noun} />}
      {tab === "orders" && !book.lines && <p className="text-sm text-[var(--text-muted)]">{missingHint}</p>}
    </div>
  );
};
