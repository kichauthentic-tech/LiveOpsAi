import { useEffect, useState } from "react";
import { fetchProductFunnelSlice } from "../../../lib/dataraw/monthlyProductSlice";
import type { FunnelSlice } from "../../../lib/dataraw/productFunnel";
import { monthBounds } from "../../../lib/report/monthlySnapshot";

type Pair = { cur: FunnelSlice | null; prev: FunnelSlice | null };
// File Sản Phẩm một tháng nặng vài MB ⇒ mỗi brand × tháng chỉ đọc một lần trong tab.
const memo = new Map<string, Promise<FunnelSlice | null>>();
function load(brandId: string, month: string) {
  const key = `${brandId}|${month}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const { start, end } = monthBounds(month);
  const p = fetchProductFunnelSlice(brandId, start, end);
  memo.set(key, p);
  p.catch(() => memo.delete(key));
  return p;
}

/** Phễu sản phẩm của report: lấy trong bản chụp; thiếu và `live` (ops) thì đọc thẳng file. `fromFile` = chưa có trong bản chụp. */
export function useProductFunnel(o: Pair & { brandId: string; month: string; prevMonth: string; live: boolean }): Pair & { fromFile: boolean } {
  const { brandId, month, prevMonth, cur, prev, live } = o;
  const need = live && !cur;
  const key = `${brandId}|${month}`;
  const [file, setFile] = useState<(Pair & { key: string }) | null>(null);
  useEffect(() => {
    if (!need) return;
    let cancelled = false;
    Promise.all([load(brandId, month), load(brandId, prevMonth).catch(() => null)])
      .then(([c, p]) => !cancelled && setFile({ key, cur: c, prev: p }))
      // Không đọc được file thì trang không hiện, report còn lại vẫn đủ.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [need, brandId, month, prevMonth, key]);
  if (cur || !need) return { cur, prev, fromFile: false };
  return file?.key === key ? { cur: file.cur, prev: file.prev, fromFile: true } : { cur: null, prev: null, fromFile: false };
}
