import React, { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, GanttChartSquare, Trash2, Upload } from "lucide-react";
import { PageHeader } from "../common/PageHeader";
import type { UserRole } from "../../types";
import type { SkuPlatform } from "../../lib/sku/skuHistory";
import { deleteBrandGanttFile, fetchBrandGanttFiles, monthFromGanttHtml, saveBrandGanttFile, type BrandGanttFile } from "../../lib/db/brandGanttFiles";
import { errorMessage } from "../../lib/errorMessage";
import { useConfirm } from "../../hooks/useConfirm";
import { BrandPricePlan } from "./BrandPricePlan";

interface Props {
  brandId: string;
  currentRole: UserRole;
  platformScope?: SkuPlatform | null;
}

type View = "gantt" | "price";
const VIEWS: { id: View; label: string }[] = [
  { id: "gantt", label: "Sơ đồ Gantt" },
  { id: "price", label: "Giá so với thực tế" }
];

const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;

export function prefetchBrandScheme(): void {
  /* không nạp trước */
}

export const BrandScheme: React.FC<Props> = ({ brandId, currentRole, platformScope }) => {
  const confirm = useConfirm();
  const canEdit = currentRole === "ceo" || currentRole === "admin" || currentRole === "operations";
  const [view, setView] = useState<View>("gantt");
  const [files, setFiles] = useState<BrandGanttFile[] | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      setFiles(await fetchBrandGanttFiles(brandId));
    } catch (e) {
      setFiles([]);
      setNote(errorMessage(e, "Không tải được sơ đồ Gantt"));
    }
  }, [brandId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const activeMonth = (files ?? []).some((f) => f.month === month) ? month : (files?.[0]?.month ?? null);
  const file = (files ?? []).find((f) => f.month === activeMonth) ?? null;

  const onFile = async (f: File | null) => {
    if (!f) return;
    setBusy(true);
    setNote(null);
    try {
      const html = await f.text();
      if (!/<html[\s>]/i.test(html) || !/<script/i.test(html)) {
        setNote("File này không phải sơ đồ Gantt (.html) — chọn file Gantt đã làm.");
        return;
      }
      const m = monthFromGanttHtml(html);
      if (!m) {
        setNote("Không đọc được tháng từ tiêu đề file (cần có dạng “T12/2026” trong tiêu đề).");
        return;
      }
      await saveBrandGanttFile(brandId, m, f.name, html);
      await reload();
      setMonth(m);
      setNote(`Đã tải lên sơ đồ Gantt tháng ${monthLabel(m)}.`);
    } catch (e) {
      setNote(errorMessage(e, "Không tải được file lên"));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const openFull = () => {
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file.html], { type: "text/html" }));
    window.open(url, "_blank", "noopener");
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        icon={GanttChartSquare}
        title="Scheme & Giá"
        description="Sơ đồ Gantt chương trình khuyến mãi từng tháng (giá, voucher, quà, combo, campaign sàn, chồng chéo) và bảng giá dự kiến so với giá bán thực tế. Mỗi tháng tải lên một file Gantt mới."
        tabs={
          <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" onClick={() => setView(v.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${view === v.id ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"}`}>
                {v.label}
              </button>
            ))}
          </div>
        }
      />

      {view === "gantt" && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {(files?.length ?? 0) > 0 && (
              <label className="flex items-center gap-1 text-xs">
                Tháng
                <select value={activeMonth ?? ""} onChange={(e) => setMonth(e.target.value)} className="border border-[var(--border)] rounded px-2 py-1 bg-[var(--surface)]">
                  {files!.map((f) => (
                    <option key={f.id} value={f.month}>
                      {monthLabel(f.month)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {file && <span className="text-xs text-[var(--text-muted)]">Cập nhật {new Date(file.updatedAt).toLocaleString("vi-VN")}</span>}
            {file && (
              <button type="button" onClick={openFull} className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--surface-elevated)]">
                <ExternalLink className="w-3.5 h-3.5" /> Mở toàn màn hình
              </button>
            )}
            {canEdit && (
              <>
                <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded bg-[var(--accent)] text-white disabled:opacity-50">
                  <Upload className="w-3.5 h-3.5" /> {busy ? "Đang tải lên…" : "Tải Gantt tháng mới lên (.html)"}
                </button>
                <input ref={fileRef} type="file" accept=".html,text/html" className="hidden" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
              </>
            )}
            {file && canEdit && (
              <button
                type="button"
                onClick={async () => {
                  if (!(await confirm(`Xoá sơ đồ Gantt tháng ${monthLabel(file.month)}?`, { danger: true }))) return;
                  try {
                    await deleteBrandGanttFile(file.id);
                    await reload();
                  } catch (e) {
                    setNote(errorMessage(e, "Không xoá được"));
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xoá
              </button>
            )}
          </div>
          {note && <div className="text-xs rounded border border-[var(--border)] bg-[var(--surface)] px-3 py-2">{note}</div>}
          {files && !file && (
            <div className="rounded border border-dashed border-[var(--border)] p-6 text-sm text-[var(--text-muted)]">
              Chưa có sơ đồ Gantt nào.{canEdit ? " Bấm “Tải Gantt tháng mới lên” và chọn file Gantt (.html) của tháng." : " Liên hệ vận hành để tải file lên."}
            </div>
          )}
          {file && (
            // Khung cách ly: chạy được script của file nhưng không có quyền của phiên đăng nhập (không allow-same-origin).
            <iframe key={file.id + file.updatedAt} title={`Gantt ${monthLabel(file.month)}`} srcDoc={file.html} sandbox="allow-scripts allow-popups" className="w-full rounded border border-[var(--border)] bg-white" style={{ height: "calc(100vh - 190px)", minHeight: 640 }} />
          )}
        </>
      )}

      {view === "price" && <BrandPricePlan brandId={brandId} currentRole={currentRole} platformScope={platformScope} embedded />}
    </div>
  );
};
