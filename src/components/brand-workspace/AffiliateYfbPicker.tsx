import React, { useMemo, useRef, useState } from "react";
import type { AffBook, AffContent } from "../../lib/affiliate/affiliateBook";
import { byContent } from "../../lib/affiliate/affiliateBook";
import { creatorKey, scanNames, suggestYfb, type AffMark } from "../../lib/affiliate/yfbMarks";
import { errorMessage } from "../../lib/errorMessage";
import { Pager, usePaged } from "../common/Pager";
import { StatTile } from "../common/StatTile";
import { fmtDateVn, fmtFixed, fmtNum, fmtVndShort } from "../../lib/format";

// Chỗ đánh dấu creator nào do YFB book (28/12/2026). Danh sách booking của team mỗi nơi một kiểu nên không đòi mẫu nào: dán chữ gì cũng được,
// app dò tài khoản trong đó; hoặc tick thẳng trên creator đang có đơn. Đánh dấu một lần, mọi tháng dùng chung.

const btn = "px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-xs font-bold disabled:opacity-50";
const main = "px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-50";
const card = "rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 min-w-0";
const countText = (own: AffContent[]) => { const v = own.filter((c) => c.ch === "video").length, l = own.length - v; return [v && `${fmtNum(v, 0)} video`, l && `${fmtNum(l, 0)} live`].filter(Boolean).join(", "); };

