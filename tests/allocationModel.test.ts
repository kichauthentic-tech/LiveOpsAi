// Engine chia target ca v2 — lib/performance/allocationModel.ts (2026-10-09).
// Chạy: npx vitest run tests/allocationModel.test.ts
import { describe, expect, test } from "vitest";
import {
  applyCampFloor,
  ALLOC_METHODS,
  allocBand,
  allocatorWeights,
  buildAccountAllocator,
  buildAllocator,
  decideProfileFromFolds,
  fitAccountProfile,
  fitAllocationModel,
  glmWeights,
  prepareBacktest,
  profileRate,
  profileWeights,
  scoreBacktest,
  type BacktestFold
} from "../src/lib/performance/allocationModel";
import { DEFAULT_ENGINE_PARAMS, diffFromDefaults, mergeEngineParams } from "../src/lib/scheduling/engineParams";
import { resolveCampBucketType } from "../src/lib/campaignDays";
import { eachDay } from "../src/lib/dateUtils";
import { LiveSession } from "../src/types";

const P = DEFAULT_ENGINE_PARAMS;
const bucketOf = (d: string) => resolveCampBucketType(d, "TikTok");
let seq = 0;
function ca(date: string, startTime: string, hours: number, gmvPerHour: number, extra: Partial<LiveSession> = {}): LiveSession {
  seq++;
  const h = Number(startTime.slice(0, 2)) + hours;
  return {
    id: `s${seq}`, title: "", brandId: "b", brandName: "B", shopTikTokHandle: "", monthPublished: true, studioId: "", studioName: "",
    hostId: "", hostName: "", assistantName: "", coHostName: "", platform: "TikTok", date, startTime,
    endTime: `${String(Math.floor(h) % 24).padStart(2, "0")}:00`, status: "Completed", targetGmv: 0, actualGmv: gmvPerHour * hours,
    totalOrders: 10, avgWatchTimeSeconds: 0, peakViewers: 0, totalViews: 1000, ctrAvg: 0, cvrAvg: 0, liveDurationMinutes: hours * 60, ...extra
  } as LiveSession;
}

// Nhiễu xác định (không dùng random) để test lặp lại.
const wob = (i: number) => 1 + (((i * 7919) % 11) - 5) * 0.015;

// Thế giới giả có sẵn đáp án: D-Day ×1.3, ngày thường ca 11h ×0.8 / ca 20h ×1.1; ngày 1/2/3 của Mid-Month/Pay Day = 1.35/0.95/0.7.
function world(months: string[], platform: "TikTok" | "Shopee" = "TikTok"): LiveSession[] {
  const out: LiveSession[] = [];
  let i = 0;
  for (const m of months) {
    for (const d of eachDay(`${m}-01`, `${m}-28`)) {
      const b = bucketOf(d);
      const posMult = b === "midmonth" || b === "payday" ? [1.35, 0.95, 0.7][Number(d.slice(8)) - (b === "midmonth" ? 13 : 23)] : 1;
      const bucketMult = b === "dday" ? 1.3 : 1;
      for (const [start, bandMult] of [["11:00", 0.8], ["20:00", 1.1]] as const) {
        i++;
        out.push(ca(d, start, 3, 20e6 * bucketMult * posMult * bandMult * wob(i), { platform }));
      }
    }
  }
  return out;
}

describe("khung giờ", () => {
  test("theo giờ bắt đầu, 18h là Tối vàng, 21h trở đi và 0–6h là Đêm", () => {
    expect([ "08:30", "10:59", "11:00", "13:59", "14:00", "17:59", "18:00", "20:59", "21:00", "23:30", "00:30", "05:59"].map(allocBand)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4]);
  });
});

