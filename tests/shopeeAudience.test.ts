import { describe, expect, test } from "vitest";
import { audienceIssue, audienceSentence, decodeAudience, encodeAudience, parseCount, weakStep, type Audience } from "../src/lib/report/audience";

const a: Audience = { potential: [1000000, 1000000], reach: [30000, 100000], view: [12000, 8000], buy: [300, 10000], repeat: [100, 2000] };

describe("khách đang ở bước nào so với đối thủ", () => {
  test("bước hụt nhất là chỗ tụt mạnh nhất so với bước liền trước", () => {
    expect(weakStep(a)).toEqual({ from: "view", to: "buy" });
    expect(audienceSentence(a)).toContain("150%");
    expect(audienceSentence(a)).toContain("3,0%");
  });
  test("vẫn hơn hoặc ngang đối thủ thì không báo hụt, không sinh việc", () => {
    const ok: Audience = { potential: [300, 100], reach: [120, 100], view: [110, 100], buy: [100, 100], repeat: [90, 100] };
    expect(weakStep(ok)).toBeNull();
    expect(audienceIssue(ok, 1000)).toBeNull();
    expect(audienceIssue(null, 1000)).toBeNull();
  });
  test("việc tháng sau có số cần đạt và tiền ảnh hưởng 10% doanh số", () => {
    const i = audienceIssue(a, 1000)!;
    expect(i.goal).toContain("300 lên 330");
    expect(i.impact).toBeCloseTo(100);
    expect(i.fix).not.toMatch(/giá|voucher/i);
  });
  test("lưu rồi đọc lại; dữ liệu thiếu hoặc hỏng thì coi như chưa nhập", () => {
    expect(decodeAudience(encodeAudience(a))).toEqual(a);
    expect(decodeAudience('{"reach":[1,2]}')).toBeNull();
    expect(decodeAudience(encodeAudience({ ...a, buy: [1, 0] }))).toBeNull();
    expect(decodeAudience("hỏng")).toBeNull();
  });
  test("đọc số chép từ màn Shopee", () => {
    expect(parseCount(" 3.837.099 ")).toBe(3837099);
    expect(parseCount("94,568")).toBe(94568);
    expect(parseCount("")).toBeNull();
    expect(parseCount("12k")).toBeNull();
  });
});
