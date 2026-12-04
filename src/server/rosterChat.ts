import type express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { reasonOf } from "./askData.js";
import { isGeminiChatModel, ROSTER_CHAT_MODELS, ROSTER_CHAT_PRICE, ROSTER_CHAT_RULES, ROSTER_TOOL_SPECS, type ClaudeChatModel, type RosterChatModel } from "../lib/roster/chat/toolSpecs.js";
import { callGemini, type ChatMessage } from "./rosterChatGemini.js";

// Trợ lý lịch của Điều Phối Lịch Live (Đợt 1, 02/12/2026; Gemini thêm cùng ngày): MỖI REQUEST = MỘT LƯỢT gọi model. Vòng lặp công cụ chạy ở trình duyệt
// (xem lib/roster/chat/client.ts) vì công cụ đọc đúng dữ liệu đang hiện trên màn — server không có lịch và không truy vấn DB.
// Một câu hỏi thường cần 2–4 lượt; tách lượt giữ mỗi request trong giới hạn 60 giây của hàm Vercel.
//
// Server là chỗ DUY NHẤT quyết định: lời dặn (ROSTER_CHAT_RULES), danh sách công cụ (ROSTER_TOOL_SPECS), model được phép, effort, trần
// token. Trình duyệt chỉ gửi hội thoại; nội dung model trả về (kể cả khối thinking) được trình duyệt gửi lại NGUYÊN VĂN ở lượt sau
// trong cùng một câu hỏi — không sửa, không cắt (thinking gắn với tiền tố hội thoại đã sinh ra nó).

const TURN_TIMEOUT_MS = 50_000;
const MAX_MESSAGES = 40;
const MAX_BODY_CHARS = 400_000;
const MAX_HEADER_CHARS = 1_500;
const MAX_OUTPUT_TOKENS = 3_000;

type Caller = (req: express.Request, roles: readonly string[]) => Promise<{ userId?: string; reason?: string }>;

interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Ước tính USD của một lượt theo bảng giá — chỉ để hiện cho người dùng. */
export function rosterChatCost(model: ClaudeChatModel, u: UsageLike): number {
  const p = ROSTER_CHAT_PRICE[model];
  return ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead) / 1e6;
}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : "");

/** Thử lại MỘT lần khi quá tải tạm thời (503/529) và lần đầu hỏng nhanh. */
async function withOneRetry<T>(fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } catch (e) {
    const status = (e as { status?: number } | null)?.status;
    if ((status === 503 || status === 529) && Date.now() - t0 < 8_000) {
      await new Promise((r) => setTimeout(r, 1_500));
      return fn();
    }
    throw e;
  }
}