describe("fitAllocationModel", () => {
  const hist = world(["2026-06", "2026-07", "2026-08"]);
  test("học lại đúng chiều của các hệ số trong thế giới giả", () => {
    const m = fitAllocationModel(hist, "2026-09", { ...P, allocRidge: 0.5 })!;
    expect(m).not.toBeNull();
    expect(m.bucket.dday).toBeGreaterThan(1.15);
    expect(m.bucket.dday).toBeLessThan(1.45);
    expect(m.band[1]).toBeLessThan(m.band[3]); // trưa yếu hơn tối vàng
    expect(m.band[1]).toBeLessThan(0.95);
    expect(m.band[3]).toBeGreaterThan(1.02);
    expect(m.pos[0]).toBeGreaterThan(m.pos[1]);
    expect(m.pos[1]).toBeGreaterThan(m.pos[2]);
    expect(m.months).toEqual(["2026-06", "2026-07", "2026-08"]);
  });
  test("hệ số khung và vị trí chuẩn hoá về trung bình theo giờ = 1 (ra gần 1 khi tắt)", () => {
    const off = fitAllocationModel(hist, "2026-09", { ...P, allocUseBand: false, allocUseCampPos: false })!;
    expect(off.band.every((v) => v === 1)).toBe(true);
    expect(off.pos.every((v) => v === 1)).toBe(true);
  });
  test("chưa đủ tháng ⇒ null; nới allocMinMonths thì có", () => {
    const one = world(["2026-08"]);
    expect(fitAllocationModel(one, "2026-09", P)).toBeNull();
    expect(fitAllocationModel(one, "2026-09", { ...P, allocMinMonths: 1 })).not.toBeNull();
  });
  test("không dùng ca từ chính tháng đang lập hay sau đó (không rò rỉ tương lai)", () => {
    const a = fitAllocationModel(hist, "2026-08", P)!;
    expect(a.months).toEqual(["2026-06", "2026-07"]);
  });
  test("bỏ ca bị loại khỏi báo cáo, ca chưa xong, ca GMV 0", () => {
    const dirty = [
      ...hist,
      ca("2026-08-05", "20:00", 3, 999e6, { excludedFromReports: true }),
      ca("2026-08-06", "20:00", 3, 999e6, { status: "Upcoming" }),
      ca("2026-08-07", "20:00", 3, 0)
    ];
    const clean = fitAllocationModel(hist, "2026-09", P)!;
    const m = fitAllocationModel(dirty, "2026-09", P)!;
    expect(m.sessions).toBe(clean.sessions);
    expect(m.bucket.dday).toBeCloseTo(clean.bucket.dday, 6);
  });
  test("ridge lớn kéo hệ số về 1", () => {
    const loose = fitAllocationModel(hist, "2026-09", { ...P, allocRidge: 0.1 })!;
    const tight = fitAllocationModel(hist, "2026-09", { ...P, allocRidge: 200 })!;
    expect(Math.abs(tight.bucket.dday - 1)).toBeLessThan(Math.abs(loose.bucket.dday - 1));
  });
});