/** Mọi ô chữ của một file Excel, CSV hoặc văn bản, để dò tên như chữ dán vào. */
async function fileText(f: File): Promise<string> {
  if (/\.(txt|md)$/i.test(f.name)) return f.text();
  const XLSX = await import("xlsx"), wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map((n) => (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" }) as unknown[][]).map((r) => r.join(" \t ")).join("\n")).join("\n");
}

export interface YfbPickerProps { book: AffBook; prev: AffBook | null; marks: AffMark[]; noun: string; byRate: boolean; /** GMV của phần đã đánh dấu, để thấy số đổi ngay khi chọn. */ yfbGmv: number; onSave: (add: AffMark[]) => Promise<void> }

export const AffiliateYfbPicker: React.FC<YfbPickerProps> = ({ book, prev, marks, noun, byRate, yfbGmv, onSave }) => {
  const [text, setText] = useState(""), [off, setOff] = useState<Set<string>>(new Set()), [maybeOn, setMaybeOn] = useState<Set<string>>(new Set()), [withFresh, setWithFresh] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [open, setOpen] = useState<string | null>(null), [q, setQ] = useState(""), [onlyYfb, setOnlyYfb] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const marked = useMemo(() => new Map(marks.filter((m) => m.kind === "creator").map((m) => [m.key, m])), [marks]);
  const videos = useMemo(() => new Map(marks.filter((m) => m.kind === "content").map((m) => [m.key, m.yfb])), [marks]);
  const all = useMemo(() => { const m = new Map((prev?.creators ?? []).map((c) => [creatorKey(c), c])); for (const c of book.creators) m.set(creatorKey(c), c); return [...m.values()]; }, [book, prev]);
  const name = useMemo(() => new Map(all.map((c) => [creatorKey(c), c.who])), [all]), gmv = useMemo(() => new Map(book.creators.map((c) => [creatorKey(c), c.gmv])), [book]);
  const scan = useMemo(() => (text.trim() ? scanNames(text, all) : null), [text, all]);
  const hints = useMemo(() => suggestYfb(book.lines ?? [], marks, byRate), [book, marks, byRate]);
  const contents = useMemo(() => { const m = new Map<string, AffContent[]>(); for (const c of book.lines ? [...byContent(book.lines, "video"), ...byContent(book.lines, "live")] : []) m.set(creatorKey(c), [...(m.get(creatorKey(c)) ?? []), c]); return m; }, [book]);

  const save = async (add: AffMark[], done?: () => void) => {
    setBusy(true); setError(null);
    try { await onSave(add); done?.(); } catch (e) { setError(errorMessage(e, "Không lưu được")); } finally { setBusy(false); }
  };
  const creator = (key: string, yfb: boolean): AffMark => ({ kind: "creator", key, yfb, ...(marked.get(key)?.from ? { from: marked.get(key)!.from } : {}) });
  const flip = (s: Set<string>, k: string) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const chosen = scan ? [...scan.exact.filter((k) => !off.has(k)), ...scan.maybe.filter((k) => maybeOn.has(k)), ...(withFresh ? scan.fresh : [])] : [];
  const pick = (k: string, on: boolean, toggle: () => void) => (
    <label key={k} className="inline-flex items-center gap-1.5 text-xs text-[var(--text)] mr-4 min-h-6">
      <input type="checkbox" checked={on} onChange={toggle} />{name.get(k) ?? k}{(gmv.get(k) ?? 0) > 0 && <span className="text-[var(--text-muted)] tabular-nums">{fmtVndShort(gmv.get(k)!)}</span>}
    </label>
  );
  const sellers = book.creators.filter((c) => c.orders > 0 || c.gmv > 0), find = q.trim().toLowerCase();
  // Xếp theo GMV, không đưa người đã chọn lên đầu: chọn một người ở trang 3 mà dòng đó nhảy về trang 1 thì mất chỗ đang làm.
  const mine = sellers.filter((c) => marked.get(creatorKey(c))?.yfb);
  const list = (onlyYfb ? mine : sellers).filter((c) => (find ? `${c.who} ${c.account ?? ""}`.toLowerCase().includes(find) : true)).sort((a, b) => b.gmv - a.gmv);
  const has = new Set(sellers.map(creatorKey)), waiting = [...marked.values()].filter((m) => m.yfb && !has.has(m.key)).map((m) => m.key);

  const paged = usePaged(list, 10, `${find}|${onlyYfb}`), wait = usePaged(waiting, 20), clips = usePaged(open ? contents.get(open) ?? [] : [], 10, open ?? "");

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-4 items-start">
      <div className="space-y-4 min-w-0 lg:order-2">
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        <StatTile frame="card" label="GMV do YFB book" value={fmtVndShort(yfbGmv)} hint={`${book.sum.gmv > 0 ? fmtFixed((yfbGmv / book.sum.gmv) * 100, 0) : 0}% GMV affiliate`} />
        {hints.length > 0 && (
          <div className={card}>
            <p className="text-sm font-bold text-[var(--text)]">Có thể là {noun} của YFB</p>
            {hints.map((h) => (
              <div key={h.key} className="space-y-1.5 text-xs text-[var(--text)]">
                <p className="flex justify-between gap-3"><b className="truncate">{name.get(h.key) ?? h.key}</b><span className="tabular-nums">{fmtVndShort(h.gmv)}</span></p>
                <p className="text-[var(--text-muted)]">{h.target ? "Thuộc chiến dịch mời riêng" : `Hoa hồng khoảng ${fmtNum(h.rate, 1)}%, đa số ${noun} nhận ${fmtNum(h.common, 1)}% cho cùng sản phẩm`}</p>
                <div className="flex gap-2">
                  <button className={main} disabled={busy} onClick={() => void save([creator(h.key, true)])}>Của YFB</button>
                  <button className={btn} disabled={busy} onClick={() => void save([creator(h.key, false)])}>Không phải</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className={card}>
          <label className="block text-sm font-bold text-[var(--text)]" htmlFor="yfb-paste">Dán danh sách booking</label>
          <textarea id="yfb-paste" value={text} onChange={(e) => { setText(e.target.value); setOff(new Set()); setMaybeOn(new Set()); }} rows={3} placeholder="Bảng, tin nhắn, link TikTok… kiểu nào cũng được"
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--text)]" />
          <input ref={file} type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" aria-label="File danh sách booking" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (f) { setError(null); fileText(f).then((t) => { setText(t); setOff(new Set()); setMaybeOn(new Set()); }).catch((x) => setError(errorMessage(x, "Không đọc được file này"))); }
          }} />
          {!scan && <button className={btn} onClick={() => file.current?.click()}>Hoặc chọn file Excel, CSV</button>}
          {scan && (
            <div className="space-y-2">
              {scan.exact.length > 0 && <div><p className="text-xs text-[var(--text-muted)]">Tìm thấy {fmtNum(scan.exact.length, 0)} {noun} app đã biết:</p>{scan.exact.map((k) => pick(k, !off.has(k), () => setOff(flip(off, k))))}</div>}
              {scan.maybe.length > 0 && <div><p className="text-xs text-[var(--text-muted)]">Chỉ trùng tên hiển thị, chọn nếu đúng người:</p>{scan.maybe.map((k) => pick(k, maybeOn.has(k), () => setMaybeOn(flip(maybeOn, k))))}</div>}
              {scan.fresh.length > 0 && (
                <label className="flex items-start gap-1.5 text-xs text-[var(--text)]">
                  <input type="checkbox" className="mt-0.5" checked={withFresh} onChange={(e) => setWithFresh(e.target.checked)} />
                  <span>Đánh dấu cả {fmtNum(scan.fresh.length, 0)} tài khoản chưa có đơn, sau này có đơn thì tự tính cho YFB. Chỉ chọn khi đã book thật: {scan.fresh.slice(0, 8).join(", ")}{scan.fresh.length > 8 ? "…" : ""}</span>
                </label>
              )}
              {!scan.exact.length && !scan.maybe.length && !scan.fresh.length && <p className="text-xs text-[var(--text-muted)]">Không thấy tài khoản nào khớp. Tên thật hoặc biệt danh thì app không nhận ra, hãy chọn ở danh sách bên dưới.</p>}
              <div className="flex gap-2">
                <button className={main} disabled={busy || !chosen.length} onClick={() => void save(chosen.map((k) => creator(k, true)), () => setText(""))}>Đánh dấu {fmtNum(chosen.length, 0)} {noun} của YFB</button>
                <button className={btn} disabled={busy} onClick={() => setText("")}>Xoá chữ đã dán</button>
              </div>
            </div>
          )}
        </div>
      </div>
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--text)]">{fmtNum(sellers.length, 0)} {noun} có đơn kỳ này</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">Chọn người do YFB book. Đánh dấu một lần, mọi tháng dùng chung. Report Tháng chỉ ghi tổng của phần này, không ghi tên.</p>
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Tìm ${noun}`} aria-label={`Tìm ${noun} để đánh dấu`} className="w-full sm:w-56 min-h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-sm text-[var(--text)]" />
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Lọc danh sách">
          {([[false, "Tất cả", sellers.length], [true, "Của YFB", mine.length]] as const).map(([on, label, n]) => <button key={label} aria-pressed={onlyYfb === on} onClick={() => setOnlyYfb(on)} className={`text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${onlyYfb === on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`}>{label} <span className="tabular-nums">{fmtNum(n, 0)}</span></button>)}
        </div>
        <div className="divide-y divide-[var(--border-muted)]">
          {paged.rows.map((c) => {
            const k = creatorKey(c), m = marked.get(k), own = contents.get(k) ?? [];
            return (
              <div key={k} className="py-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="inline-flex items-center gap-2 min-w-48 flex-1 text-[var(--text)] min-h-6">
                    <input type="checkbox" checked={!!m?.yfb} disabled={busy} onChange={() => void save([creator(k, !m?.yfb)])} /><b>{c.who}</b>{c.account && <span className="text-[var(--text-muted)]">{c.account}</span>}
                  </label>
                  {m?.yfb && book.lines && (
                    <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">Tính đơn từ
                      <input type="date" key={m.from ?? ""} defaultValue={m.from ?? ""} min="2020-01-01" onBlur={(e) => {
                        // Lưu khi rời ô: đang gõ năm thì trình duyệt đã báo những ngày như 0002-12-10.
                        const v = e.target.value;
                        if (v !== (m.from ?? "") && (!v || v >= "2020-01-01")) void save([{ kind: "creator", key: k, yfb: true, ...(v ? { from: v } : {}) }]);
                      }} className="bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-1.5 py-0.5 text-xs text-[var(--text)]" />
                    </label>
                  )}
                  {own.length > 0 && <button className="text-[var(--accent-text)] font-bold hover:underline" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{countText(own)}</button>}
                  <span className="tabular-nums text-[var(--text)] w-20 ml-auto text-right">{fmtVndShort(c.gmv)}</span>
                </div>
                {open === k && (
                  <div className="pl-6 pt-1 space-y-1">
                    {clips.rows.map((v) => {
                      const on = videos.get(v.cid) ?? !!m?.yfb;
                      return (
                        <label key={v.cid} className="flex items-center gap-2 text-[var(--text)] min-h-6">
                          <input type="checkbox" checked={on} disabled={busy} onChange={() => void save([{ kind: "content", key: v.cid, yfb: !on }])} />
                          <span className="flex-1 min-w-0 truncate">{v.ch === "video" ? "Video" : "Live"} {fmtDateVn(v.first, false)}: {v.products[0]}{v.products.length > 1 ? ` và ${v.products.length - 1} sản phẩm khác` : ""}</span>
                          <span className="tabular-nums w-20 text-right">{fmtVndShort(v.s.gmv)}</span>
                        </label>
                      );
                    })}
                    <Pager of={clips} label={`video, live của ${c.who}`} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <Pager of={paged} label={noun} />
        {list.length === 0 && <p className="text-xs text-[var(--text-muted)]">Không có {noun} nào khớp.</p>}
        {waiting.length > 0 && (
          <details className="text-xs text-[var(--text-muted)]">
            <summary className="cursor-pointer">{fmtNum(waiting.length, 0)} {noun} của YFB chưa có đơn kỳ này</summary>
            <div className="pt-1 space-y-1">{wait.rows.map((k) => <label key={k} className="inline-flex items-center gap-1.5 mr-4 min-h-6 text-[var(--text)]"><input type="checkbox" checked disabled={busy} onChange={() => void save([creator(k, false)])} />{name.get(k) ?? k}</label>)}<Pager of={wait} label={`${noun} chưa có đơn`} /></div>
          </details>
        )}
      </section>
    </div>
  );
};
