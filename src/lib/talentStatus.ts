import type { Talent } from "../types";

// "Đã nghỉ" (0263): talents.left_on = ngày nghỉ. Luật theo NGÀY CỦA CA, không theo hôm nay — ca trước ngày nghỉ vẫn chọn được người đó
// để sửa sổ cũ. Mọi danh sách chọn người đi qua hai hàm này; danh sách tra tên / số liệu / lương thì giữ đủ mọi người.

/** Người này đã nghỉ tính tới `date` (YYYY-MM-DD). */
export const hasLeft = (t: Pick<Talent, "leftOn"> | undefined, date: string): boolean => !!t?.leftOn && t.leftOn <= date;

/** Danh sách để chọn người cho ca ngày `date`. `keepIds` = người đang đứng ca: vẫn hiện để ô chọn không trống tên. */
export const pickableTalents = (talents: readonly Talent[], date: string, keepIds: readonly (string | undefined)[] = []): Talent[] =>
  talents.filter((t) => !hasLeft(t, date) || keepIds.includes(t.id));