describe("trọng số chia target", () => {
  const hist = world(["2026-06", "2026-07", "2026-08"]);
  // Tháng 10: D-Day 8–10, Mid-Month 13–15, Pay Day 23–25.
  const slots = [
    { date: "2026-10-10", startTime: "11:00", endTime: "14:00" },
    { date: "2026-10-10", startTime: "18:00", endTime: "21:00" },
    { date: "2026-10-13", startTime: "20:00", endTime: "23:00" },
    { date: "2026-10-15", startTime: "20:00", endTime: "23:00" },
    { date: "2026-10-20", startTime: "20:00", endTime: "23:00" },
    { date: "2026-10-20", startTime: "21:00", endTime: "00:30" }
  ];
  const m = fitAllocationModel(hist, "2026-10", { ...P, allocRidge: 0.5 })!;
  const w = glmWeights(slots, m, bucketOf);

  test("ca trưa D-Day thấp hơn ca tối D-Day (cách cũ cho hai ca này bằng nhau)", () => {
    expect(w[0]).toBeLessThan(w[1] * 0.9);
  });
  test("ngày 1 của Mid-Month cao hơn ngày 3 cùng khung", () => {
    expect(w[2]).toBeGreaterThan(w[3] * 1.3);
  });
  test("ca qua nửa đêm tính đủ giờ (3,5h chứ không âm)", () => {
    expect(w[5]).toBeGreaterThan(0);
  });
  test("ngày camp nhập tay ngoài lịch cố định: vị trí xếp theo thứ tự ngày trong lưới", () => {
    const manual = [
      { date: "2026-10-18", startTime: "20:00", endTime: "23:00" },
      { date: "2026-10-19", startTime: "20:00", endTime: "23:00" },
      { date: "2026-10-20", startTime: "20:00", endTime: "23:00" }
    ];
    const ww = glmWeights(manual, m, (d) => (d >= "2026-10-18" && d <= "2026-10-20" ? "midmonth" : "daily"));
    expect(ww[0]).toBeGreaterThan(ww[1]);
    expect(ww[1]).toBeGreaterThan(ww[2]);
  });

  test("allocator trộn: share=1 ra đúng v2, share=0 ra đúng cách cũ, tổng luôn 1", () => {
    // Tắt sàn ngày Campaign: phép trộn phải ra đúng nguồn, còn sàn là bước vận hành sau đó (describe riêng bên dưới).
    const P0 = { ...P, allocFloorDday: 0, allocFloorMidmonth: 0, allocFloorPayday: 0 };
    const a1 = buildAllocator(hist, "2026-10", { ...P0, allocEnsembleShare: 1 })!;
    const a0 = buildAllocator(hist, "2026-10", { ...P0, allocEnsembleShare: 0 })!;
    const w1 = allocatorWeights(a1, slots, bucketOf);
    const w0 = allocatorWeights(a0, slots, bucketOf);
    expect(w1.blended).toEqual(w1.glm);
    expect(w0.blended).toEqual(w0.old);
    for (const x of [w1.blended, w0.blended, allocatorWeights(buildAllocator(hist, "2026-10", P0)!, slots, bucketOf).blended]) {
      expect(x.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 9);
    }
  });
  test("thiếu một nguồn thì dùng nguồn còn lại; thiếu cả hai ⇒ null", () => {
    const thin = world(["2026-08"]);
    expect(buildAllocator(thin, "2026-09", P)).toBeNull();
    const a = buildAllocator(thin, "2026-09", { ...P, allocMinMonths: 1, allocFloorDday: 0, allocFloorMidmonth: 0, allocFloorPayday: 0 })!;
    expect(a.glm).not.toBeNull();
    expect(a.old).toBeNull();
    expect(allocatorWeights(a, slots, bucketOf).blended).toEqual(allocatorWeights(a, slots, bucketOf).glm);
  });
  test("mảng ca lẫn hai sàn bị chặn (luật không cộng số hiệu suất giữa TikTok và Shopee)", () => {
    const mixed = [...hist.slice(0, 3), ca("2026-08-02", "20:00", 3, 1e6, { platform: "Shopee" })];
    expect(() => buildAllocator(mixed, "2026-09", P)).toThrow(/lẫn TikTok và Shopee/);
  });
});

