import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, ShoppingBag, Trash2, Upload } from "lucide-react";
import type { BrandDataRawImport } from "../../types";
import { parseShopeeShopAuto, preloadSpreadsheetReader, type ParsedDataRawImport, type ShopeeUploadKind } from "../../lib/dataraw/parseDataRawExcel";
import {
  SHOPEE_SHOP_KINDS, SHOPEE_SHOP_KIND_HINT, SHOPEE_SHOP_KIND_LABEL, reconcileShopLive, shopeeShopData
} from "../../lib/dataraw/shopeeShop";
import { bookFromKol, bookFromOrders, readAffLines } from "../../lib/affiliate/affiliateBook";
import { SHOPEE_ORDERS_HINT, SHOPEE_ORDERS_LABEL } from "../../lib/orders/orderFile";
import { SHOPEE_KOL_HINT, SHOPEE_KOL_LABEL } from "../../lib/dataraw/shopeeKol";
import { SHOPEE_AFF_HINT, SHOPEE_AFF_LABEL } from "../../lib/dataraw/shopeeAffiliateOrders";
import { CAMPAIGN_HINT, CAMPAIGN_LABEL } from "../../lib/dataraw/platformCampaigns";
import { SHOPEE_PROMO_DAYS_HINT, SHOPEE_PROMO_DAYS_LABEL } from "../../lib/dataraw/promoDays";
import { SHOPEE_FLASH_HINT, SHOPEE_FLASH_LABEL } from "../../lib/dataraw/shopeeFlash";
import { readShopeeDays } from "../../lib/dataraw/shopeeFiles";
import { fetchOverlappingBatchRows } from "../../lib/dataraw/monthlyProductSlice";
import { createOrReplaceDataRawImport, deleteDataRawImport, fetchDataRawImports, resolveReplaceTarget } from "../../lib/db/brandDataRaw";
import { useConfirm } from "../../hooks/useConfirm";
import { errorMessage } from "../../lib/errorMessage";
import { fmtFixed, fmtMonth, fmtVndShort } from "../../lib/format";
import { MonthPicker } from "../common/MonthPicker";
import { SHOPEE_SHOP } from "../../lib/metricGlossary";
import { StatTile } from "../common/StatTile";

// Dữ liệu cả shop — sàn Shopee, cho brand dùng dịch vụ whole shop (0193). 5 file Seller Centre cho CẢ THÁNG; thả cả 5 vào một ô, app tự nhận
// loại theo tên sheet / cột. Mỗi loại 1 file / brand / tháng (tải lại thì thay). Report Shopee đọc lại qua bản chụp. Brand chỉ dùng dịch vụ
// LIVE không cần nhóm này.

// Flash Sale, đơn hàng, đơn affiliate, KOL, campaign sàn, đơn từng ngày: nhận ở cùng ô, không tính là file report còn thiếu.
const KINDS: ShopeeUploadKind[] = [...SHOPEE_SHOP_KINDS, "shopee_flash_sale", "shopee_orders", "shopee_affiliate_orders", "shopee_kol", "shopee_campaigns", "shopee_promo_days"];
const LABEL: Record<ShopeeUploadKind, string> = { ...SHOPEE_SHOP_KIND_LABEL, shopee_flash_sale: SHOPEE_FLASH_LABEL, shopee_orders: SHOPEE_ORDERS_LABEL, shopee_affiliate_orders: SHOPEE_AFF_LABEL, shopee_kol: SHOPEE_KOL_LABEL, shopee_campaigns: CAMPAIGN_LABEL, shopee_promo_days: SHOPEE_PROMO_DAYS_LABEL };
const HINT: Record<ShopeeUploadKind, string> = { ...SHOPEE_SHOP_KIND_HINT, shopee_flash_sale: SHOPEE_FLASH_HINT, shopee_orders: SHOPEE_ORDERS_HINT, shopee_affiliate_orders: SHOPEE_AFF_HINT, shopee_kol: SHOPEE_KOL_HINT, shopee_campaigns: CAMPAIGN_HINT, shopee_promo_days: SHOPEE_PROMO_DAYS_HINT };

