import React, { useEffect, useMemo, useState } from "react";
import { fetchOverlappingBatchRows } from "../../lib/dataraw/monthlyProductSlice";
import { byChannel, byContent, byDay, byProduct, byStatus, bookFromKol, bookFromOrders, clicksNoOrder, comparable, withTraffic, AFF_CHANNELS, readAffLines, type AffBook, type AffContent, type AffCreator } from "../../lib/affiliate/affiliateBook";
import type { AffChannel, AffStatus } from "../../lib/dataraw/affiliateOrders";
import { readCreatorList } from "../../lib/dataraw/creatorList";
import { cleanHandle, ownHandles } from "../../lib/orders/orderView";
import { eachDay } from "../../lib/dateUtils";
import { errorMessage } from "../../lib/errorMessage";
import { fmtDateVn, fmtFixed, fmtMonth, fmtNum, fmtVndFull, fmtVndShort } from "../../lib/format";
import { profileOf } from "../../lib/platforms/profiles";
import { monthEndIso } from "../../lib/refundStatus";
import type { ReportPlatform } from "../../lib/reportPlatform";
import { StatTile } from "../common/StatTile";

// Ba phần số liệu của màn Affiliate (27/12/2026): Tổng quan, Creator, Đơn và hoa hồng. Số từ file của sàn (lib/affiliate/affiliateBook.ts), ở đây chỉ vẽ.
// Shopee mới có file KOL (tổng tháng): không có ngày, kênh, trạng thái đơn ⇒ các phần cần thứ đó không hiện, không vẽ số 0.

export type AffiliateDataTab = "overview" | "creators" | "content" | "orders";

const CH_NAME: Record<AffChannel, string> = { video: "Video", live: "LIVE", card: "Trang trưng bày", external: "Quảng cáo ngoài TikTok", other: "Khác" };
const CH_COLOR: Record<AffChannel, string> = { video: "#199e70", live: "#3987e5", card: "#c98500", external: "#9a6fd8", other: "#8d93a3" };
const ST_NAME: Record<AffStatus, string> = { settled: "Đã trả hoa hồng", pending: "Chờ trả hoa hồng", unpaid: "Khách chưa thanh toán", void: "Hủy hoặc trả hàng", other: "Trạng thái khác" };

const pct = (a: number, b: number, d = 0) => (b > 0 ? `${fmtFixed((a / b) * 100, d)}%` : "—");
const shiftMonth = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number), d = new Date(Date.UTC(y, mo - 1 + k, 1)); return d.toISOString().slice(0, 7); };
const dm = (d: string) => fmtDateVn(d, false);

/** File Đơn hàng để nhận ra tài khoản của shop. Tài khoản không đổi theo tháng ⇒ tháng này chưa có file thì mượn file trong 3 tháng trước hoặc sau. */
async function ordersForOwn(brandId: string, month: string): Promise<Record<string, unknown>[]> {
  const near = async (a: number, b: number) => (await fetchOverlappingBatchRows(brandId, "tiktok_orders", `${shiftMonth(month, a)}-01`, monthEndIso(shiftMonth(month, b)))).rows;
  try { const now = await near(0, 0); return now.length ? now : await near(-3, 3); } catch { return []; }
}

/** Lượt xem, lượt nhấp của kỳ đang xem. Tài khoản shop nhận theo cùng luật với tab Đơn hàng của Analytics. */
async function addTraffic(book: AffBook, brandId: string, type: "transaction_analysis_creator_list", handles: string[]): Promise<AffBook> {
  const from = book.from, last = monthEndIso(from.slice(0, 7));
  const [r, orders] = await Promise.all([fetchOverlappingBatchRows(brandId, type, from, last), ordersForOwn(brandId, from.slice(0, 7))]);
  if (!r.hasAnyBatch || !r.rows.length) return book;
  const own = new Set([...handles, ...ownHandles(orders, handles)].map(cleanHandle));
  return withTraffic(book, readCreatorList(r.rows, own), r.periodEnd && r.periodEnd < last ? r.periodEnd : last);
}

