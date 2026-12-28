import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Tag, Trash2, Upload } from "lucide-react";
import { PageHeader } from "../common/PageHeader";
import type { UserRole } from "../../types";
import type { SkuPlatform } from "../../lib/sku/skuHistory";
import { canReadSkuHistory, useSkuHistory } from "../../lib/sku/useSkuHistory";
import { deletePricePlan, fetchBrandPricePlans, savePricePlan, type BrandPricePlanRow } from "../../lib/db/brandPricePlans";
import { actualPriceFor, judge, monthOfPlan, parsePricePlan, planDateRange, priceOnDay, priceOverPeriod, MIN_ITEMS_FOR_FLAG, type Verdict } from "../../lib/pricePlan/pricePlan";
import { fmtNum, fmtVndFull } from "../../lib/format";
import { errorMessage } from "../../lib/errorMessage";
import { useConfirm } from "../../hooks/useConfirm";

interface Props {
  brandId: string;
  currentRole: UserRole;
  platformScope?: SkuPlatform | null;
  /** Nằm trong trang "Scheme & Giá": không vẽ đầu trang riêng, nút nhập nằm cùng hàng bộ lọc. */
  embedded?: boolean;
}

const PLATFORMS: SkuPlatform[] = ["TikTok", "Shopee"];

const VERDICT_UI: Record<Verdict, { text: string; cls: string }> = {
  ok: { text: "Đúng dự kiến", cls: "text-emerald-700" },
  low: { text: "Thấp hơn dự kiến", cls: "text-rose-700 font-semibold" },
  high: { text: "Cao hơn dự kiến", cls: "text-amber-700 font-semibold" },
  few: { text: `Mới bán dưới ${MIN_ITEMS_FOR_FLAG} sản phẩm — chưa kết luận`, cls: "text-[var(--text-muted)]" },
  none: { text: "Chưa có số bán", cls: "text-[var(--text-muted)]" }
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function prefetchBrandPricePlan(): void {
  /* không nạp trước: bảng nhỏ, đọc khi mở tab */
}

export const BrandPricePlan: React.FC<Props> = ({ brandId, currentRole, platformScope, embedded }) => {
  const confirm = useConfirm();
  const canEdit = currentRole === "ceo" || currentRole === "admin" || currentRole === "operations";
  const [platform, setPlatform] = useState<SkuPlatform>(platformScope ?? PLATFORMS[0]);
  useEffect(() => {
    if (platformScope) setPlatform(platformScope);
  }, [platformScope]);
  const [plans, setPlans] = useState<BrandPricePlanRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso());
  const [periodSel, setPeriodSel] = useState<string>("");
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      setPlans(await fetchBrandPricePlans(brandId));
      setLoadError(null);
    } catch (e) {
      setPlans([]);
      setLoadError(errorMessage(e, "Không tải được bảng giá dự kiến"));
    }
  }, [brandId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const mine = useMemo(() => (plans ?? []).filter((p) => p.platform === platform), [plans, platform]);
  const activeMonth = mine.some((p) => p.month === month) ? month : (mine[0]?.month ?? null);
  const row = mine.find((p) => p.month === activeMonth) ?? null;
  const plan = row?.plan ?? null;
  const range = plan ? planDateRange(plan) : null;
  const shownDate = range ? (date >= range.from && date <= range.to ? date : range.from) : date;

  const { history, error: perfError } = useSkuHistory(brandId, canReadSkuHistory(currentRole));
  const hist = history?.[platform];
  // Chỉ so với file Sản Phẩm CÓ ngày trùng bảng giá — so giá tháng 12 với doanh số tháng 11 là vô nghĩa.
  const overlapping = useMemo(() => (hist && range ? hist.periods.filter((p) => p.start <= range.to && p.end >= range.from) : []), [hist, range]);
  const period = useMemo(() => overlapping.find((p) => p.key === periodSel) ?? overlapping.slice(-1)[0] ?? null, [overlapping, periodSel]);

  const onFile = async (f: File | null) => {
    if (!f) return;
    setBusy(true);
    setNote(null);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      const sheetRows = (name: string) => {
        const ws = wb.Sheets[wb.SheetNames.find((n) => n.trim().toLowerCase() === name) ?? ""];
        return ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as unknown[][]) : [];
      };
      const res = parsePricePlan(sheetRows("giá"), sheetRows("giảm của sàn"));
      if (!res.plan) {
        setNote(res.errors.join(" "));
        return;
      }
      const m = monthOfPlan(res.plan);
      if (!m) {
        setNote("Không đọc được tháng từ các ngày trong file.");
        return;
      }
      await savePricePlan(brandId, platform, m, res.plan);
      await reload();
      setMonth(m);
      setNote(`Đã nhập ${res.plan.products.length} sản phẩm, ${res.plan.layers.length} lớp giảm của sàn cho tháng ${m.slice(5)}/${m.slice(0, 4)}.${res.warnings.length ? " Bỏ qua: " + res.warnings.join(" ") : ""}`);
    } catch (e) {
      setNote(errorMessage(e, "Không nhập được file"));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const downloadTemplate = async () => {
    const XLSX = await import("xlsx");
    const dates = Array.from({ length: 7 }, (_, i) => `2026-12-${String(10 + i).padStart(2, "0")}`);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["Sản phẩm", "Từ khoá khớp", "Giá sàn", ...dates],
        ["Áo Athletic Fit", "áo thể thao", 680000, ...dates.map(() => 1000000)],
        ["C45 Hayden Patriquin", "c45 hayden", 3500000, ...dates.map(() => 4190000)]
      ]),
      "Giá"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["Tên", "% giảm", "Giảm tối đa", "Từ ngày", "Đến ngày", "Áp cho"],
        ["Extra 25% (TikTok chịu)", 25, 1500000, "2026-12-10", "2026-12-31", "áo"],
        ["Voucher sàn ngày sale", 12, 300000, "2026-12-10", "2026-12-15", "Trừ áo"]
      ]),
      "Giảm của sàn"
    );
    XLSX.writeFile(wb, "Mau_bang_gia_du_kien.xlsx");
  };

  const dayRows = useMemo(() => {
    if (!plan) return [];
    return plan.products.map((p) => {
      const d = priceOnDay(p, plan.layers, shownDate);
      let expected = null as ReturnType<typeof priceOverPeriod>;
      let actual = null as ReturnType<typeof actualPriceFor> | null;
      let j = null as ReturnType<typeof judge> | null;
      if (period) {
        const from = period.start > (range?.from ?? "") ? period.start : (range?.from ?? period.start);
        const to = period.end < (range?.to ?? "9") ? period.end : (range?.to ?? period.end);
        expected = from <= to ? priceOverPeriod(p, plan.layers, from, to) : null;
        actual = hist ? actualPriceFor(hist.rows, p.match, [period.key]) : null;
        j = expected && actual ? judge(expected.avg, actual, plan.bandPct) : null;
      }
      return { p, d, expected, actual, j };
    });
  }, [plan, shownDate, period, hist, range?.from, range?.to]);

  const flagged = dayRows.filter((r) => r.j && (r.j.verdict === "low" || r.j.verdict === "high")).length;
  const belowFloorToday = dayRows.filter((r) => r.d?.belowFloor).length;

  const importButtons = canEdit ? (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void downloadTemplate()} className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-[var(--border)] hover:bg-[var(--surface-elevated)]">
        <Download className="w-3.5 h-3.5" /> File mẫu
      </button>
      <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded bg-[var(--accent)] text-white disabled:opacity-50">
        <Upload className="w-3.5 h-3.5" /> {busy ? "Đang nhập…" : "Nhập bảng giá (Excel)"}
      </button>
      <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
    </div>
  ) : undefined;

  return (
    <div className="space-y-4">
      {embedded ? null : (
        <PageHeader
          icon={Tag}
          title="Giá Dự Kiến"
          description="Giá khách trả từng sản phẩm theo ngày (giá bày của shop trừ phần sàn giảm) và so với giá bán thực tế trong file Sản Phẩm. Lệch quá ±8% là bất thường."
          actions={importButtons}
        />
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="inline-flex rounded border border-[var(--border)] overflow-hidden">
          {PLATFORMS.map((p) => (
            <button key={p} type="button" onClick={() => setPlatform(p)} className={`px-3 py-1.5 text-xs ${platform === p ? "seg-on" : "text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"}`}>
              {p}
            </button>
          ))}
        </div>
        {mine.length > 0 && (
          <label className="flex items-center gap-1 text-xs">
            Tháng
            <select value={activeMonth ?? ""} onChange={(e) => setMonth(e.target.value)} className="border border-[var(--border)] rounded px-2 py-1 bg-[var(--surface)]">
              {mine.map((p) => (
                <option key={p.id} value={p.month}>
                  {p.month.slice(5)}/{p.month.slice(0, 4)}
                </option>
              ))}
            </select>
          </label>
        )}
        {range && (
          <label className="flex items-center gap-1 text-xs">
            Ngày xem
            <input type="date" value={shownDate} min={range.from} max={range.to} onChange={(e) => setDate(e.target.value)} className="border border-[var(--border)] rounded px-2 py-1 bg-[var(--surface)]" />
          </label>
        )}
        {overlapping.length > 0 && plan && (
          <label className="flex items-center gap-1 text-xs">
            So với file Sản Phẩm kỳ
            <select value={period?.key ?? ""} onChange={(e) => setPeriodSel(e.target.value)} className="border border-[var(--border)] rounded px-2 py-1 bg-[var(--surface)]">
              {overlapping.map((p) => (
                <option key={p.key} value={p.key}>
                  {dayLabel(p.start)} – {dayLabel(p.end)}
                </option>
              ))}
            </select>
          </label>
        )}
        {embedded && importButtons}
        {row && canEdit && (
          <button
            type="button"
            onClick={async () => {
              if (!(await confirm(`Xoá bảng giá ${platform} tháng ${row.month.slice(5)}/${row.month.slice(0, 4)}?`, { danger: true }))) return;
              try {
                await deletePricePlan(row.id);
                await reload();
              } catch (e) {
                setNote(errorMessage(e, "Không xoá được"));
              }
            }}
            className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-rose-700"
          >
            <Trash2 className="w-3.5 h-3.5" /> Xoá bảng này
          </button>
        )}
      </div>

      {note && <div className="text-xs rounded border border-[var(--border)] bg-[var(--surface)] px-3 py-2">{note}</div>}
      {loadError && <div className="text-xs text-rose-700">{loadError}</div>}
      {perfError && <div className="text-xs text-[var(--text-muted)]">{perfError}</div>}

      {plans && !plan && !loadError && (
        <div className="rounded border border-dashed border-[var(--border)] p-6 text-sm text-[var(--text-muted)]">
          Chưa có bảng giá {platform} nào. {canEdit ? "Bấm “File mẫu” để lấy khuôn, điền giá bày từng ngày và các lớp sàn giảm, rồi “Nhập bảng giá”." : "Liên hệ vận hành để nhập bảng giá."}
        </div>
      )}

      {plan && (
        <>
          {hist && !period && <div className="text-xs text-[var(--text-muted)]">Chưa có file Sản Phẩm nào trùng ngày của bảng giá này — cột “Thực tế” sẽ có khi file của tháng được tải lên.</div>}
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-muted)]">
            <span>{plan.products.length} sản phẩm</span>
            {plan.layers.map((l) => (
              <span key={l.name + l.from}>
                {l.name}: −{fmtNum(l.pct * 100, 0)}%{l.cap ? ` (tối đa ${fmtVndFull(l.cap)})` : ""} · {dayLabel(l.from)}–{dayLabel(l.to)} · {l.scope || "mọi sản phẩm"}
              </span>
            ))}
            {belowFloorToday > 0 && <span className="text-rose-700 font-semibold">{belowFloorToday} sản phẩm dưới giá sàn ngày {dayLabel(shownDate)}</span>}
            {flagged > 0 && <span className="text-rose-700 font-semibold">{flagged} sản phẩm lệch quá ±{fmtNum(plan.bandPct * 100, 0)}% so với giá thực tế</span>}
          </div>
          <div className="overflow-x-auto rounded border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--border)]">
                  <th className="px-3 py-2">Sản phẩm</th>
                  <th className="px-3 py-2 text-right">Giá sàn</th>
                  <th className="px-3 py-2 text-right">Giá bày {dayLabel(shownDate)}</th>
                  <th className="px-3 py-2 text-right">Sàn giảm</th>
                  <th className="px-3 py-2 text-right">Khách trả {dayLabel(shownDate)}</th>
                  <th className="px-3 py-2 text-right">Dự kiến cả kỳ</th>
                  <th className="px-3 py-2 text-right">Thực tế (đã bán)</th>
                  <th className="px-3 py-2">Kết luận</th>
                </tr>
              </thead>
              <tbody>
                {dayRows.map(({ p, d, expected, actual, j }) => (
                  <tr key={p.name} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-3 py-2">{p.name}</td>
                    <td className="px-3 py-2 text-right text-[var(--text-muted)]">{p.floor ? fmtVndFull(p.floor) : "—"}</td>
                    <td className="px-3 py-2 text-right">{d ? fmtVndFull(d.shown) : "—"}</td>
                    <td className="px-3 py-2 text-right text-[var(--text-muted)]" title={d?.layer?.name}>
                      {d && d.discount > 0 ? `−${fmtVndFull(d.discount)}` : "—"}
                    </td>
                    <td className={`px-3 py-2 text-right font-semibold ${d?.belowFloor ? "text-rose-700" : ""}`} title={d?.belowFloor ? "Dưới giá sàn" : undefined}>
                      {d ? fmtVndFull(d.final) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {expected ? (
                        <span title={`${expected.days} ngày có giá, thấp nhất ${fmtVndFull(expected.min)}, cao nhất ${fmtVndFull(expected.max)}`}>
                          {fmtVndFull(expected.avg)}
                          <span className="text-xs text-[var(--text-muted)]"> ±{fmtNum(plan.bandPct * 100, 0)}%</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {actual && actual.items > 0 ? (
                        <span>
                          {fmtVndFull(actual.avg)}
                          <span className="text-xs text-[var(--text-muted)]"> · {fmtNum(actual.items, 0)} sản phẩm</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`px-3 py-2 text-xs ${j ? VERDICT_UI[j.verdict].cls : "text-[var(--text-muted)]"}`}>
                      {j ? `${VERDICT_UI[j.verdict].text}${j.deviation != null && j.verdict !== "none" ? ` (${j.deviation > 0 ? "+" : ""}${fmtNum(j.deviation * 100, 0)}%)` : ""}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Chưa tính: combo mua 2–3 sản phẩm, voucher shop theo đơn và quà tặng — các lớp này kéo giá thực tế thấp hơn dự kiến ở một số đơn. Giá thực tế = doanh số ÷ số sản phẩm trong kỳ của file.
          </p>
        </>
      )}
    </div>
  );
};