interface Props {
  brandId: string;
  brandName: string;
  canManage: boolean;
}

interface Pending {
  kind: ShopeeUploadKind;
  parsed: ParsedDataRawImport;
  fileName: string;
}

type Rows = Record<string, unknown>[];
type Loaded = Partial<Record<ShopeeUploadKind, Rows>> & { daily?: Rows };

const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
};
const defaultMonth = () => {
  const d = new Date();
  if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const pct = (a: number, b: number) => (b > 0 ? `${fmtFixed((a / b) * 100, 1)}%` : "—");

/** Một dòng tóm tắt cho từng loại file, từ các dòng đã đọc. */
function summaryOf(kind: ShopeeUploadKind, rows: Rows): string | null {
  if (!rows.length) return null;
  if (kind === "shopee_shop_stats") {
    const d = shopeeShopData(rows);
    if (!d) return null;
    return `${d.days.length} ngày · ${SHOPEE_SHOP.totalSales} ${fmtVndShort(d.placed)} · ${SHOPEE_SHOP.salesConfirmed.toLowerCase()} ${fmtVndShort(d.confirmed)}${d.channels ? ` · ${SHOPEE_SHOP.sellerLive.toLowerCase()} ${pct(d.channels.live, d.channels.total)}` : ""}`;
  }
  if (kind === "shopee_voucher") {
    const t = rows.find((r) => r.t === "total");
    return t ? `${rows.filter((r) => r.t === "voucher").length} mã giảm giá · doanh số ${fmtVndShort(num(t.sales))} · ${SHOPEE_SHOP.cost.toLowerCase()} ${fmtVndShort(num(t.cost))}` : null;
  }
  if (kind === "shopee_discount") {
    const t = rows.find((r) => r.t === "type" && r.type === "Tất cả");
    return `${rows.filter((r) => r.t === "program").length} chương trình${t ? ` · doanh số ${fmtVndShort(num(t.sales))}` : ""}`;
  }
  if (kind === "shopee_composition") {
    const nw = rows.find((r) => r.t === "buyerGroup" && r.basis === "placed" && r.name === "new");
    return nw ? `người mua mới ${num(nw.buyers)} · ${fmtFixed(num(nw.share), 1)}% doanh số` : "đã lưu";
  }
  if (kind === "shopee_flash_sale") {
    const d = rows.filter((r) => r.t === "day");
    return `${d.length} ngày · doanh số ${fmtVndShort(d.reduce((a, r) => a + num(r.sales), 0))}`;
  }
  if (kind === "shopee_orders") {
    const o = rows.find((r) => r.t === "total");
    return `${num(o?.orders)} đơn · ${num(o?.cancelled)} đơn huỷ`;
  }
  if (kind === "shopee_affiliate_orders") {
    const { sum } = bookFromOrders(readAffLines(rows), "", "");
    return `${sum.orders} đơn · ${sum.voidOrders} đơn huỷ · GMV ${fmtVndShort(sum.gmv)}, huỷ ${pct(sum.void, sum.gmv)}`;
  }
  if (kind === "shopee_kol") {
    const b = bookFromKol(rows, "", "");
    return `${b.creators.length} KOL, ${b.sum.orders} đơn, doanh thu ${fmtVndShort(b.sum.gmv)}`;
  }
  if (kind === "shopee_promo_days") return `${rows.filter((r) => r.t === "voucher" && r.d).length} dòng voucher · ${rows.filter((r) => r.t === "promo" && r.d).length} dòng giảm giá, combo, quà`;
  if (kind === "shopee_campaigns") return `${rows.filter((r) => r.t === "reg").length} campaign đã đăng ký · ${rows.filter((r) => r.t === "slot").length} khung Flash Sale`;
  return `${rows.filter((r) => r.basis === "placed").length} sản phẩm`;
}

export function ShopeeShopPanel({ brandId, brandName, canManage }: Props) {
  const confirm = useConfirm();
  const [month, setMonth] = useState(defaultMonth);
  // Danh sách kèm khoá (brand|lần ghi): khoá khác hiện tại ⇒ chưa về, chưa được lưu. `byKind: null` = tải lỗi.
  const [importList, setImportList] = useState<{ key: string; byKind: Record<ShopeeUploadKind, BrandDataRawImport[]> | null } | null>(null);
  const [version, setVersion] = useState(0);
  const listKey = `${brandId}|${version}`;
  const imports = importList?.key === listKey ? importList.byKind : null;
  const listFailed = importList?.key === listKey && importList.byKind === null;
  const [loaded, setLoaded] = useState<{ key: string; rows: Loaded } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [saving, setSaving] = useState(false);
  const start = `${month}-01`, end = monthEnd(month);
  const key = `${brandId}|${month}|${version}`;

  useEffect(() => { preloadSpreadsheetReader(); }, []);
  useEffect(() => {
    let alive = true;
    Promise.all(KINDS.map((k) => fetchDataRawImports(brandId, k)))
      .then((ls) => alive && setImportList({ key: listKey, byKind: Object.fromEntries(KINDS.map((k, i) => [k, ls[i]])) as Record<ShopeeUploadKind, BrandDataRawImport[]> }))
      .catch((e) => {
        if (!alive) return;
        setImportList({ key: listKey, byKind: null });
        setError(errorMessage(e, "Không tải được danh sách file toàn shop Shopee"));
      });
    return () => { alive = false; };
  }, [brandId, listKey]);
  useEffect(() => {
    let alive = true;
    Promise.all([...KINDS, "shopee_daily" as const].map((k) => fetchOverlappingBatchRows(brandId, k, start, end)))
      .then((rs) => {
        if (!alive) return;
        const out: Loaded = {};
        KINDS.forEach((k, i) => { if (rs[i].hasAnyBatch) out[k] = rs[i].rows; });
        if (rs[KINDS.length].hasAnyBatch) out.daily = rs[KINDS.length].rows;
        setLoaded({ key, rows: out });
      })
      .catch((e) => {
        if (!alive) return;
        setError(errorMessage(e, "Không đọc được file toàn shop Shopee"));
        setLoaded({ key, rows: {} });
      });
    return () => { alive = false; };
  }, [brandId, start, end, key]);

  const loading = loaded?.key !== key || (!imports && !listFailed);
  const rows = loading ? null : loaded!.rows;
  const importOf = (k: ShopeeUploadKind) => resolveReplaceTarget(imports?.[k], { brandId, reportType: k }, start).target;
  const data = useMemo(() => (rows?.shopee_shop_stats ? shopeeShopData(rows.shopee_shop_stats) : null), [rows]);
  const dailyLive = useMemo(() => (rows?.daily ? readShopeeDays(rows.daily).reduce((s, d) => s + d.salesPlaced, 0) : 0), [rows]);
  const liveWarning = useMemo(() => (data?.channels ? reconcileShopLive(data.channels.live, dailyLive) : null), [data, dailyLive]);

  // Bản bị thay tính lúc hiển thị / lúc lưu, theo danh sách mới nhất (lưu lỗi giữa chừng rồi bấm lại vẫn đúng).
  const replaceOf = (p: Pending) => resolveReplaceTarget(imports?.[p.kind], { brandId, reportType: p.kind }, p.parsed.periodStart).target;

  const onFiles = async (files: File[]) => {
    setError(null);
    setPending([]);
    const out: Pending[] = [];
    const errs: string[] = [];
    for (const file of files) {
      try {
        const { kind, parsed } = await parseShopeeShopAuto(file, month);
        if (out.some((p) => p.kind === kind)) throw new Error(`Có 2 file ${LABEL[kind]} — mỗi loại chỉ một file cho một tháng.`);
        out.push({ kind, parsed, fileName: file.name });
      } catch (e) {
        errs.push(errorMessage(e, `Không đọc được ${file.name}.`));
      }
    }
    const months = new Set(out.map((p) => p.parsed.periodStart?.slice(0, 7)));
    if (months.size > 1) errs.push("Các file thuộc nhiều tháng khác nhau — tải từng tháng một.");
    else setPending(out);
    if (errs.length) setError(errs.join(" "));
  };
  const onSave = async () => {
    if (!pending.length || !imports) return;
    setSaving(true);
    setError(null);
    try {
      for (const p of pending) await createOrReplaceDataRawImport(brandId, p.kind, p.fileName, p.parsed, replaceOf(p)?.id);
      const fileMonth = pending[0].parsed.periodStart?.slice(0, 7);
      setPending([]);
      if (fileMonth && fileMonth !== month) setMonth(fileMonth);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e, "Không lưu được file toàn shop Shopee."));
      setVersion((v) => v + 1);
    } finally {
      setSaving(false);
    }
  };
  const onDelete = async (k: ShopeeUploadKind) => {
    const imp = importOf(k);
    if (!imp) return;
    if (!(await confirm(`Xoá file ${LABEL[k]} tháng ${fmtMonth(month)}? Phần dùng file này sẽ trống cho tới khi tải lại.`, { danger: true }))) return;
    try {
      await deleteDataRawImport(imp.id);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e, "Không xoá được file toàn shop Shopee."));
    }
  };

  const missing = rows ? SHOPEE_SHOP_KINDS.filter((k) => !rows[k]) : [];
  const pendingWarnings = pending.flatMap((p) => ((p.parsed.summary as { warnings?: string[] } | undefined)?.warnings ?? []).map((w) => `${LABEL[p.kind]}: ${w}`));

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-[var(--text)] text-sm flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[var(--accent-text)]" /> Dữ liệu toàn shop Shopee · tháng {fmtMonth(month)}
          </h3>
          <p className="text-2xs text-[var(--text-faint)] mt-1 max-w-3xl">
            Chỉ cần với brand dùng dịch vụ <b>whole shop</b>. Mỗi tháng tải 5 file từ Seller Centre (một tháng trọn, tải sau khi hết tháng, cùng một ngày): <b>Shop Stats</b>, <b>Voucher</b>, <b>Discount</b>,{" "}
            <b>Sales Composition</b>, <b>Sản phẩm toàn shop</b>. Thả cả 5 file vào một ô, app tự nhận loại. Thêm <b>Flash Sale của shop</b> nếu có chạy và <b>Đơn hàng</b> (Order.all, app chỉ lưu số đếm, không lưu thông tin khách), <b>Đơn affiliate</b> và <b>KOL</b> cho màn Affiliate (file KOL không ghi kỳ, app lấy theo tháng đang chọn). Giao diện Seller Centre để tiếng Việt hoặc tiếng Anh đều được.
          </p>
        </div>
        <MonthPicker value={month} onChange={setMonth} size="sm" ariaLabel="Tháng" />
      </div>

      {error && <div className="p-3 bg-red-950/80 border border-red-800/50 rounded-xl text-red-300 text-xs font-semibold">{error}</div>}

      {canManage && pending.length === 0 && (
        <label className="border-2 border-dashed border-[var(--border)] bg-[var(--surface-elevated)]/40 p-4 rounded-xl flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--surface-hover)]">
          <Upload className="w-4 h-4 text-[var(--text-muted)]" />
          <span className="font-bold text-[var(--text)] text-xs">Chọn file toàn shop Shopee (được chọn nhiều file)</span>
          <input
            type="file"
            accept=".xlsx,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (fs.length) void onFiles(fs);
            }}
          />
        </label>
      )}

      {pending.length > 0 && (
        <div className="space-y-3 border border-[var(--border)] rounded-xl p-3 bg-[var(--surface-elevated)]/40">
          {pending.map((p) => {
            const replaced = replaceOf(p);
            return (
            <div key={p.kind} className="text-xs text-[var(--text-muted)]">
              <p className="font-semibold text-[var(--text)] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-500" /> {LABEL[p.kind]} · {p.fileName}
              </p>
              <p>
                Kỳ {p.parsed.periodStart} đến {p.parsed.periodEnd} · {summaryOf(p.kind, p.parsed.rows as Rows) ?? `${p.parsed.rows.length} dòng`}
              </p>
              {replaced && <p className="text-2xs text-amber-300">Đã có file {LABEL[p.kind]} tháng này (tải {new Date(replaced.importedAt).toLocaleString("vi-VN")}) — lưu sẽ THAY file cũ, không cộng dồn.</p>}
            </div>
            );
          })}
          {pendingWarnings.map((w) => <p key={w} className="text-2xs text-amber-300">{w}</p>)}
          <p className="text-2xs text-amber-300">Kiểm tra lại đây đúng là shop Shopee của <b>{brandName}</b> trước khi lưu.</p>
          {!imports && (
            <p className="text-2xs text-[var(--text-muted)]">
              {listFailed ? <>Chưa tải được danh sách. <button onClick={() => { setError(null); setVersion((v) => v + 1); }} className="font-bold text-[var(--accent-text)] hover:underline">Thử lại</button></> : "Đang tải danh sách file..."}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={onSave} disabled={saving || !imports} className="bg-[var(--accent)] text-white font-bold px-4 py-2 rounded-xl text-xs disabled:opacity-50">
              {saving ? "Đang lưu..." : `Lưu ${pending.length} file toàn shop`}
            </button>
            <button onClick={() => setPending([])} className="bg-[var(--surface-hover)] text-[var(--text-muted)] font-bold px-4 py-2 rounded-xl text-xs">Huỷ</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-[var(--text-faint)] text-xs">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang đọc file toàn shop Shopee...
        </div>
      ) : (
        <>
          {data && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatTile label={`${SHOPEE_SHOP.totalSales} (Đơn đã đặt)`} value={fmtVndShort(data.placed)} />
              <StatTile label={SHOPEE_SHOP.salesConfirmed} value={fmtVndShort(data.confirmed)} />
              <StatTile label={`${SHOPEE_SHOP.sellerLive} / ${SHOPEE_SHOP.totalSales.toLowerCase()}`} value={data.channels ? pct(data.channels.live, data.channels.total) : "—"} />
              <StatTile label={`Qua ${SHOPEE_SHOP.shopeeAds} (chồng lên nguồn doanh số)`} value={data.channels ? pct(data.channels.ads, data.channels.total) : "—"} />
            </div>
          )}
          {liveWarning && <div className="p-3 bg-amber-950/40 border border-amber-800/50 rounded-xl text-amber-300 text-xs font-semibold">{liveWarning}</div>}
          <div className="divide-y divide-[var(--border-muted)] border border-[var(--border)] rounded-xl">
            {KINDS.map((k) => {
              const imp = importOf(k);
              const sm = rows?.[k] ? summaryOf(k, rows[k]!) : null;
              return (
                <div key={k} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs">
                  <span className="font-bold text-[var(--text)] w-36">{LABEL[k]}</span>
                  {imp && sm ? (
                    <span className="text-[var(--text-muted)] flex-1 min-w-0">
                      {sm}
                      <span className="text-[var(--text-faint)]"> · {imp.fileName ?? "—"}, tải {new Date(imp.importedAt).toLocaleString("vi-VN")}</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-faint)] flex-1">Chưa có file tháng {fmtMonth(month)}. {HINT[k]}</span>
                  )}
                  {imp && canManage && (
                    <button onClick={() => void onDelete(k)} className="text-2xs font-bold text-red-400 hover:text-red-300 flex items-center gap-1 px-2 py-1 rounded-lg">
                      <Trash2 className="w-3.5 h-3.5" /> Xoá
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {missing.length > 0 && missing.length < SHOPEE_SHOP_KINDS.length && (
            <p className="text-2xs text-amber-300">Còn thiếu {missing.map((k) => LABEL[k]).join(", ")}: các trang dùng file đó trong report sẽ ẩn cho tới khi tải đủ.</p>
          )}
          <p className="text-2xs text-[var(--text-faint)]">
            Bốn nguồn doanh số ({SHOPEE_SHOP.productCard}, {SHOPEE_SHOP.sellerLive}, {SHOPEE_SHOP.sellerVideo}, {SHOPEE_SHOP.affiliate}) cộng đúng tổng doanh số. Doanh số qua {SHOPEE_SHOP.shopeeAds} nằm trong tổng, không cộng thêm. {SHOPEE_SHOP.sellerLive} được đối chiếu với tổng ngày của file Daily cùng tháng.
          </p>
        </>
      )}
    </div>
  );
}