describe("backtest", () => {
  const all = world(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
  test("fold chỉ dùng tháng trước, mô hình v2 thắng chia theo giờ trong thế giới có cấu trúc", () => {
    const prep = prepareBacktest(all, 2);
    expect(prep.map((f) => f.month)).toEqual(["2026-07", "2026-08", "2026-09"]);
    for (const f of prep) expect(f.hist.every((s) => s.date < `${f.month}-01`)).toBe(true);
    const r = scoreBacktest(prep, P, "2026-12-31");
    expect(r.folds).toHaveLength(3);
    for (const k of ALLOC_METHODS) expect(r.pooled[k]).not.toBeNull();
    expect(r.pooled.glm!.slot).toBeLessThan(r.pooled.hours!.slot * 0.6);
    expect(r.pooled.v2!.slot).toBeLessThan(r.pooled.hours!.slot);
    expect(r.pooled.v2!.day).toBeLessThanOrEqual(r.pooled.v2!.slot + 1e-9); // gộp theo ngày không thể tệ hơn theo ca
  });
  test("thiếu lịch sử thì không có fold; tháng còn dở được đánh dấu", () => {
    expect(prepareBacktest(world(["2026-08", "2026-09"]), 2)).toEqual([]);
    const r = scoreBacktest(prepareBacktest(all, 2), P, "2026-09-10");
    expect(r.folds.map((f) => f.partial)).toEqual([false, false, true]);
  });
  test("vặn tham số đổi kết quả: tắt khung + tắt vị trí làm v2 riêng tệ đi", () => {
    const prep = prepareBacktest(all, 2);
    const on = scoreBacktest(prep, { ...P, allocEnsembleShare: 1 }, "2026-12-31").pooled.v2!.slot;
    const off = scoreBacktest(prep, { ...P, allocEnsembleShare: 1, allocUseBand: false, allocUseCampPos: false }, "2026-12-31").pooled.v2!.slot;
    expect(off).toBeGreaterThan(on);
  });
});

describe("tham số engine lưu ở DB", () => {
  test("khoá alloc* có mặc định, đi qua diff/merge, bỏ giá trị sai kiểu", () => {
    const changed = { ...P, allocEnsembleShare: 0.8, allocUseBand: false };
    expect(diffFromDefaults(changed)).toEqual({ allocEnsembleShare: 0.8, allocUseBand: false });
    const back = mergeEngineParams({ allocEnsembleShare: 0.8, allocUseBand: false, allocRidge: "x", allocMinMonths: null });
    expect(back.allocEnsembleShare).toBe(0.8);
    expect(back.allocUseBand).toBe(false);
    expect(back.allocRidge).toBe(P.allocRidge);
    expect(back.allocMinMonths).toBe(P.allocMinMonths);
  });
});

describe("hệ số T7–CN ngày Daily (allocUseWeekend, 08/11)", () => {
  // Thế giới giả: ngày Daily T7–CN bán ×1,3; ngày Campaign không đổi theo thứ.
  const isWe = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00`).getDay());
  const hist = world(["2026-06", "2026-07", "2026-08"]).map((s) =>
    bucketOf(s.date) === "daily" && isWe(s.date) ? { ...s, actualGmv: s.actualGmv * 1.3 } : s
  );
  const slots = [
    { date: "2026-09-04", startTime: "20:00", endTime: "23:00" }, // T6 Daily
    { date: "2026-09-05", startTime: "20:00", endTime: "23:00" }, // T7 Daily
    { date: "2026-09-09", startTime: "20:00", endTime: "23:00" } // 9/9 D-Day
  ];
  test("tắt (mặc định) ⇒ ×1 và T7 = T6", () => {
    expect(P.allocUseWeekend).toBe(false);
    const m = fitAllocationModel(hist, "2026-09", P)!;
    expect(m.weekend).toBe(1);
    const w = glmWeights(slots, m, bucketOf);
    expect(w[1]).toBeCloseTo(w[0], 9);
  });
  test("bật, co thấp ⇒ học lại ~×1,3; co rất cao ⇒ về gần 1", () => {
    const m = fitAllocationModel(hist, "2026-09", { ...P, allocUseWeekend: true, allocWeekendRidge: 0.5 })!;
    expect(m.weekend).toBeGreaterThan(1.2);
    expect(m.weekend).toBeLessThan(1.4);
    expect(m.weekendSessions.weekend).toBeGreaterThan(0);
    const tight = fitAllocationModel(hist, "2026-09", { ...P, allocUseWeekend: true, allocWeekendRidge: 1e5 })!;
    expect(tight.weekend).toBeLessThan(1.02);
  });
  test("bật ⇒ cả hai nửa của phần trộn đều nhân hệ số T7–CN; ngày Campaign không đổi", () => {
    const prm = { ...P, allocUseWeekend: true, allocWeekendRidge: 0.5 };
    for (const share of [0, 1]) {
      const a = buildAllocator(hist, "2026-09", { ...prm, allocEnsembleShare: share })!;
      const w = allocatorWeights(a, slots, bucketOf).blended;
      expect(w[1] / w[0]).toBeGreaterThan(1.2);
    }
    const g = glmWeights(slots, fitAllocationModel(hist, "2026-09", prm)!, bucketOf);
    const g0 = glmWeights(slots, fitAllocationModel(hist, "2026-09", P)!, bucketOf);
    expect(g[1] / g[2]).toBeGreaterThan(1.2 * (g0[1] / g0[2])); // T7 Daily tăng so với D-Day; ngày Campaign không nhân hệ số
  });
});

// Sàn target ngày Campaign (15/11) — luật vận hành: ngày camp phải nhận target/giờ cao hơn ngày thường dù lịch sử nói ngược lại.
describe("applyCampFloor", () => {
  const bucketOf = (d: string) => resolveCampBucketType(d, "TikTok", {});
  const H = 3;
  const mk = (date: string) => ({ date, startTime: "18:00", endTime: "21:00" });
  // 2026-09: 7-9 là D-Day (9.9), 13-15 Mid-Month, 23-25 Pay Day.
  const slots = [mk("2026-09-01"), mk("2026-09-02"), mk("2026-09-03"), mk("2026-09-09"), mk("2026-09-14"), mk("2026-09-24")];
  const rateOf = (w: number[]) => {
    const g: Record<string, { t: number; h: number }> = {};
    slots.forEach((s, i) => { const b = bucketOf(s.date); (g[b] ??= { t: 0, h: 0 }); g[b].t += w[i]; g[b].h += H; });
    const d = g.daily.t / g.daily.h;
    return Object.fromEntries(Object.entries(g).map(([b, v]) => [b, v.t / v.h / d]));
  };
  const flat = slots.map(() => 1 / slots.length); // lịch sử "ngày camp bằng ngày thường"

  test("nâng đúng tới sàn, không vượt, tổng không đổi", () => {
    const w = applyCampFloor(flat, slots, bucketOf, { dday: 1.5, midmonth: 1.2, payday: 1.2 });
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    const r = rateOf(w);
    expect(r.dday).toBeCloseTo(1.5, 3);
    expect(r.midmonth).toBeCloseTo(1.2, 3);
    expect(r.payday).toBeCloseTo(1.2, 3);
  });
  test("nhóm đã trên sàn thì giữ nguyên", () => {
    const strong = [1, 1, 1, 9, 1, 1].map((v) => v / 14);
    const w = applyCampFloor(strong, slots, bucketOf, { dday: 1.5, midmonth: 0, payday: 0 });
    expect(w).toEqual(strong);
  });
  test("sàn = 0 hoặc không có ngày thường ⇒ không đụng vào", () => {
    expect(applyCampFloor(flat, slots, bucketOf, {})).toEqual(flat);
    const campOnly = [mk("2026-09-09"), mk("2026-09-14")];
    const w2 = [0.5, 0.5];
    expect(applyCampFloor(w2, campOnly, bucketOf, { dday: 1.5, midmonth: 1.2, payday: 1.2 })).toEqual(w2);
  });
  test("không rút ngày thường quá một nửa dù sàn đặt rất cao", () => {
    const w = applyCampFloor(flat, slots, bucketOf, { dday: 50, midmonth: 50, payday: 50 });
    const daily = w[0] + w[1] + w[2];
    expect(daily).toBeGreaterThan((3 / 6) * 0.5 - 1e-9);
  });
});

// ---------------------------------------------------------------------------
// Hồ sơ account (01/12/2026) — GMV/giờ thật theo từng ngày trong đợt + cổng chọn theo kênh
// ---------------------------------------------------------------------------
describe("hồ sơ account", () => {
  // Thế giới giả: ngày đôi (ngày 3 của D-Day) bán ×3,5 ngày thường, hai ngày trước ×1,2 — v2 chỉ có hệ số D-Day chung nên không thấy.
  function dworld(months: string[]): LiveSession[] {
    const out: LiveSession[] = [];
    let i = 0;
    for (const m of months) {
      for (const d of eachDay(`${m}-01`, `${m}-28`)) {
        const info = resolveCampBucketType(d, "TikTok") === "dday" ? Number(d.slice(8)) - (Number(m.slice(5)) - 2) : -1;
        const mult = info === 2 ? 3.5 : info >= 0 ? 1.2 : 1;
        i++;
        out.push(ca(d, "20:00", 3, 20e6 * mult * wob(i)));
      }
    }
    return out;
  }
  const hist = dworld(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
  const noFloor = { ...P, allocFloorDday: 0, allocFloorMidmonth: 0, allocFloorPayday: 0 };

  test("lớp ngày đôi có GMV/giờ cao hơn hẳn hai ngày trước, ngày thường ở mức nền", () => {
    const m = fitAccountProfile(hist, "2026-10", { ...P, allocProfileShrinkH: 0 })!;
    expect(m).not.toBeNull();
    const daily = profileRate(m, "daily", 0);
    expect(profileRate(m, "dday", 2) / daily).toBeGreaterThan(3);
    expect(profileRate(m, "dday", 2) / daily).toBeLessThan(4);
    expect(profileRate(m, "dday", 1) / daily).toBeGreaterThan(1.1);
    expect(profileRate(m, "dday", 1) / daily).toBeLessThan(1.3);
  });
  test("ít lịch sử thì không lập hồ sơ; chỉ dùng tháng TRƯỚC tháng lập kế hoạch", () => {
    expect(fitAccountProfile(dworld(["2026-08"]), "2026-09", P)).toBeNull();
    const m = fitAccountProfile(hist, "2026-07", P)!;
    expect(m.months).toEqual(["2026-05", "2026-06"]);
  });
  test("trọng số ca: ngày đôi nặng gấp ~3 ngày liền trước; ngày camp ngoài lịch cố định xếp theo thứ tự ngày", () => {
    const m = fitAccountProfile(hist, "2026-10", { ...P, allocProfileShrinkH: 0 })!;
    const slots = ["2026-10-08", "2026-10-09", "2026-10-10"].map((date) => ({ date, startTime: "20:00", endTime: "23:00" }));
    const w = profileWeights(slots, m, bucketOf);
    expect(w[2] / w[1]).toBeGreaterThan(2.5);
    expect(w[2] / w[1]).toBeLessThan(3.5);
    // Khung D-Day nhập tay 20–22/10: ngày thứ ba của khung vẫn là "ngày đôi".
    const manual = ["2026-10-20", "2026-10-21", "2026-10-22"].map((date) => ({ date, startTime: "20:00", endTime: "23:00" }));
    const wm = profileWeights(manual, m, () => "dday");
    expect(wm[2] / wm[1]).toBeGreaterThan(2.5);
  });
  test("cổng: tắt / ép bật / thiếu tháng thử / thắng ít tháng / thắng nhưng chưa đủ biên / thắng đủ", () => {
    const fold = (month: string, v2: number, profile: number): BacktestFold => ({ month, sessions: 50, historyMonths: 3, partial: false, slot: { hours: null, old: null, glm: null, v2, profile }, day: { hours: null, old: null, glm: null, v2, profile } });
    const win4 = [fold("2026-06", 0.45, 0.38), fold("2026-07", 0.5, 0.4), fold("2026-08", 0.4, 0.37), fold("2026-09", 0.42, 0.35)];
    expect(decideProfileFromFolds(win4, { ...P, allocProfileMode: 0 }).use).toBe(false);
    expect(decideProfileFromFolds([], { ...P, allocProfileMode: 2 }).use).toBe(true);
    expect(decideProfileFromFolds([fold("2026-06", 0.5, 0.3)], P).use).toBe(false); // 1 tháng < 2 tháng thử tối thiểu
    const g = decideProfileFromFolds(win4, P);
    expect(g.use).toBe(true);
    expect(g.wins).toBe(4);
    expect(decideProfileFromFolds([fold("a", 0.4, 0.3), fold("b", 0.4, 0.45), fold("c", 0.4, 0.45)], P).use).toBe(false); // thắng 1/3
    expect(decideProfileFromFolds([fold("a", 0.4, 0.39), fold("b", 0.4, 0.39)], P).use).toBe(false); // thắng 2/2 nhưng chỉ ~1 điểm %
    expect(decideProfileFromFolds([fold("a", 0.4, 0.39), fold("b", 0.4, 0.39)], { ...P, allocProfileMargin: 0.005 }).use).toBe(true);
  });
  test("buildAccountAllocator: chế độ tự chọn dùng hồ sơ ở thế giới có ngày đôi; chế độ 0 giữ v2; ép bật luôn dùng", () => {
    const slots = ["2026-10-08", "2026-10-09", "2026-10-10"].map((date) => ({ date, startTime: "20:00", endTime: "23:00" }));
    const auto = buildAccountAllocator(hist, "2026-10", noFloor)!;
    expect(auto.useProfile).toBe(true);
    const wa = allocatorWeights(auto, slots, bucketOf);
    expect(wa.source).toBe("profile");
    expect(wa.blended[2]).toBeGreaterThan(wa.blended[1] * 1.5); // co giờ ảo làm yếu tín hiệu khi mỗi lớp mới có ~15 giờ
    expect(wa.blended.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    const off = buildAccountAllocator(hist, "2026-10", { ...noFloor, allocProfileMode: 0 })!;
    expect(off.useProfile).toBe(false);
    expect(allocatorWeights(off, slots, bucketOf).source).toBe("v2");
    const forced = buildAccountAllocator(world(["2026-08", "2026-09"]), "2026-10", { ...noFloor, allocProfileMode: 2 })!;
    expect(forced.useProfile).toBe(true);
  });
  test("kênh chưa đủ tháng thử: dùng v2 và nói rõ lý do", () => {
    const a = buildAccountAllocator(dworld(["2026-08", "2026-09"]), "2026-10", { ...noFloor, allocMinMonths: 1 })!;
    expect(a.useProfile).toBe(false);
    expect(a.gate?.reason).toMatch(/Chưa đủ tháng/);
  });
  test("backtest có cột hồ sơ; sàn camp vẫn áp lên hồ sơ", () => {
    const r = scoreBacktest(prepareBacktest(hist, 2), noFloor, "2026-12-31");
    expect(r.pooled.profile!.slot).toBeLessThan(r.pooled.v2!.slot);
  });
  test("tham số hồ sơ có mặc định, đi qua diff/merge", () => {
    expect(P.allocProfileMode).toBe(1);
    expect(diffFromDefaults({ ...P, allocProfileMode: 2, allocProfileShrinkH: 8 })).toEqual({ allocProfileMode: 2, allocProfileShrinkH: 8 });
    expect(mergeEngineParams({ allocProfileMargin: 0.05, allocProfileMinFolds: "x" }).allocProfileMargin).toBe(0.05);
    expect(mergeEngineParams({ allocProfileMinFolds: "x" }).allocProfileMinFolds).toBe(P.allocProfileMinFolds);
  });
});
