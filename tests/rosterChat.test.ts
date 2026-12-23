// Trợ lý lịch của Điều Phối Lịch Live (Đợt 1, 02/12/2026): công cụ đọc lịch chạy ở trình duyệt, đặc tả dùng chung với server.
// Chạy: npx vitest run tests/rosterChat.test.ts
import { describe, expect, test, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const R = await import("../src/lib/roster/rules");
const C = await import("../src/lib/roster/candidates");
const Proposal = await import("../src/lib/roster/chat/proposal");
const RuleProposal = await import("../src/lib/roster/chat/ruleProposal");
const Tools = await import("../src/lib/roster/chat/tools");
const Specs = await import("../src/lib/roster/chat/toolSpecs");
const Server = await import("../src/server/rosterChat");
import type { LiveSession, ShiftRegistration, ShiftSlot, Talent } from "../src/types";
import type { PersonLoad } from "../src/lib/roster/monthPlanner";

const MONTH = "2026-10";
const TODAY = "2026-10-13";
const ca = (id: string, over: Partial<LiveSession> = {}): LiveSession =>
  ({
    id,
    brandId: "crocs",
    brandName: "CROCS",
    platform: "TikTok",
    studioId: "r-crocs",
    studioName: "CROCS",
    date: "2026-10-13",
    startTime: "10:00",
    endTime: "13:00",
    status: "Upcoming",
    hostId: "toan",
    hostName: "Thái Toàn",
    coHostId: "giang",
    coHostName: "Trà Giang",
    actualGmv: 0,
    totalViews: 0,
    dataSource: "manual",
    ...over
  }) as LiveSession;
const slot = (id: string, over: Partial<ShiftSlot> = {}): ShiftSlot => ({
  id,
  date: "2026-10-14",
  startTime: "19:00",
  endTime: "22:00",
  brandId: "jockey",
  brandName: "JOCKEY",
  platform: "TikTok",
  studioId: "r-jockey",
  studioName: "JOCKEY",
  notes: "",
  status: "open",
  ...over
});
const tal = (id: string, name: string, over: Partial<Talent> = {}): Talent => ({ id, name, nickname: name, role: "Host", ratePerHour: 777, assistantRatePerHour: 0, ratePerSession: 0, phone: "0900000000", ...over }) as Talent;
const talents = [tal("toan", "Toàn"), tal("giang", "Giang"), tal("binh", "Bình"), tal("hue", "Huệ"), tal("thao1", "Thảo A", { name: "Nguyễn Thị Thảo" }), tal("thao2", "Thảo B", { name: "Nguyễn Phương Thảo" })];
const nameOf = (id: string) => talents.find((t) => t.id === id)?.nickname ?? "?";

const sessions: LiveSession[] = [
  ca("s1"), // 13/10 CROCS toan + giang
  ca("s2", { date: "2026-10-15", coHostId: undefined, coHostName: undefined }), // thiếu trợ
  ca("s3", { brandId: "jockey", brandName: "JOCKEY", studioId: "r-jockey", date: "2026-10-14", startTime: "20:00", endTime: "23:00", hostId: "binh", coHostId: undefined, coHostName: undefined })
];
const slots: ShiftSlot[] = [slot("o1"), slot("o2", { date: "2026-10-16", brandId: "crocs", brandName: "CROCS", studioId: "r-crocs" })];
const regs: ShiftRegistration[] = [
  { id: "r1", slotId: "o1", talentId: "binh", registeredAt: "x" }, // binh đã đứng ca s3 trùng giờ ⇒ bị chặn
  { id: "r2", slotId: "o1", talentId: "toan", registeredAt: "x" }
];
const load = (id: string, hours: number, max: number, over: Partial<PersonLoad> = {}): PersonLoad =>
  ({ talentId: id, role: "host", fixedHours: hours, draftHours: 0, pastHours: 0, plannedHours: 0, hours, min: 8, max, shifts: 2, registered: 0, registeredHours: 0, cost: 123456, costMissing: false, status: hours > max ? "over" : hours < 8 ? "below" : "ok", ...over }) as PersonLoad;
const workload: PersonLoad[] = [load("toan", 12, 20, { registered: 2, registeredHours: 6 }), load("giang", 40, 30), load("binh", 3, 30, { registered: 3, registeredHours: 20 }), load("hue", 20, 30)];

function data() {
  const shifts = R.buildRosterShifts(sessions, slots, [{ slotId: "o2", hostId: "giang" }], regs, "2026-10-05", "2026-11-02");
  const fam = C.buildFamiliarity(sessions, "2026-10-12");
  const ctx = { shifts, rules: R.DEFAULT_ROSTER_RULES, weekStart: "2026-10-12", fam, talents, history: [], mode: "balance", nameOf } as import("../src/lib/roster/candidates").RankContext;
  return {
    today: TODAY,
    month: MONTH,
    scopeLabel: "cả tháng 10",
    shifts,
    ctx,
    familiar: () => 1,
    talents,
    nameOf,
    brandName: (id: string) => id.toUpperCase(),
    workload,
    monthRules: [] as import("../src/lib/roster/monthRules").MonthRule[],
    brands: [{ id: "crocs", name: "CROCS", platforms: ["TikTok", "Shopee"] }, { id: "jockey", name: "JOCKEY", platforms: ["TikTok"] }],
    rulesLoaded: true,
    autoMax: () => 0
  };
}
/** Phần test đọc tới trong kết quả công cụ (JSON trả cho AI). Công cụ trả gì thì khai ở đây, không dùng any. */
interface ToolRow {
  ma: string; ngay: string; host: string; nguoi: string; loi: string; ly_do: string; ly_do_loai: string;
  tong_gio: number; toi_da: number; gio_thang: number; tran_gio: number; gio_tuan_sau_ca: number; da_dang_ky: boolean;
  thay_nhap_cua: string; truoc: string; sau: string; canh_bao: string[]; de_xuat: ToolRow[]; bi_chan: ToolRow[];
}
interface ToolOut {
  loi?: string; ket_qua: string; can_hoi_lai?: unknown; khong_thay_nguoi?: string; ghi_chu_pham_vi?: string; con_lai?: unknown;
  so_ca: number; da_cong_bo: number; nhap: number; mo_chua_xep: number; ca_thieu_host: number; ca_thieu_tro: number; tong_khop: number;
  nguoi: string; ca_dang_dung: number; tong_gio: number; he_so_gini: number; nguong_dung: string; cao_nhat: unknown; ba_nguoi_nhieu_nhat_chiem: string;
  ca: ToolRow[]; khoi_luong: ToolRow[]; vuot_tran: ToolRow[]; duoi_toi_thieu: ToolRow[]; dang_ky_nhieu_xep_it: ToolRow[];
  lech_nhieu_so_voi_trung_binh: ToolRow[]; ba_nguoi_nhieu_gio_nhat: ToolRow[]; ba_nguoi_it_gio_nhat: ToolRow[]; tung_nguoi: ToolRow[];
  hop_le: ToolRow[]; bi_loai: ToolRow[];
}
const run = (name: string, input: unknown = {}) => Tools.createRosterToolRuntime(data()).run(name, input) as unknown as ToolOut;

describe("đặc tả công cụ dùng chung với server", () => {
  test("mọi công cụ trong đặc tả đều có bộ chạy, và ngược lại công cụ lạ thì báo lỗi", () => {
    const rt = Tools.createRosterToolRuntime(data());
    for (const spec of Specs.ROSTER_TOOL_SPECS) {
      const input = spec.name === "bao_cao_nguoi" ? { nguoi: "toan" } : spec.name === "cong_bang_gio" ? { vai: "host" } : spec.name === "ung_vien" ? { ma_ca: [], vai: "host" } : {};
      expect(() => rt.run(spec.name, input), spec.name).not.toThrow();
      expect(spec.input_schema.additionalProperties).toBe(false);
    }
    expect(() => rt.run("xoa_lich", {})).toThrow();
  });

  test("model: Claude Sonnet/Opus (đã bỏ Haiku) + Gemini Flash/Flash-Lite; giá chỉ có cho Claude", () => {
    expect(Object.keys(Specs.ROSTER_CHAT_MODELS).sort()).toEqual(["flash", "flash_lite", "opus", "sonnet"]);
    expect(Object.keys(Specs.ROSTER_CHAT_PRICE).sort()).toEqual(["opus", "sonnet"]);
    expect(Specs.ROSTER_CHAT_MODELS.sonnet).toBe("claude-sonnet-5-5");
    expect(Specs.ROSTER_CHAT_MODELS.opus).toBe("claude-opus-5-5");
    // 1 triệu token vào + 1 triệu ra: Sonnet 2 + 10 USD.
    expect(Server.rosterChatCost("sonnet", { input_tokens: 1e6, output_tokens: 1e6 })).toBeCloseTo(12);
    expect(Server.rosterChatCost("opus", { cache_read_input_tokens: 1e6 })).toBeCloseTo(0.2);
  });

  test("đặc tả không có công cụ ghi và lời dặn cấm nói đã xếp", () => {
    expect(Specs.ROSTER_TOOL_SPECS.map((s) => s.name).sort()).toEqual(["bao_cao_nguoi", "cong_bang_gio", "de_xuat_luat", "de_xuat_xep", "hien_ca", "tim_ca", "tong_quan", "ung_vien"]);
    expect(Specs.ROSTER_CHAT_RULES).toContain("KHÔNG ghi được");
  });
});

describe("tong_quan / tim_ca", () => {
  test("đếm ca thiếu host, thiếu trợ, nháp, ca mở chưa xếp", () => {
    const r = run("tong_quan");
    expect(r.so_ca).toBe(5);
    expect(r.da_cong_bo).toBe(3);
    expect(r.nhap).toBe(1); // o2 có host nháp
    expect(r.mo_chua_xep).toBe(1); // o1
    expect(r.ca_thieu_host).toBe(1); // chỉ o1 chưa có host
    expect(r.ca_thieu_tro).toBe(4); // s2, s3, o1, o2
  });

  test("lọc theo thiếu người, trạng thái, người và brand (không phân biệt dấu/hoa thường)", () => {
    expect(run("tim_ca", { thieu: "host" }).tong_khop).toBe(1);
    expect(run("tim_ca", { trang_thai: "nhap" }).ca[0].host).toBe("Giang");
    expect(run("tim_ca", { nguoi: "binh" }).tong_khop).toBe(1);
    expect(run("tim_ca", { brand: "JOCKEY", thieu: "tro" }).tong_khop).toBe(2); // s3 + o1
    expect(run("tim_ca", { nguoi: "thảo" }).can_hoi_lai).toBeDefined(); // hai người Thảo ⇒ hỏi lại, không đoán
    expect(run("tim_ca", { nguoi: "không có ai" }).khong_thay_nguoi).toBe("không có ai");
  });

  test("hỏi thiếu người không nêu ngày ⇒ chỉ tính từ hôm nay, giống nút 'Ca thiếu người'; muốn ca đã qua phải nêu tu_ngay", () => {
    const rt = Tools.createRosterToolRuntime({ ...data(), today: "2026-10-15" });
    const r = rt.run("tim_ca", { thieu: "bat_ky" }) as unknown as ToolOut;
    expect(r.ca.every((c) => c.ngay >= "2026-10-15")).toBe(true);
    expect(r.ghi_chu_pham_vi).toContain("2026-10-15");
    const all = rt.run("tim_ca", { thieu: "bat_ky", tu_ngay: "2026-10-01" }) as unknown as ToolOut;
    expect(all.tong_khop).toBeGreaterThan(r.tong_khop); // s3 (14/10, thiếu trợ) chỉ hiện khi xin rõ ca đã qua
    expect(all.ghi_chu_pham_vi).toBeUndefined();
    // Không lọc thiếu người thì vẫn trả đủ cả tháng như cũ.
    expect((rt.run("tim_ca", {}) as unknown as ToolOut).ghi_chu_pham_vi).toBeUndefined();
  });

  test("ca thật có mã ngắn ổn định giữa hai lần dựng, không có rate / chi phí / SĐT trong kết quả", () => {
    const a = run("tim_ca", {});
    const b = run("tim_ca", {});
    expect(a.ca.map((c) => c.ma)).toEqual(b.ca.map((c) => c.ma));
    expect(new Set(a.ca.map((c) => c.ma)).size).toBe(a.ca.length);
    const text = JSON.stringify([run("tong_quan"), a, run("bao_cao_nguoi", { nguoi: "toan" }), run("cong_bang_gio", { vai: "host" })]);
    expect(text).not.toContain("777");
    expect(text).not.toContain("0900000000");
    expect(text).not.toContain("123456");
  });
});

describe("bao_cao_nguoi / cong_bang_gio", () => {
  test("tên khớp nhiều người ⇒ hỏi lại; khớp một ⇒ báo cáo giờ + ca", () => {
    expect(run("bao_cao_nguoi", { nguoi: "thao" }).can_hoi_lai).toBeDefined();
    const r = run("bao_cao_nguoi", { nguoi: "Toàn" });
    expect(r.nguoi).toBe("Toàn");
    expect(r.khoi_luong[0].tong_gio).toBe(12);
    expect(r.khoi_luong[0].toi_da).toBe(20);
    expect(r.ca_dang_dung).toBe(2);
  });

  test("công bằng: vượt trần, dưới tối thiểu, đăng ký nhiều xếp ít, lệch so với trung bình nhóm", () => {
    const r = run("cong_bang_gio", { vai: "host" });
    expect(r.vuot_tran.map((x) => x.nguoi)).toEqual(["Giang"]);
    expect(r.duoi_toi_thieu.map((x) => x.nguoi)).toEqual(["Bình"]);
    expect(r.dang_ky_nhieu_xep_it.map((x) => x.nguoi)).toEqual(["Bình"]);
    expect(r.lech_nhieu_so_voi_trung_binh.map((x) => x.nguoi).sort()).toEqual(["Bình", "Giang"]);
    expect(r.tong_gio).toBe(75);
    expect(r.cao_nhat).toEqual({ nguoi: "Giang", gio: 40 });
    expect(r.ba_nguoi_nhieu_nhat_chiem).toBe("96% tổng giờ"); // (40+20+12)/75
    expect(r.he_so_gini).toBeGreaterThan(0);
    expect(r.he_so_gini).toBeLessThan(1);
    expect(r.nguong_dung).toContain("không phải luật app");
  });

  test("nhóm đông (27 người): có sẵn 3 người nhiều / ít giờ nhất và danh sách không bị cắt mất đuôi", () => {
    const many = Array.from({ length: 27 }, (_, i) => load(`p${i}`, i + 1, 40));
    const nm = (id: string) => `P${id.slice(1)}`;
    const rt = Tools.createRosterToolRuntime({ ...data(), workload: many, nameOf: nm });
    const r = rt.run("cong_bang_gio", { vai: "host" }) as unknown as ToolOut;
    expect(r.ba_nguoi_nhieu_gio_nhat.map((x) => x.nguoi)).toEqual(["P26", "P25", "P24"]);
    expect(r.ba_nguoi_it_gio_nhat.map((x) => x.nguoi)).toEqual(["P0", "P1", "P2"]);
    expect(r.tung_nguoi).toHaveLength(27);
    expect(r.con_lai).toBeUndefined();
  });

  test("nhóm trợ chưa có ai ⇒ nói thẳng, không bịa số", () => {
    expect(run("cong_bang_gio", { vai: "tro" }).ket_qua).toContain("Chưa có trợ");
  });
});

describe("ung_vien / hien_ca", () => {
  const o1 = () => run("tim_ca", { trang_thai: "mo_chua_xep" }).ca[0].ma as string;

  test("người đã đăng ký nhưng trùng giờ nằm ở bi_chan kèm lý do, không nằm trong de_xuat", () => {
    const r = run("ung_vien", { ma_ca: [o1()], vai: "host" });
    const c = r.ca[0];
    const proposed = c.de_xuat.map((x) => x.nguoi);
    expect(proposed).toContain("Toàn");
    expect(proposed).not.toContain("Bình");
    expect(c.bi_chan.map((x) => x.nguoi)).toEqual(["Bình"]);
    expect(c.bi_chan[0].ly_do).toBeTruthy();
    const toan = c.de_xuat.find((x) => x.nguoi === "Toàn")!;
    expect(toan.da_dang_ky).toBe(true);
    expect(toan.gio_thang).toBe(12);
    expect(toan.tran_gio).toBe(20);
  });

  test("mã sai và ca No Asst được xử lý rõ ràng", () => {
    expect(run("ung_vien", { ma_ca: ["zzz"], vai: "host" }).ca[0].loi).toContain("Không có ca này");
    expect(run("ung_vien", { ma_ca: [], vai: "host" }).loi).toBe("Thiếu mã ca");
  });

  test("hien_ca ghi nhớ khoá ca, bỏ mã sai", () => {
    const rt = Tools.createRosterToolRuntime(data());
    const code = (rt.run("tim_ca", {}) as unknown as ToolOut).ca[0].ma;
    expect(rt.run("hien_ca", { ma_ca: [code, "xxx"] })).toEqual({ da_hien: 1, ma_sai: ["xxx"] });
    expect(rt.shownKeys()).toHaveLength(1);
  });
});

describe("de_xuat_xep (Đợt 2): chỉ kiểm + gửi bảng, không ghi", () => {
  const rt = () => Tools.createRosterToolRuntime(data());
  const codes = (r: ReturnType<typeof rt>) => ({
    o1: (r.run("tim_ca", { trang_thai: "mo_chua_xep" }) as unknown as ToolOut).ca[0].ma,
    o2: (r.run("tim_ca", { trang_thai: "nhap" }) as unknown as ToolOut).ca[0].ma,
    s1: (r.run("tim_ca", { nguoi: "toan", tu_ngay: "2026-10-13", den_ngay: "2026-10-13" }) as unknown as ToolOut).ca[0].ma
  });

  test("dòng hợp lệ vào bảng; người trùng giờ, ca đã công bố, hai người một chỗ bị loại kèm lý do", () => {
    const r = rt();
    const c = codes(r);
    const res = r.run("de_xuat_xep", {
      dong: [
        { ma_ca: c.o1, vai: "host", nguoi: "Toàn", ly_do: "đã báo rảnh" },
        { ma_ca: c.o1, vai: "host", nguoi: "Huệ" },
        { ma_ca: c.o1, vai: "host", nguoi: "Bình" },
        { ma_ca: c.s1, vai: "host", nguoi: "Huệ" },
        { ma_ca: "zzz", vai: "host", nguoi: "Huệ" },
        { ma_ca: c.o1, vai: "host", nguoi: "Không ai" }
      ]
    }) as unknown as ToolOut;
    expect(res.hop_le.map((x) => x.nguoi)).toEqual(["Toàn"]);
    expect(res.hop_le[0].gio_tuan_sau_ca).toBeGreaterThan(0);
    const why = res.bi_loai.map((x) => x.ly_do_loai).join(" | ");
    expect(why).toContain("cùng một chỗ");
    expect(why).toContain("đã công bố");
    expect(why).toContain("Mã ca sai");
    expect(why).toContain("Không thấy người");
    expect(res.bi_loai.some((x) => x.nguoi === "Bình")).toBe(true); // trùng giờ ca s3
    expect(r.proposal().map((x) => `${x.talentName}:${x.role}`)).toEqual(["Toàn:host"]);
  });

  test("trợ chỉ nhận khi ca đã có host (kể cả host vừa đề xuất trong cùng bảng); thay nháp có ghi người bị thay", () => {
    const r = rt();
    const c = codes(r);
    const a = r.run("de_xuat_xep", { dong: [{ ma_ca: c.o1, vai: "tro", nguoi: "Huệ" }] }) as unknown as ToolOut;
    expect(a.bi_loai[0].ly_do_loai).toContain("chưa có host");
    expect(r.proposal()).toHaveLength(0);
    const b = r.run("de_xuat_xep", { dong: [{ ma_ca: c.o1, vai: "host", nguoi: "Toàn" }, { ma_ca: c.o1, vai: "tro", nguoi: "Huệ" }, { ma_ca: c.o2, vai: "host", nguoi: "Huệ" }] }) as unknown as ToolOut;
    expect(b.hop_le).toHaveLength(3);
    expect(b.hop_le.find((x) => x.ma === c.o2)!.thay_nhap_cua).toBe("Giang");
  });

  test("lần gọi sau thay hẳn bảng cũ; không có dòng nào ⇒ báo lỗi, không gửi bảng", () => {
    const r = rt();
    const c = codes(r);
    r.run("de_xuat_xep", { dong: [{ ma_ca: c.o1, vai: "host", nguoi: "Toàn" }] });
    r.run("de_xuat_xep", { dong: [{ ma_ca: c.o2, vai: "host", nguoi: "Huệ" }] });
    expect(r.proposal().map((x) => x.talentName)).toEqual(["Huệ"]);
    expect(r.run("de_xuat_xep", { dong: [] }).loi).toBeTruthy();
  });

  test("checkProposal chạy lại lúc Áp dụng: lịch đã đổi (ca có người đứng trùng) thì dòng bị loại, không ghi sai", () => {
    const d = data();
    const rt0 = Tools.createRosterToolRuntime(d);
    const c = codes(rt0);
    rt0.run("de_xuat_xep", { dong: [{ ma_ca: c.o1, vai: "host", nguoi: "Toàn" }] });
    const row = rt0.proposal()[0];
    const env = { shifts: d.shifts, ctx: d.ctx, talents, nameOf, today: TODAY };
    expect(Proposal.checkProposal(env, [{ key: row.key, role: "host", talentId: "toan" }]).ok).toHaveLength(1);
    // Người khác đã được xếp host vào ca đó trong lúc đọc.
    const changed = d.shifts.map((s) => (s.key === row.key ? { ...s, hostId: "hue", hostName: "Huệ" } : s));
    const again = Proposal.checkProposal({ ...env, shifts: changed, ctx: { ...d.ctx, shifts: changed } }, [{ key: row.key, role: "host", talentId: "toan" }]);
    expect(again.ok).toHaveLength(1); // thay nháp: vẫn hợp lệ, nhưng ghi rõ người bị thay
    expect(again.ok[0].replaces).toBe("Huệ");
    // Ca đã qua thì loại.
    expect(Proposal.checkProposal({ ...env, today: "2026-10-30" }, [{ key: row.key, role: "host", talentId: "toan" }]).rejected[0].why).toContain("đã qua");
  });
});

describe("de_xuat_luat (Đợt 3): đề xuất đổi luật giờ, người dùng duyệt mới lưu", () => {
  const MR = async () => (await import("../src/lib/roster/monthRules")).emptyMonthRule;
  const runWith = (over: Record<string, unknown>, input: unknown) => {
    const rt = Tools.createRosterToolRuntime({ ...data(), ...over });
    return { res: rt.run("de_xuat_luat", input) as unknown as ToolOut, rt };
  };

  test("dòng hợp lệ gộp thành luật mới (before/after đọc được), vai trợ ⇒ assistant, ghi nhận vào ruleProposal()", () => {
    const { res, rt } = runWith({}, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 60, nua_dau: 30, ca_dem: "no", brand: [{ ten: "croc", gio: 20 }], ly_do: "bận tháng này" }, { nguoi: "Giang", vai: "tro", tran_thang: 40 }] });
    expect(res.hop_le).toHaveLength(2);
    expect(res.hop_le[0].sau).toContain("≤60h/tháng");
    expect(res.hop_le[0].sau).toContain("không ca đêm");
    expect(res.hop_le[0].sau).toContain("CROCS");
    expect(res.hop_le[0].truoc).toBe("chưa đặt luật");
    expect(rt.ruleProposal().map((r) => r.role)).toEqual(["host", "assistant"]);
    expect(rt.ruleProposal()[0].rule.month).toBe(MONTH);
    expect(rt.ruleProposal()[0].rule.brands.crocs.hours).toBe(20);
  });

  test("loại: nửa đầu > trần tháng, trần brand > trần tháng, số vô lý, brand/người không rõ", () => {
    const { res, rt } = runWith({}, {
      dong: [
        { nguoi: "Toàn", vai: "host", tran_thang: 30, nua_dau: 50 },
        { nguoi: "Huệ", vai: "host", tran_thang: 30, brand: [{ ten: "croc", gio: 80 }] },
        { nguoi: "Bình", vai: "host", tran_thang: -5 },
        { nguoi: "Giang", vai: "host", brand: [{ ten: "không có", gio: 5 }] },
        { nguoi: "thao", vai: "host", tran_thang: 20 }
      ]
    });
    expect(res.hop_le).toHaveLength(0);
    const why = res.bi_loai.map((x) => x.ly_do_loai).join(" | ");
    expect(why).toContain("Nửa đầu lớn hơn giờ tối đa tháng");
    expect(why).toContain("tối đa brand lớn hơn tối đa tháng");
    expect(why).toContain("không hợp lệ");
    expect(why).toContain("không có");
    expect(why).toContain("khớp nhiều người");
    expect(rt.ruleProposal()).toHaveLength(0);
  });

  test("giữ nguyên trường không nhắc tới; không đổi gì thì loại; trần thấp hơn giờ đã có ⇒ cảnh báo", async () => {
    const emptyMonthRule = await MR();
    const existing = { ...emptyMonthRule(MONTH, "toan", "host"), maxHours: 50, night: "no" as const };
    const same = runWith({ monthRules: [existing] }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 50 }] }).res;
    expect(same.bi_loai[0].ly_do_loai).toContain("Không đổi gì");
    const keep = runWith({ monthRules: [existing] }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 40 }] });
    expect(keep.rt.ruleProposal()[0].rule.night).toBe("no");
    expect(keep.res.hop_le[0].truoc).toContain("≤50h/tháng");
    const low = runWith({}, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 2 }] }).res;
    expect(low.hop_le[0].canh_bao.join(" ")).toContain("Lịch đã có");
  });

  test("tháng đã qua bị khoá, luật chưa nạp xong thì không đề xuất; bỏ trần bằng null", async () => {
    expect(runWith({ today: "2026-11-15" }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 40 }] }).res.bi_loai[0].ly_do_loai).toContain("khoá");
    expect(runWith({ rulesLoaded: false }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 40 }] }).res.bi_loai[0].ly_do_loai).toContain("chưa tải");
    const emptyMonthRule = await MR();
    const existing = { ...emptyMonthRule(MONTH, "toan", "host"), maxHours: 50 };
    const clear = runWith({ monthRules: [existing] }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: null }] });
    expect(clear.rt.ruleProposal()[0].rule.maxHours).toBeNull();
  });

  test("checkRuleProposal chạy lại lúc Áp dụng: luật hiện hành đã đổi thành đúng đề xuất ⇒ không ghi lại", () => {
    const { rt } = runWith({}, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 60 }] });
    const row = rt.ruleProposal()[0];
    const env = Tools.ruleEnvOf(data());
    expect(RuleProposal.checkRuleProposal(env, [row.edit]).ok).toHaveLength(1);
    const applied = RuleProposal.checkRuleProposal({ ...env, current: [row.rule] }, [row.edit]);
    expect(applied.ok).toHaveLength(0);
    expect(applied.rejected[0].why).toContain("Không đổi gì");
  });

  test("luật làn (brand × sàn): đặt trần làn / không xếp sàn, ngày + đêm riêng theo brand; làn không tồn tại hoặc vượt trần brand bị loại", () => {
    const { res, rt } = runWith({}, {
      dong: [
        { nguoi: "Toàn", vai: "host", tran_thang: 60, brand: [{ ten: "croc", gio: 30, loai_ngay: ["weekend"], ca_dem: "no" }], lan: [{ brand: "croc", san: "TikTok", gio: 20 }, { brand: "croc", san: "Shopee", gio: "x" }] },
        { nguoi: "Huệ", vai: "host", tran_thang: 60, lan: [{ brand: "jock", san: "Shopee", gio: 10 }] },
        { nguoi: "Bình", vai: "host", tran_thang: 60, brand: [{ ten: "croc", gio: 10 }], lan: [{ brand: "croc", san: "TikTok", gio: 25 }] },
        { nguoi: "Giang", vai: "host", lan: [{ brand: "croc", san: "TikTok", gio: 30 }] }
      ]
    });
    expect(res.hop_le.map((x) => x.nguoi)).toEqual(["Toàn", "Giang"]);
    const rule = rt.ruleProposal()[0].rule;
    expect(rule.lanes).toEqual({ "crocs|TikTok": 20, "crocs|Shopee": "x" });
    expect(rule.brands.crocs).toEqual({ hours: 30, days: ["weekend"], night: "no" });
    expect(res.hop_le[0].sau).toContain("TikTok ≤20h");
    expect(res.hop_le[0].sau).toContain("không Shopee");
    const why = res.bi_loai.map((x) => `${x.nguoi}: ${x.ly_do_loai}`).join(" | ");
    expect(why).toContain("Huệ: JOCKEY Shopee không có");
    expect(why).toContain("tối đa sàn lớn hơn tối đa brand");
  });

  test("bỏ luật làn bằng null; luật làn có sẵn được giữ khi chỉ đổi trần tháng", async () => {
    const emptyMonthRule = await MR();
    const existing = { ...emptyMonthRule(MONTH, "toan", "host"), maxHours: 60, lanes: { "crocs|TikTok": 20 } as Record<string, number | "x"> };
    const clear = runWith({ monthRules: [existing] }, { dong: [{ nguoi: "Toàn", vai: "host", lan: [{ brand: "croc", san: "TikTok", gio: null }] }] });
    expect(clear.rt.ruleProposal()[0].rule.lanes).toEqual({});
    const keep = runWith({ monthRules: [existing] }, { dong: [{ nguoi: "Toàn", vai: "host", tran_thang: 70 }] });
    expect(keep.rt.ruleProposal()[0].rule.lanes).toEqual({ "crocs|TikTok": 20 });
  });
});
