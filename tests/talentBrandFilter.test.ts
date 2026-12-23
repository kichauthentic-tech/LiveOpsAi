import { expect, test } from "vitest";
import { buildResultGmv } from "../src/components/ui/SessionEventCard";
import type { LiveSession } from "../src/types";

// User 23/12: talent lọc lịch theo brand để xem lại kết quả; tháng cũ không nạp target ⇒ thẻ vẫn phải hiện GMV thực đạt.
const ca = (o: Partial<LiveSession> = {}) => ({ status: "Completed", targetGmv: 0, actualGmv: 11_200_000, dataSource: "import", totalViews: 100, ...o }) as LiveSession;

test("ca đã xong không có target: hiện GMV thực đạt", () => {
  expect(buildResultGmv(ca())).toBe(11_200_000);
});

test("có target (đã có viên 3 phần), chưa xong, bị loại khỏi báo cáo, chưa phát hành: không hiện", () => {
  expect(buildResultGmv(ca({ targetGmv: 1 }))).toBeUndefined();
  expect(buildResultGmv(ca({ status: "Upcoming" }))).toBeUndefined();
  expect(buildResultGmv(ca({ excludedFromReports: true }))).toBeUndefined();
  expect(buildResultGmv(ca({ monthPublished: false }))).toBeUndefined();
});
