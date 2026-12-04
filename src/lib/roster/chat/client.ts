import { authedFetch } from "../../authedFetch";
import { createRosterToolRuntime, type RosterChatData } from "./tools";
import type { ProposalRow } from "./proposal";
import type { RuleProposalRow } from "./ruleProposal";
import { chatHeader, type RosterChatModel } from "./toolSpecs";

// Vòng lặp hỏi–đáp của trợ lý lịch (Đợt 1, 02/12/2026), chạy ở trình duyệt: mỗi lượt gửi hội thoại lên `/api/ai/roster-chat`
// (server gọi model đúng một lượt), model muốn tra gì thì công cụ chạy NGAY ĐÂY trên dữ liệu đang hiện, rồi gửi kết quả lên tiếp.
// Trong MỘT câu hỏi, nội dung model trả về được giữ NGUYÊN VĂN (kể cả khối thinking) và gửi lại ở lượt sau; giữa các câu hỏi chỉ giữ chữ
// của câu hỏi + câu trả lời (không giữ kết quả công cụ cũ — dữ liệu có thể đã đổi).

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ChatAnswer {
  text: string;
  /** Khoá ca (`RosterShift.key`) model chỉ qua `hien_ca` — UI hiện nút mở ca. */
  shownKeys: string[];
  /** Bảng đề xuất xếp nháp (model gọi `de_xuat_xep`) — người dùng tick + Áp dụng mới ghi. */
  proposal: ProposalRow[];
  /** Bảng đề xuất đổi luật giờ (`de_xuat_luat`). */
  rules: RuleProposalRow[];
  /** Ước tính USD của cả câu hỏi (mọi lượt). */
  usd: number;
  rounds: number;
  tools: string[];
  model: string;
  notes: string[];
}

export class RosterChatError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message);
  }
}

type Block = { type: string; [k: string]: unknown };
type Message = { role: "user" | "assistant"; content: string | Block[] };

const MAX_ROUNDS = 7;
const MAX_HISTORY_TURNS = 6;

export async function askRosterChat(opts: {
  question: string;
  history: readonly ChatTurn[];
  model: RosterChatModel;
  data: RosterChatData;
  signal?: AbortSignal;
  onStep?: (label: string) => void;
}): Promise<ChatAnswer> {
  const runtime = createRosterToolRuntime(opts.data);
  const messages: Message[] = [...opts.history.slice(-MAX_HISTORY_TURNS).map((t) => ({ role: t.role, content: t.text })), { role: "user", content: opts.question }];
  // Hội thoại phải mở đầu bằng người dùng.
  while (messages.length > 1 && messages[0].role !== "user") messages.shift();
  const header = chatHeader(opts.data);
  const tools: string[] = [];
  const notes: string[] = [];
  let usd = 0;
  let modelId = "";

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    opts.onStep?.(round === 1 ? "Đang đọc" : "Đang tổng hợp");
    const res = await authedFetch("/api/ai/roster-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: opts.model, header, messages }),
      signal: opts.signal
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.success) {
      const why = body.code === "ai_not_configured" ? "Server chưa có khoá AI." : body.error || "Chưa hỏi được, thử lại sau.";
      throw new RosterChatError(why, body.code);
    }
    usd += Number(body.usd) || 0;
    if (body.note && !notes.includes(body.note)) notes.push(String(body.note));
    modelId = String(body.model ?? modelId);
    const content = (Array.isArray(body.content) ? body.content : []) as Block[];
    messages.push({ role: "assistant", content });

    if (body.stop_reason === "tool_use") {
      const uses = content.filter((b) => b.type === "tool_use") as (Block & { id: string; name: string; input: unknown })[];
      const results: Block[] = uses.map((u) => {
        opts.onStep?.("Đang tra lịch");
        tools.push(u.name);
        try {
          return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(runtime.run(u.name, u.input)) };
        } catch (e) {
          return { type: "tool_result", tool_use_id: u.id, is_error: true, content: e instanceof Error ? e.message : "Công cụ lỗi" };
        }
      });
      // Mọi tool_result của một lượt đi chung MỘT tin nhắn người dùng.
      messages.push({ role: "user", content: results });
      continue;
    }

    const text = content
      .filter((b) => b.type === "text")
      .map((b) => String(b.text ?? ""))
      .join("")
      .trim();
    if (body.stop_reason === "max_tokens") notes.push("Trả lời bị cắt ngắn — hỏi hẹp hơn.");
    if (body.stop_reason === "refusal") notes.push("Trợ lý từ chối trả lời câu này.");
    return { text: text || "Chưa có câu trả lời.", shownKeys: runtime.shownKeys(), proposal: runtime.proposal(), rules: runtime.ruleProposal(), usd, rounds: round, tools, model: modelId, notes };
  }
  throw new RosterChatError(`Câu này cần tra quá ${MAX_ROUNDS} lượt — hỏi hẹp hơn.`);
}