async function loadBook(platform: ReportPlatform, brandId: string, month: string): Promise<AffBook | null> {
  const { source } = profileOf(platform).affiliate, from = `${month}-01`, last = monthEndIso(month);
  const r = await fetchOverlappingBatchRows(brandId, source, from, last);
  if (!r.hasAnyBatch || !r.rows.length) return null;
  const to = r.periodEnd && r.periodEnd < last ? r.periodEnd : last;
  return source === "shopee_kol" ? bookFromKol(r.rows, from, to) : bookFromOrders(readAffLines(r.rows), from, to);
}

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
        <StatTile frame="card" label={`GMV nhờ ${noun}`} value={fmtVndShort(sum.gmv)} hint={was((b) => fmtVndShort(b.sum.gmv))} title={lines ? "Gồm cả đơn sau đó hủy hoặc trả" : "Cột Doanh thu trong file KOL của Shopee"} />
        {lines && <StatTile frame="card" label="Hủy hoặc trả hàng" value={pct(sum.void, sum.gmv)} hint={was((b) => pct(b.sum.void, b.sum.gmv)) ?? fmtVndShort(sum.void)} title={`${fmtVndFull(sum.void)} trên ${fmtVndFull(sum.gmv)}`} />}
        {!lines && <StatTile frame="card" label="Lượt nhấp" value={fmtNum(book.creators.reduce((a, c) => a + (c.clicks ?? 0), 0), 0)} hint={was((b) => fmtNum(b.creators.reduce((a, c) => a + (c.clicks ?? 0), 0), 0))} />}
        <StatTile frame="card" label="Số đơn" value={fmtNum(sum.orders, 0)} hint={was((b) => fmtNum(b.sum.orders, 0))} />
        <StatTile frame="card" label={`${noun} có đơn`} value={fmtNum(sellers(book), 0)} hint={was((b) => fmtNum(sellers(b), 0))} />
        <StatTile frame="card" label={lines ? "Hoa hồng phải trả" : "Hoa hồng ước tính"} value={fmtVndShort(sum.paid + sum.due)} hint={`${pct(sum.paid + sum.due, sum.kept, 1)} ${lines ? "GMV không bị hủy" : "GMV"}`} title={lines ? "Đã trả cộng còn chờ, không tính đơn hủy" : undefined} />
      </div>
      {lines && <Card title="GMV mỗi ngày"><DayChart book={book} /></Card>}
      <div className={lines ? "grid lg:grid-cols-2 gap-4" : ""}>
        {lines && (
          <Card title="Khách mua từ đâu">
            <Table cols={[{ h: "Kênh", left: true }, { h: "GMV" }, { h: "Tỷ trọng" }, { h: "Hủy, trả" }, { h: "Đơn" }]}
              rows={byChannel(lines).sort((a, b) => b.s.gmv - a.s.gmv).map(({ ch, s }) => ({ key: ch, cells: [<><Dot ch={ch} />{CH_NAME[ch]}</>, fmtVndShort(s.gmv), pct(s.gmv, sum.gmv), pct(s.void, s.gmv), fmtNum(s.orders, 0)] }))} />
          </Card>
        )}
        <Card title={`${noun} bán nhiều nhất`} note={`3 ${noun} đầu chiếm ${pct(top3, sum.gmv)} GMV.`}>
          <Table cols={[{ h: noun, left: true }, { h: "GMV" }, { h: "Tỷ trọng" }, { h: "Đơn" }]} rows={book.creators.filter((c) => c.gmv > 0).slice(0, 5).map((c) => ({ key: c.who + (c.account ?? ""), cells: [c.who, fmtVndShort(c.gmv), pct(c.gmv, sum.gmv), fmtNum(c.orders, 0)] }))} />
        </Card>
      </div>
      {lines && (
        <Card title="Sản phẩm creator bán được" note="Mỗi dòng là một sản phẩm trên shop, gộp mọi phân loại.">
          <Table cols={[{ h: "Sản phẩm", left: true }, { h: "GMV" }, { h: "Hủy, trả" }, { h: "Số món" }]} rows={byProduct(lines).slice(0, 10).map((p) => ({ key: p.pid, cells: [p.name, fmtVndShort(p.s.gmv), pct(p.s.void, p.s.gmv), fmtNum(p.s.items, 0)] }))} />
        </Card>
      )}
    </div>
  );
};