export function registerRosterChatRoute(app: express.Express, requireRoleCaller: Caller, rateLimit?: (windowMs: number, max: number) => express.RequestHandler) {
  const limiter: express.RequestHandler[] = rateLimit ? [rateLimit(60_000, 40)] : [];
  // Bên nào đã có khoá — để ô chọn model mặc định đúng bên dùng được (không trả khoá).
  app.get("/api/ai/roster-chat/status", async (req, res) => {
    const caller = await requireRoleCaller(req, ["ceo", "admin", "operations", "trainer"]);
    if (!caller.userId) return res.status(403).json({ success: false, error: "Không đủ quyền.", reason: caller.reason });
    return res.json({ success: true, claude: !!process.env.ANTHROPIC_API_KEY, gemini: !!process.env.GEMINI_API_KEY });
  });
  app.post("/api/ai/roster-chat", ...limiter, async (req, res) => {
    const caller = await requireRoleCaller(req, ["ceo", "admin", "operations", "trainer"]);
    if (!caller.userId) return res.status(403).json({ success: false, error: "Chỉ người xếp lịch (admin / vận hành / trainer) dùng được trợ lý lịch.", reason: caller.reason });

    const body = req.body ?? {};
    const claudeKey = process.env.ANTHROPIC_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!claudeKey && !geminiKey) return res.status(503).json({ success: false, code: "ai_not_configured", error: "Server chưa có khoá AI (Claude hoặc Gemini)." });

    let modelKey: RosterChatModel = body.model in ROSTER_CHAT_MODELS ? body.model : "sonnet";
    // Chọn bên nào mà server chưa có khoá thì tự dùng bên kia và nói rõ (người chưa có khoá Claude vẫn hỏi được bằng Gemini).
    let note: string | undefined;
    if (isGeminiChatModel(modelKey) && !geminiKey) {
      modelKey = "sonnet";
      note = "Server chưa có khoá Gemini — đã dùng Claude.";
    } else if (!isGeminiChatModel(modelKey) && !claudeKey) {
      modelKey = "flash_lite";
      note = "Server chưa có khoá Claude — đã dùng Gemini.";
    }
    const messages: unknown = body.messages;
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return res.status(400).json({ success: false, error: "Hội thoại không hợp lệ." });
    if (JSON.stringify(messages).length > MAX_BODY_CHARS) return res.status(413).json({ success: false, code: "too_long", error: "Hội thoại quá dài — bấm Mới rồi hỏi lại." });
    const clean: Anthropic.Beta.BetaMessageParam[] = [];
    for (const m of messages as { role?: unknown; content?: unknown }[]) {
      if ((m?.role !== "user" && m?.role !== "assistant") || !(typeof m.content === "string" || Array.isArray(m.content))) return res.status(400).json({ success: false, error: "Hội thoại không hợp lệ." });
      clean.push({ role: m.role, content: m.content as Anthropic.Beta.BetaMessageParam["content"] });
    }
    if (clean[0].role !== "user") return res.status(400).json({ success: false, error: "Hội thoại phải mở đầu bằng người dùng." });

    const header = clip(body.header, MAX_HEADER_CHARS);
    const model = ROSTER_CHAT_MODELS[modelKey];
    try {
      if (isGeminiChatModel(modelKey)) {
        const g = await withOneRetry(() => callGemini({ apiKey: geminiKey!, model, header, messages: clean as unknown as ChatMessage[] }));
        return res.json({
          success: true,
          content: g.content,
          stop_reason: g.stop_reason,
          model,
          usd: 0,
          note,
          usage: { input: g.usage?.promptTokenCount ?? 0, output: g.usage?.candidatesTokenCount ?? 0, cache_read: g.usage?.cachedContentTokenCount ?? 0, cache_write: 0 }
        });
      }
      const client = new Anthropic({ apiKey: claudeKey, timeout: TURN_TIMEOUT_MS, maxRetries: 0 });
      const response = await withOneRetry(() =>
        client.beta.messages.create({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          // Tra lịch bằng công cụ, trả lời ngắn: effort vừa đủ (Sonnet 5.5 mặc định `high` — đặt rõ để không đắt và chậm quá giới hạn 60 giây).
          output_config: { effort: "medium" },
          // Bị bộ lọc an toàn từ chối thì máy chủ tự chạy lại bằng model dự phòng (như Hỏi số liệu).
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          // Lời dặn + công cụ đứng yên cả cuộc hỏi; hội thoại tăng dần từng lượt công cụ ⇒ cache tự động ở cấp trên cùng (lượt sau chỉ trả giá đọc cache cho phần đã gửi).
          cache_control: { type: "ephemeral" },
          system: [
            { type: "text", text: ROSTER_CHAT_RULES },
            { type: "text", text: header }
          ],
          tools: ROSTER_TOOL_SPECS as Anthropic.Beta.BetaTool[],
          messages: clean
        })
      );
      const usage = response.usage as UsageLike;
      return res.json({
        success: true,
        content: response.content,
        stop_reason: response.stop_reason,
        model: response.model,
        usd: rosterChatCost(modelKey as ClaudeChatModel, usage),
        note,
        usage: { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cache_read: usage.cache_read_input_tokens ?? 0, cache_write: usage.cache_creation_input_tokens ?? 0 }
      });
    } catch (e) {
      console.error("Trợ lý lịch — lỗi gọi model:", e);
      const status = (e as { status?: number } | null)?.status;
      return res.status(status === 429 ? 429 : 502).json({ success: false, code: "ai_failed", error: `Chưa hỏi được: ${reasonOf(e)}.` });
    }
  });
}
