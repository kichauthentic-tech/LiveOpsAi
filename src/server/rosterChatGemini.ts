import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { ROSTER_CHAT_RULES, ROSTER_TOOL_SPECS } from "../lib/roster/chat/toolSpecs.js";

// Trợ lý lịch chạy bằng Gemini (02/12/2026) — cho người chưa có khoá Claude. Trình duyệt vẫn nói "ngôn ngữ Claude" (khối text / tool_use /
// tool_result, xem lib/roster/chat/client.ts); file này DỊCH hai chiều ở server nên 8 công cụ, kiểm luật, bảng tick, nút Áp dụng giữ nguyên.
//
// Gemini 3 trả `thoughtSignature` kèm lệnh gọi công cụ và đòi gửi lại nguyên văn ở lượt sau: ta cất nó trong khối tool_use (trường `sig`)
// — trình duyệt giữ nguyên các khối model trả về trong một câu hỏi, nên chữ ký đi vòng tròn mà không ai phải hiểu nó.

export const GEMINI_TIMEOUT_MS = 50_000;
export const GEMINI_MAX_OUTPUT_TOKENS = 8_192; // gồm cả token "nghĩ" của Gemini — 3.000 như Claude sẽ cắt cụt câu trả lời.

export type Block = { type: string; [k: string]: unknown };
export type ChatMessage = { role: "user" | "assistant"; content: string | Block[] };

/** Hội thoại kiểu Claude → `contents` của Gemini. Tên công cụ của tool_result tra theo id của tool_use đã thấy trước đó. */
export function toGeminiContents(messages: readonly ChatMessage[]): Content[] {
  const nameById = new Map<string, string>();
  const out: Content[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] });
      continue;
    }
    const parts: Part[] = [];
    for (const b of m.content) {
      if (b.type === "text" && typeof b.text === "string" && b.text) parts.push({ text: b.text });
      else if (b.type === "tool_use") {
        const name = String(b.name);
        nameById.set(String(b.id), name);
        parts.push({ functionCall: { name, args: (b.input && typeof b.input === "object" ? b.input : {}) as Record<string, unknown> }, ...(typeof b.sig === "string" ? { thoughtSignature: b.sig } : {}) });
      } else if (b.type === "tool_result") {
        const raw = typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? "");
        let parsed: unknown = raw;
        try {
          parsed = JSON.parse(raw);
        } catch {
          /* chữ thường (thông báo lỗi) — gửi nguyên */
        }
        parts.push({ functionResponse: { name: nameById.get(String(b.tool_use_id)) ?? "cong_cu", response: b.is_error ? { error: parsed } : { output: parsed } } });
      }
    }
    if (parts.length > 0) out.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return out;
}

export interface GeminiLike {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
}

/** Phản hồi của Gemini → khối kiểu Claude + lý do dừng. */
export function fromGeminiResponse(res: GeminiLike, newId: () => string = () => Math.random().toString(36).slice(2, 10)): { content: Block[]; stop_reason: string } {
  const cand = res.candidates?.[0];
  const content: Block[] = [];
  let calls = 0;
  for (const p of cand?.content?.parts ?? []) {
    if (p.thought) continue;
    if (p.functionCall?.name) {
      calls += 1;
      content.push({ type: "tool_use", id: p.functionCall.id ?? `g${newId()}`, name: p.functionCall.name, input: p.functionCall.args ?? {}, ...(p.thoughtSignature ? { sig: p.thoughtSignature } : {}) });
    } else if (typeof p.text === "string" && p.text) content.push({ type: "text", text: p.text });
  }
  const fr = cand?.finishReason ?? "";
  const stop_reason = calls > 0 ? "tool_use" : fr === "MAX_TOKENS" ? "max_tokens" : /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(fr) ? "refusal" : "end_turn";
  return { content, stop_reason };
}

export async function callGemini(opts: { apiKey: string; model: string; header: string; messages: readonly ChatMessage[] }) {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey });
  const call = ai.models.generateContent({
    model: opts.model,
    contents: toGeminiContents(opts.messages),
    config: {
      systemInstruction: `${ROSTER_CHAT_RULES}\n\n${opts.header}`,
      tools: [{ functionDeclarations: ROSTER_TOOL_SPECS.map((s) => ({ name: s.name, description: s.description, parametersJsonSchema: s.input_schema })) }],
      maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS
    }
  });
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { status: 504 })), GEMINI_TIMEOUT_MS));
  const res = await Promise.race([call, timeout]);
  return { ...fromGeminiResponse(res as GeminiLike), usage: res.usageMetadata };
}
