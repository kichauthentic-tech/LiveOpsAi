import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(__dirname, "..", "src");

// User 15/12: nút "Thêm lịch vào điện thoại" nằm NGAY TRÊN lịch ở tab "Ca của tôi". Tab Tôi bị khoá mật khẩu (rate) nên không để ở đó.
test("nút thêm lịch vào điện thoại: trên LiveCalendar cho talent, không nằm sau khoá mật khẩu của tab Tôi", () => {
  const cal = readFileSync(join(SRC, "components/LiveCalendar.tsx"), "utf8");
  // 30/12: thanh đầu lịch talent là một nhánh riêng `talentView ? (…) : (…)` — nút phải nằm trong nhánh đó.
  const head = cal.indexOf("{talentView ? (");
  const chip = cal.indexOf("<CalendarFeedCard chip />");
  const otherBranch = cal.indexOf("\n      ) : (", head);
  expect(head).toBeGreaterThan(0);
  expect(chip).toBeGreaterThan(head);
  expect(chip).toBeLessThan(otherBranch);
  const profile = readFileSync(join(SRC, "components/MyTalentProfile.tsx"), "utf8");
  expect(profile).not.toMatch(/CalendarFeedCard/);
});
