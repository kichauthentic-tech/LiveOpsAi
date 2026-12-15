// "Ca sau đẩy gì" (15/12, bản chạy thử): chọn file sản phẩm của một hay nhiều phiên cùng kênh ⇒ bốn nhóm việc cần làm.
// File chỉ đọc trong trình duyệt, không lưu, không gửi đi đâu; đóng bảng là mất.
import React, { useState } from "react";
import { PackageSearch, X } from "lucide-react";
import { fmtNum, fmtVndShort } from "../../lib/format";
import { parseProductFileName, parseProductTable, readProducts, ENOUGH_ORDERS, type ProductPick, type ProductReading, type SessionProducts } from "../../lib/liveReading/productReading";

async function readFile(file: File): Promise<SessionProducts> {
  const named = parseProductFileName(file.name);
  if (!named) throw new Error(`"${file.name}" không phải file sản phẩm của phiên (tên dạng kênh_mã phiên_product.xlsx).`);
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const table = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  return { ...named, rows: parseProductTable(table) };
}

const pct = (v: number) => `${fmtNum(v * 100, 2)}%`;
const facts = (p: ProductPick) => `${fmtNum(p.orders, 0)} đơn · ${fmtNum(p.impressions, 0)} lượt hiển thị · CTR ${pct(p.impressions ? p.clicks / p.impressions : 0)} · CTOR ${pct(p.clicks ? p.orders / p.clicks : 0)}`;

const GROUPS: { key: "more" | "keep" | "less" | "stock"; title: string; rule: string; tone: string; note: (p: ProductPick) => string }[] = [
  { key: "more", title: "Đẩy thêm", rule: "Bấm thành đơn cao hơn hẳn mức chung mà chưa được hiển thị nhiều", tone: "text-emerald-400", note: facts },
  { key: "keep", title: "Giữ đẩy", rule: "Đem về GMV nhiều nhất", tone: "text-[var(--accent-text)]", note: (p) => `GMV ${fmtVndShort(p.gmv)} · ${facts(p)}` },
  { key: "less", title: "Giảm thời lượng", rule: "Hiển thị nhiều nhưng ra đơn chưa tới một nửa mức chung. Bớt ghim và xem lại vị trí trong giỏ", tone: "text-amber-400", note: (p) => `${p.weak === "click" ? "Ít người bấm" : "Có bấm, ít mua"} · ${facts(p)}` },
  { key: "stock", title: "Canh tồn", rule: "Tồn lúc tải file, tính chung mọi size", tone: "text-rose-400", note: (p) => `${p.gift ? "Quà tặng · " : ""}Còn ${fmtNum(p.stock ?? 0, 0)}, ${p.sessionsLeft ? `đủ khoảng ${p.sessionsLeft} phiên` : "không đủ một phiên"} theo mức bán đã chọn` }
];

export const ProductReadingPanel: React.FC<{ open: boolean; onClose: () => void; onRead?: (r: ProductReading) => void }> = ({ open, onClose, onRead }) => {
  const [reading, setReading] = useState<ProductReading | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const pick = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setError("");
    try {
      const next = readProducts(await Promise.all(files.map(readFile)));
      setReading(next);
      onRead?.(next);
    } catch (e) {
      setReading(null);
      setError(e instanceof Error ? e.message : "Không đọc được file.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Ca sau đẩy gì">
      <button type="button" aria-label="Đóng" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-xl h-full bg-[var(--surface)] border-l border-[var(--border)] flex flex-col">
        <div className="flex items-start justify-between gap-2 p-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-black text-[var(--text)] flex items-center gap-2"><PackageSearch className="w-4 h-4 text-[var(--accent-text)]" />Ca sau đẩy gì</h3>
            <p className="text-xs text-[var(--text-faint)]">Bản chạy thử · file chỉ đọc trên máy này, không lưu.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] min-h-[32px]" aria-label="Đóng"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="block space-y-1.5">
            <span className="block text-xs text-[var(--text-muted)]">File sản phẩm tải ở màn hình phiên LIVE trên Partner Center. Chọn được nhiều phiên của cùng một kênh.</span>
            <input type="file" multiple accept=".xlsx" onChange={(e) => pick([...(e.target.files ?? [])])} className="block w-full text-sm text-[var(--text-muted)] file:mr-3 file:rounded-lg file:border file:border-[var(--accent)] file:bg-transparent file:px-3 file:py-2 file:font-bold file:text-[var(--accent-text)]" />
          </label>
          {busy && <p className="text-sm text-[var(--text-faint)]">Đang đọc file…</p>}
          {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
          {reading && !busy && (
            <>
              <p className="text-sm text-[var(--text)]">
                <b>{reading.account}</b> · {reading.sessions} phiên · {fmtNum(reading.products, 0)} sản phẩm · {fmtNum(reading.orders, 0)} đơn · CTR {pct(reading.ctr)} · CTOR {pct(reading.ctor)}
                {reading.gifts > 0 && <span className="text-[var(--text-faint)]"> · không tính {reading.gifts} hàng tặng</span>}
                {reading.sessions === 1 && <span className="text-amber-400"> · mới một phiên, coi là gợi ý</span>}
              </p>
              {!reading.enough && (
                <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-[var(--text)]">
                  Dưới {ENOUGH_ORDERS} đơn, chưa đủ để kết luận theo từng sản phẩm. Chọn thêm file các phiên khác của kênh này.
                </p>
              )}
              {GROUPS.map((g) => (
                <section key={g.key} className="space-y-1.5">
                  <h4 className={`text-sm font-black ${g.tone}`}>{g.title}</h4>
                  <p className="text-xs text-[var(--text-faint)]">{g.rule}</p>
                  {reading[g.key].length === 0 && <p className="text-xs text-[var(--text-muted)]">Không có sản phẩm nào.</p>}
                  <ul className="space-y-1.5">
                    {reading[g.key].map((p) => (
                      <li key={p.id} className="rounded-xl border border-[var(--border)] px-3 py-2">
                        <div className="text-sm font-bold text-[var(--text)] line-clamp-2">{p.name}</div>
                        <div className="text-xs text-[var(--text-muted)]">{g.note(p)}</div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
