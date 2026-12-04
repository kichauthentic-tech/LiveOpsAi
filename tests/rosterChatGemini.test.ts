// Trợ lý lịch chạy bằng Gemini (02/12/2026): lớp dịch hai chiều giữa "ngôn ngữ Claude" của trình duyệt và Gemini.
// Chạy: npx vitest run tests/rosterChatGemini.test.ts
import { describe, expect, test } from "vitest";
import { fromGeminiResponse, toGeminiContents } from "../src/server/rosterChatGemini";
import { isGeminiChatModel, ROSTER_CHAT_MODELS } from "../src/lib/roster/chat/toolSpecs";

describe("toGeminiContents", () => {
  test("chữ thường → user/model; tool_use giữ chữ ký; tool_result tra tên công cụ theo id và parse JSON", () => {
    const out = toGeminiContents([
      { role: "user", content: "Ai thiếu giờ?" },
      { role: "assistant", content: [{ type: "text", text: "Để tôi xem." }, { type: "tool_use", id: "g1", name: "cong_bang_gio", input: { vai: "host" }, sig: "SIG==" }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "g1", content: JSON.stringify({ tong_gio: 75 }) }] },
      { role: "assistant", content: [{ type: "tool_use", id: "g2", name: "tim_ca", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "g2", is_error: true, content: "Công cụ lỗi" }] }
    ]);
    expect(out.map((c) => c.role)).toEqual(["user", "model", "user", "model", "user"]);
    expect(out[0].parts).toEqual([{ text: "Ai thiếu giờ?" }]);
    expect(out[1].parts?.[1]).toEqual({ functionCall: { name: "cong_bang_gio", args: { vai: "host" } }, thoughtSignature: "SIG==" });
    expect(out[2].parts?.[0]).toEqual({ functionResponse: { name: "cong_bang_gio", response: { output: { tong_gio: 75 } } } });
    expect(out[3].parts?.[0]).toEqual({ functionCall: { name: "tim_ca", args: {} } }); // không có chữ ký ⇒ không thêm trường
    expect(out[4].parts?.[0]).toEqual({ functionResponse: { name: "tim_ca", response: { error: "Công cụ lỗi" } } });
  });

  test("khối thinking của Claude và khối rỗng bị bỏ, không tạo lượt rỗng", () => {
    const out = toGeminiContents([{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "thinking", thinking: "x" }, { type: "text", text: "" }] }]);
    expect(out).toHaveLength(1);
  });
});

describe("fromGeminiResponse", () => {
  test("functionCall ⇒ tool_use (mang chữ ký), stop_reason tool_use; phần 'thought' bị bỏ", () => {
    const r = fromGeminiResponse(
      { candidates: [{ content: { parts: [{ text: "nghĩ...", thought: true }, { text: "Tôi tra lịch." }, { functionCall: { name: "tong_quan", args: {} }, thoughtSignature: "S1" }, { functionCall: { name: "tim_ca", args: { thieu: "host" } } }] }, finishReason: "STOP" }] },
      () => "abc"
    );
    expect(r.stop_reason).toBe("tool_use");
    expect(r.content).toEqual([
      { type: "text", text: "Tôi tra lịch." },
      { type: "tool_use", id: "gabc", name: "tong_quan", input: {}, sig: "S1" },
      { type: "tool_use", id: "gabc", name: "tim_ca", input: { thieu: "host" } }
    ]);
  });

  test("lý do dừng: end_turn / max_tokens / refusal; phản hồi trống không vỡ", () => {
    const p = (finishReason: string) => fromGeminiResponse({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason }] }).stop_reason;
    expect(p("STOP")).toBe("end_turn");
    expect(p("MAX_TOKENS")).toBe("max_tokens");
    expect(p("SAFETY")).toBe("refusal");
    expect(fromGeminiResponse({})).toEqual({ content: [], stop_reason: "end_turn" });
  });
});

describe("model", () => {
  test("phân biệt Gemini / Claude theo khoá model", () => {
    expect(["sonnet", "opus", "flash_lite", "flash"].map((m) => isGeminiChatModel(m as never))).toEqual([false, false, true, true]);
    expect(ROSTER_CHAT_MODELS.flash_lite).toBe("gemini-flash-lite-latest");
    expect(ROSTER_CHAT_MODELS.flash).toBe("gemini-3.5-flash");
  });
});
