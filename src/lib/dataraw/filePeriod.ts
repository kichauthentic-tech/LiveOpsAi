import type { DataRawReportType } from "../../types";
import { addDays } from "../dateUtils";
import { vnDateOfTimestamp } from "../refundStatus";

// Kỳ GHI TRONG FILE không phải lúc nào cũng là kỳ CÓ SỐ. DB giữ nguyên ngày cuối file ghi; mọi nơi cần biết "file có số tới ngày
// nào" thì hỏi hàm dưới, đừng tự trừ ngày. Chọn file nào cho tháng nào vẫn dùng kỳ ghi trong file (batchPick.ts).

/** Ngày cuối ghi trong file là ngày KHÔNG tính: "2026-11-01 ~ 2026-12-01" = tới hết 30/11. */
const END_EXCLUSIVE = new Set<DataRawReportType>(["shop_promotion"]);
/** Xuất "Theo Tháng" giữa tháng thì file vẫn ghi tới cuối tháng, số chỉ tới hôm trước ngày xuất. */
const WHOLE_MONTH_LABEL = new Set<DataRawReportType>(["shopee_overview", "shopee_product_list"]);

/**
 * Ngày cuối cùng file thật sự có số. File Shopee nhóm LIVE không ghi ngày xuất nên lấy ngày nạp (thường nạp ngay sau khi xuất);
 * nạp trễ N ngày thì kết quả muộn hơn thật N ngày, không bao giờ quá ngày cuối file ghi. Có thể trước ngày đầu kỳ = file chưa có ngày nào.
 */
export function lastDataDay(type: DataRawReportType, periodEnd: string, importedAt?: string | null): string {
  if (END_EXCLUSIVE.has(type)) return addDays(periodEnd, -1);
  const loaded = WHOLE_MONTH_LABEL.has(type) ? vnDateOfTimestamp(importedAt) : null;
  if (!loaded) return periodEnd;
  const before = addDays(loaded, -1);
  return before < periodEnd ? before : periodEnd;
}