const Creators: React.FC<{ book: AffBook; prev: AffBook | null; prevLabel: string; noun: string }> = ({ book, prev, prevLabel, noun }) => {
  const [q, setQ] = useState("");
  const id = (c: AffCreator) => c.account ?? c.who, old = new Map((prev?.creators ?? []).map((c) => [id(c), c]));
  const orders = !!book.lines, traffic = !orders || !!book.trafficTo, find = q.trim().toLowerCase();
  // File creator có cả trăm người chưa bán được gì: chỉ hiện khi tìm đúng tên, người đáng chú ý nằm ở bảng nhấp mà chưa ra đơn.
  const list = book.creators.filter((c) => (find ? `${c.who} ${c.account ?? ""}`.toLowerCase().includes(find) : !book.trafficTo || c.orders > 0 || c.gmv > 0));
  const idle = orders ? clicksNoOrder(book) : [], extra = book.creators.filter((c) => (c.unmatched?.gmv ?? 0) > 0);
  const gone = prev ? prev.creators.filter((c) => c.gmv > 0 && !book.creators.some((x) => id(x) === id(c) && x.gmv > 0)) : [];
  const cols: Col[] = [{ h: noun, left: true }, ...(orders ? [{ h: "Kênh chính", left: true }] : []), { h: "GMV" }, ...(prev ? [{ h: prevLabel }] : []), ...(orders ? [{ h: "Hủy, trả" }] : []), ...(book.trafficTo ? [{ h: "Lượt xem video" }] : []), ...(traffic ? [{ h: "Lượt nhấp" }] : []), { h: "Đơn" }, ...(orders ? [] : [{ h: "Khách mới" }]), { h: "Hoa hồng" }, { h: "% hoa hồng" }];
  return (
    <div className="space-y-4">
      <Card title={`${fmtNum(book.creators.length, 0)} ${noun}, ${fmtNum(book.creators.filter((c) => c.orders > 0).length, 0)} có đơn`}>
        {orders && !book.trafficTo && <p className="text-xs text-[var(--text-muted)]">Chưa có file Creator affiliate nên thiếu lượt xem, lượt nhấp.</p>}
        {book.trafficTo && book.trafficTo !== book.to && <p className="text-xs text-[var(--text-muted)]">Lượt xem, lượt nhấp tính đến {dm(book.trafficTo)}.</p>}
        {extra.length > 0 && <p className="text-xs text-[var(--text-muted)]">File Creator có thêm {extra.map((c) => `${c.who} ${fmtVndShort(c.unmatched!.gmv)}`).join(", ")}, file đơn không có nên chưa cộng.</p>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Tìm ${noun}`} aria-label={`Tìm ${noun}`} className="w-full sm:w-64 min-h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-sm text-[var(--text)]" />
        <Table cols={cols} rows={list.map((c) => ({
          key: id(c), cells: [
            <><b>{c.who}</b>{c.account && <span className="text-[var(--text-muted)]"> {c.account}</span>}</>,
            ...(orders ? [c.main ? <><Dot ch={c.main} />{CH_NAME[c.main]}</> : "—"] : []),
            fmtVndShort(c.gmv),
            ...(prev ? [old.has(id(c)) ? fmtVndShort(old.get(id(c))!.gmv) : "—"] : []),
            ...(orders ? [pct(c.void, c.gmv)] : []),
            ...(book.trafficTo ? [c.views === undefined ? "—" : fmtNum(c.views, 0)] : []),
            ...(traffic ? [c.clicks === undefined ? "—" : fmtNum(c.clicks, 0)] : []),
            fmtNum(c.orders, 0),
            ...(orders ? [] : [fmtNum(c.newBuyers, 0)]),
            fmtVndShort(c.paid + c.due), pct(c.paid + c.due, c.kept, 1)
          ]
        }))} />
        {list.length === 0 && <p className="text-xs text-[var(--text-muted)]">Không có {noun} nào khớp.</p>}
      </Card>
      {idle.length > 0 && (
        <Card title={`${fmtNum(idle.length, 0)} ${noun} có khách nhấp mà chưa ra đơn`}>
          <Table cols={[{ h: noun, left: true }, { h: "Lượt nhấp" }, { h: "Lượt xem video" }, { h: "Video mới" }, { h: "Buổi LIVE" }]} rows={idle.slice(0, 10).map((c) => ({ key: id(c), cells: [c.who, fmtNum(c.clicks, 0), fmtNum(c.views, 0), fmtNum(c.videos, 0), fmtNum(c.lives, 0)] }))} />
        </Card>
      )}
      {gone.length > 0 && (
        <Card title={`${fmtNum(gone.length, 0)} ${noun} có đơn ở ${prevLabel}, kỳ này chưa có`}>
          <Table cols={[{ h: noun, left: true }, { h: `GMV ${prevLabel}` }, { h: "Đơn" }]} rows={gone.slice(0, 10).map((c) => ({ key: id(c), cells: [c.who, fmtVndShort(c.gmv), fmtNum(c.orders, 0)] }))} />
        </Card>
      )}
    </div>
  );
};

const VideoLink: React.FC<{ c: AffContent }> = ({ c }) => (
  <a href={`https://www.tiktok.com/@${encodeURIComponent(c.who)}/video/${encodeURIComponent(c.cid)}`} target="_blank" rel="noopener noreferrer" className="font-bold text-[var(--accent-text)] hover:underline">{c.who}</a>
);

/** Video, buổi live nào ra đơn. Số từ file đơn, nên chỉ có nội dung đã bán được; số đã đăng lấy từ file creator. */
const Contents: React.FC<{ book: AffBook; prev: AffBook | null; prevLabel: string }> = ({ book, prev, prevLabel }) => {
  const posted = (k: "videos" | "lives") => (book.trafficTo ? book.creators.reduce((a, c) => a + (c[k] ?? 0), 0) : null);
  const parts = (["video", "live"] as const).map((ch) => ({ ch, list: byContent(book.lines!, ch), old: new Map((prev ? byContent(prev.lines ?? [], ch) : []).map((c) => [c.cid, c.s.gmv])), posted: posted(ch === "video" ? "videos" : "lives") }));
  const unit = { video: "video", live: "buổi live" }, sum = (l: AffContent[]) => l.reduce((a, c) => a + c.s.gmv, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {parts.flatMap(({ ch, list, posted: n }) => [
          <StatTile key={ch} frame="card" label={ch === "video" ? "Video ra đơn" : "Buổi live ra đơn"} value={fmtNum(list.length, 0)} hint={n === null ? undefined : `Đăng trong tháng: ${fmtNum(n, 0)}`} title={n === null || ch === "live" ? undefined : "Video ra đơn có thể đã đăng từ tháng trước"} />,
          <StatTile key={`${ch}-gmv`} frame="card" label={`GMV từ ${unit[ch]}`} value={fmtVndShort(sum(list))} hint={`${pct(sum(list), book.sum.gmv)} GMV affiliate`} />
        ])}
      </div>
      {parts.map(({ ch, list, old }) => ({ ch, list, old, both: list.some((c) => old.has(c.cid)) })).map(({ ch, list, old, both }) => list.length > 0 && (
        <Card key={ch} title={ch === "video" ? "Từng video" : "Từng buổi live"} note={ch === "video" ? "Bấm tên để mở video trên TikTok." : undefined}>
          <Table cols={[{ h: "Creator", left: true }, { h: "Sản phẩm", left: true }, { h: "Ngày có đơn" }, { h: "GMV" }, ...(both ? [{ h: prevLabel }] : []), { h: "Hủy, trả" }, { h: "Đơn" }, { h: "Hoa hồng" }]}
            rows={list.slice(0, 50).map((c) => ({ key: c.cid, cells: [
              ch === "video" ? <VideoLink c={c} /> : <b>{c.who}</b>,
              <>{c.products[0]}{c.products.length > 1 && <span className="text-[var(--text-muted)]"> và {c.products.length - 1} sản phẩm khác</span>}</>,
              c.first === c.last ? dm(c.first) : `${dm(c.first)} – ${dm(c.last)}`,
              fmtVndShort(c.s.gmv), ...(both ? [old.has(c.cid) ? fmtVndShort(old.get(c.cid)!) : "—"] : []), pct(c.s.void, c.s.gmv), fmtNum(c.s.orders, 0), fmtVndShort(c.s.paid + c.s.due)
            ] }))} />
          {list.length > 50 && <p className="text-xs text-[var(--text-muted)]">Đang hiện 50 trong {fmtNum(list.length, 0)} {unit[ch]}.</p>}
        </Card>
      ))}
      {parts.every((p) => !p.list.length) && <p className="text-sm text-[var(--text-muted)]">Tháng này chưa có đơn từ video hay buổi live.</p>}
    </div>
  );
};

const Orders: React.FC<{ book: AffBook }> = ({ book }) => {
  const [st, setSt] = useState<AffStatus | null>(null);
  const lines = book.lines!, stats = byStatus(lines);
  const list = lines.filter((l) => !st || l.st === st).sort((a, b) => b.d.localeCompare(a.d) || b.gmv - a.gmv);
  const seg = (on: boolean) => `text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`;
  return (
    <div className="space-y-4">
      <Card title="Đơn và hoa hồng theo trạng thái" note="Đơn hủy hoặc trả hàng không phải trả hoa hồng. Phần chờ trả là số ước tính của TikTok.">
        <Table cols={[{ h: "Trạng thái", left: true }, { h: "Đơn" }, { h: "GMV" }, { h: "Hoa hồng" }]} rows={stats.map((x) => ({ key: x.st, cells: [ST_NAME[x.st], fmtNum(x.orders, 0), fmtVndFull(x.gmv), x.st === "void" ? "—" : fmtVndFull(x.commission)] }))} />
      </Card>
      <Card title="Chi tiết" note="Gộp theo ngày, creator, sản phẩm và nội dung. App không lưu mã đơn.">
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Lọc trạng thái">
          {[null, ...stats.map((x) => x.st)].map((x) => <button key={x ?? "all"} aria-pressed={st === x} onClick={() => setSt(x)} className={seg(st === x)}>{x ? ST_NAME[x] : "Tất cả"}</button>)}
        </div>
        <Table cols={[{ h: "Ngày", left: true }, { h: "Creator", left: true }, { h: "Sản phẩm", left: true }, { h: "Kênh", left: true }, { h: "Trạng thái", left: true }, { h: "Số món" }, { h: "GMV" }, { h: "Hoa hồng" }]}
          rows={list.slice(0, 300).map((l, i) => ({ key: `${i}`, cells: [dm(l.d), l.who, l.product, <span className="whitespace-nowrap"><Dot ch={l.ch} />{CH_NAME[l.ch]}</span>, ST_NAME[l.st], fmtNum(l.items, 0), fmtVndFull(l.gmv), l.st === "void" ? "—" : fmtVndFull(l.st === "settled" ? l.act : l.est)] }))} />
        {list.length > 300 && <p className="text-xs text-[var(--text-muted)]">Đang hiện 300 dòng mới nhất trong {fmtNum(list.length, 0)} dòng.</p>}
      </Card>
    </div>
  );
};

export const AffiliateBoard: React.FC<{ tab: AffiliateDataTab; platform: ReportPlatform; brandId: string; month: string; handles: string[]; onOpenDataRaw?: () => void }> = ({ tab, platform, brandId, month, handles, onOpenDataRaw }) => {
  const key = `${platform}|${brandId}|${month}`, { creatorNoun: noun, missingHint, traffic } = profileOf(platform).affiliate;
  const own = [...new Set(handles)].sort().join("|");
  const [loaded, setLoaded] = useState<{ key: string; book: AffBook | null; prev: AffBook | null; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadBook(platform, brandId, month).then((b) => (b && traffic ? addTraffic(b, brandId, traffic, own ? own.split("|") : []) : b)), loadBook(platform, brandId, shiftMonth(month, -1))])
      .then(([book, prev]) => alive && setLoaded({ key, book, prev, error: null }))
      .catch((e) => alive && setLoaded({ key, book: null, prev: null, error: errorMessage(e, "Không đọc được số liệu Affiliate") }));
    return () => { alive = false; };
  }, [platform, brandId, month, key, own, traffic]);
  const ready = loaded?.key === key ? loaded : null, book = ready?.book ?? null;
  const full = !!book && book.to === monthEndIso(month);
  const prev = useMemo(() => (book ? comparable(ready!.prev, book, full) : null), [ready, book, full]);

  if (!ready) return <p className="text-sm text-[var(--text-muted)]">Đang tải số liệu…</p>;
  if (ready.error) return <p className="text-sm text-[var(--danger)]">{ready.error}</p>;
  if (!book) return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-sm text-[var(--text-muted)] space-y-3">
      <p className="font-bold text-[var(--text)]">Chưa có số Affiliate tháng {fmtMonth(month)}</p>
      <p>{missingHint}</p>
      {onOpenDataRaw && <button onClick={onOpenDataRaw} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-bold">Mở Dữ Liệu Gốc</button>}
    </div>
  );
  const pm = +shiftMonth(month, -1).slice(5), prevLabel = full ? `Tháng ${pm}` : `Tháng ${pm} cùng kỳ`;
  return (
    <div className="space-y-4">
      {!full && <p className="text-xs text-[var(--text-muted)]">Số từ {dm(book.from)} đến {dm(book.to)}.{!prev && ready.prev ? " Chưa so được với tháng trước vì tháng này chưa hết." : ""}</p>}
      {tab === "overview" && <Overview book={book} prev={prev} prevLabel={prevLabel} noun={noun} />}
      {tab === "creators" && <Creators book={book} prev={prev} prevLabel={prevLabel} noun={noun} />}
      {tab === "content" && book.lines && <Contents book={book} prev={prev} prevLabel={prevLabel} />}
      {tab === "orders" && book.lines && <Orders book={book} />}
    </div>
  );
};
