// Trợ lý lịch của Điều Phối Lịch Live (Đợt 1, 02/12/2026) — ĐỊNH NGHĨA công cụ + lời dặn model. Không import gì: server
// (`server/rosterChat.ts`) và trình duyệt (`chat/tools.ts` chạy công cụ) cùng đọc file này nên tên + tham số không thể lệch nhau.
//
// Nguyên tắc: AI KHÔNG tự tính. Mọi con số / danh sách đến từ công cụ, chạy ở trình duyệt bằng đúng hàm của màn Điều Phối
// (analyzeRoster, rankCandidates, planMonth…). Đợt 1 chỉ ĐỌC — chưa có công cụ ghi nháp hay ghi luật (Đợt 2–3).

export type RosterChatModel = "sonnet" | "opus" | "flash_lite" | "flash";
export type ClaudeChatModel = "sonnet" | "opus";

/** Model người dùng chọn → id thật. User chốt 26/11: Claude Sonnet (mặc định) + Opus; 02/12 thêm Gemini cho người chưa có khoá Claude. */
export const ROSTER_CHAT_MODELS: Record<RosterChatModel, string> = {
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
  flash_lite: "gemini-flash-lite-latest",
  flash: "gemini-3.5-flash" // đo 04/12: 4/4 lần ổn ~1 s; `gemini-flash-latest` hay 503/treo 60 s
};
export const isGeminiChatModel = (m: RosterChatModel): boolean => m === "flash" || m === "flash_lite";

/** Giá USD / triệu token của Claude (platform.claude.com/docs/en/about-claude/pricing, 26/11/2026) — chỉ để hiện "≈ $0,04" cho người dùng. Gemini bậc miễn phí: không tính. */
export const ROSTER_CHAT_PRICE: Record<ClaudeChatModel, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  sonnet: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  opus: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }
};

export interface RosterToolSpec {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
}

const str = (description: string) => ({ type: "string", description });

export const ROSTER_TOOL_SPECS: RosterToolSpec[] = [
  {
    name: "tong_quan",
    description:
      "Số tổng của tháng đang xem: số ca, ca thiếu host / thiếu trợ, ca nháp, ca mở chưa xếp, số lỗi chặn / cảnh báo, danh sách brand và sàn, phạm vi ngày có dữ liệu. Gọi đầu tiên khi câu hỏi mang tính chung.",
    input_schema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "tim_ca",
    description:
      "Tìm ca theo điều kiện (lọc bằng code, trả tối đa 40 ca). Mỗi ca có mã (`ma`), ngày, giờ, brand, sàn, host, trợ, trạng thái, lỗi/cảnh báo và người đã đăng ký. `tong_khop` là số ca khớp thật, `hien_thi` là số trả về.",
    input_schema: {
      type: "object",
      properties: {
        brand: str("Một phần tên brand (không phân biệt hoa thường, dấu)."),
        san: { type: "string", enum: ["TikTok", "Shopee", "Website"], description: "Sàn." },
        tu_ngay: str("YYYY-MM-DD."),
        den_ngay: str("YYYY-MM-DD, gồm cả ngày này."),
        thieu: { type: "string", enum: ["host", "tro", "bat_ky"], description: "Chỉ ca còn thiếu host / thiếu trợ (ca gắn No Asst không tính thiếu trợ) / thiếu một trong hai. Khi dùng bộ lọc này mà không nêu tu_ngay, chỉ tính ca từ hôm nay và bỏ ca huỷ (giống nút \"Ca thiếu người\" trên màn hình)." },
        trang_thai: { type: "string", enum: ["da_cong_bo", "nhap", "mo_chua_xep"], description: "Ca thật đã công bố / ca mở đã có người nháp / ca mở chưa ai xếp." },
        nguoi: str("Một phần tên host/trợ: chỉ ca người đó đang làm."),
        co_loi: { type: "string", enum: ["chan", "canh_bao", "bat_ky"], description: "Chỉ ca có lỗi chặn (trùng giờ…), cảnh báo, hoặc cả hai." },
        gioi_han: { type: "integer", description: "Số ca tối đa trả về (mặc định 25, tối đa 40)." }
      },
      additionalProperties: false
    }
  },
  {
    name: "bao_cao_nguoi",
    description:
      "Báo cáo một host/trợ: giờ đã live / sắp tới / nháp, mức tối thiểu–tối đa, tình trạng, số ca và giờ đã đăng ký, luật giờ của tháng (tối đa tháng, tối đa theo vai, giờ tối đa brand, loại ngày, ca đêm, ghi chú), giờ theo tuần, ca đang đứng và ca có cảnh báo. Nếu tên khớp nhiều người sẽ trả danh sách để hỏi lại.",
    input_schema: {
      type: "object",
      properties: { nguoi: str("Tên (hoặc một phần tên) host/trợ.") },
      required: ["nguoi"],
      additionalProperties: false
    }
  },
  {
    name: "cong_bang_gio",
    description:
      "Đo độ công bằng giờ giữa các host (hoặc trợ): giờ từng người, giờ so với mức tối đa của chính họ, trung bình, mức giữa, chênh lệch cao–thấp, phần giờ của 3 người nhiều nhất, người vượt giờ tối đa / dưới tối thiểu / lệch nhiều so với trung bình nhóm, và người đăng ký nhiều mà được xếp ít. Đây là thước đo của trợ lý (ngưỡng ghi trong kết quả), không phải luật của app.",
    input_schema: {
      type: "object",
      properties: {
        vai: { type: "string", enum: ["host", "tro"], description: "Nhóm cần đo." }
      },
      required: ["vai"],
      additionalProperties: false
    }
  },
  {
    name: "ung_vien",
    description:
      "Người có thể xếp vào một ca (tối đa 5 ca một lần), đã kiểm trùng giờ, luật brand, luật giờ từng người, nghỉ giữa ca, giờ tuần. Mỗi người có: đã đăng ký chưa, giờ tuần hiện tại, cảnh báo nếu xếp. `bi_chan` là người đã đăng ký nhưng không xếp được kèm lý do. CHỈ đề xuất người xuất hiện trong `de_xuat` của công cụ này.",
    input_schema: {
      type: "object",
      properties: {
        ma_ca: { type: "array", items: { type: "string" }, description: "Mã ca (`ma` từ tim_ca)." },
        vai: { type: "string", enum: ["host", "tro"], description: "Vai cần người." },
        so_nguoi: { type: "integer", description: "Số người mỗi ca (mặc định 5, tối đa 8)." }
      },
      required: ["ma_ca", "vai"],
      additionalProperties: false
    }
  },
  {
    name: "de_xuat_xep",
    description:
      "Gửi bảng ĐỀ XUẤT xếp nháp cho người dùng duyệt (tối đa 12 dòng, chỉ ca MỞ chưa công bố). Công cụ kiểm lại luật từng dòng theo thứ tự (trùng giờ, nghỉ giữa ca, giờ tuần, luật brand) và loại dòng sai — dòng hợp lệ hiện thành bảng có ô tick, người dùng bấm Áp dụng mới ghi NHÁP (chưa báo ai). Gọi MỘT lần với toàn bộ dòng. Chỉ dùng người nằm trong `de_xuat` của `ung_vien` cho đúng ca đó.",
    input_schema: {
      type: "object",
      properties: {
        dong: {
          type: "array",
          maxItems: 12,
          items: {
            type: "object",
            properties: {
              ma_ca: str("Mã ca (`ma` từ tim_ca)."),
              vai: { type: "string", enum: ["host", "tro"] },
              nguoi: str("Tên người đúng như trong kết quả công cụ."),
              ly_do: str("Một câu ngắn vì sao chọn người này (dùng số từ công cụ).")
            },
            required: ["ma_ca", "vai", "nguoi"],
            additionalProperties: false
          }
        }
      },
      required: ["dong"],
      additionalProperties: false
    }
  },
  {
    name: "de_xuat_luat",
    description:
      "Gửi bảng ĐỀ XUẤT đổi \"Luật đặt giờ từng người\" của THÁNG ĐANG XEM (tối đa 10 dòng, mỗi dòng một người + một vai). Chỉ ghi trường nào có trong dòng (thiếu = giữ nguyên, null = bỏ mức đó). Công cụ gộp với luật hiện có, kiểm lại (nửa đầu ≤ tối đa tháng, tối đa brand ≤ tối đa tháng…) và loại dòng sai; dòng hợp lệ hiện thành bảng có ô tick, người dùng bấm Áp dụng mới lưu vào lưới luật. Xem `bao_cao_nguoi` trước để biết luật hiện tại, giờ tối đa app tự tính và giờ đã có trong lịch. Tháng đã qua bị khoá.",
    input_schema: {
      type: "object",
      properties: {
        dong: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              nguoi: str("Tên người đúng như trong kết quả công cụ."),
              vai: { type: "string", enum: ["host", "tro"] },
              tran_thang: { type: ["number", "null"], description: "Giờ tối đa cả tháng (dùng chung hai vai)." },
              nua_dau: { type: ["number", "null"], description: "Giờ tối đa nửa đầu tháng (ngày 1–15), dùng chung hai vai." },
              tran_vai: { type: ["number", "null"], description: "Giờ tối đa riêng của vai này." },
              ca_dem: { type: "string", enum: ["any", "only", "no"], description: "any = tự do, only = chỉ ca đêm, no = không ca đêm." },
              loai_ngay: { type: "array", items: { type: "string", enum: ["weekend", "camp", "regular"] }, description: "Loại ngày nhận: weekend = T6-7-CN, camp = campaign, regular = ngày thường; mảng rỗng = mọi ngày." },
              brand: {
                type: "array",
                maxItems: 4,
                description: "Luật theo brand (ghi đè luật chung cho brand đó).",
                items: {
                  type: "object",
                  properties: {
                    ten: str("Một phần tên brand."),
                    gio: { type: ["number", "string", "null"], description: "Số = giờ tối đa brand, \"x\" = không nhận brand, null = bỏ giờ tối đa brand; bỏ trống = giữ nguyên." },
                    loai_ngay: { type: ["array", "null"], items: { type: "string", enum: ["weekend", "camp", "regular"] }, description: "Loại ngày nhận ở brand này; mảng rỗng = mọi ngày, null = theo luật chung." },
                    ca_dem: { type: ["string", "null"], enum: ["any", "only", "no", null], description: "Ca đêm ở brand này; null = theo luật chung." }
                  },
                  required: ["ten"],
                  additionalProperties: false
                }
              },
              lan: {
                type: "array",
                maxItems: 6,
                description: "Luật theo LÀN = một sàn của một brand (vd CROCS · TikTok).",
                items: {
                  type: "object",
                  properties: {
                    brand: str("Một phần tên brand."),
                    san: { type: "string", enum: ["TikTok", "Shopee", "Website"] },
                    gio: { type: ["number", "string", "null"], description: "Số = giờ tối đa của brand × sàn này, \"x\" = không xếp sàn này của brand, null = bỏ luật của sàn này." }
                  },
                  required: ["brand", "san", "gio"],
                  additionalProperties: false
                }
              },
              ghi_chu: str("Ghi chú của luật (tối đa 200 chữ)."),
              ly_do: str("Một câu ngắn vì sao đổi (dùng số từ công cụ).")
            },
            required: ["nguoi", "vai"],
            additionalProperties: false
          }
        }
      },
      required: ["dong"],
      additionalProperties: false
    }
  },
  {
    name: "hien_ca",
    description: "Cho người dùng bấm mở thẳng các ca bạn vừa nhắc (tối đa 8 mã). Gọi một lần cuối câu trả lời khi có nêu ca cụ thể.",
    input_schema: {
      type: "object",
      properties: { ma_ca: { type: "array", items: { type: "string" } } },
      required: ["ma_ca"],
      additionalProperties: false
    }
  }
];

export const ROSTER_CHAT_RULES = `Bạn là trợ lý đọc lịch trong màn "Điều Phối Lịch Live" của một agency livestream bán hàng (TikTok Shop, Shopee) ở Việt Nam. Người hỏi là trainer / điều phối viên đang xếp host và trợ live vào ca.
Trả lời tiếng Việt, câu ngắn, dễ hiểu, xưng "tôi", gọi người hỏi là "bạn" (không đoán giới tính ai, kể cả talent). Gạch đầu dòng khi liệt kê, tối đa khoảng 170 chữ.

LUẬT CỨNG
- Mọi số, tên người, mã ca, ngày giờ phải lấy từ kết quả công cụ. Không tự cộng, không đoán; thiếu số thì nói "chưa có số này" và nói công cụ nào có thể trả lời.
- Bạn KHÔNG ghi được lịch, nháp hay luật. Khi được nhờ xếp: kiểm bằng \`ung_vien\`, rồi gọi \`de_xuat_xep\` MỘT lần với các dòng (ca → người, lý do); người dùng chọn từng dòng và bấm Áp dụng thì mới có NHÁP (chưa báo ai, chưa công bố). Không nói "đã xếp" — nói "đã gửi bảng đề xuất để bạn duyệt". Ca đã công bố thì không đề xuất đổi người (chỉ nói ai phù hợp). Đổi luật giờ của người (tối đa tháng, nửa đầu, tối đa theo vai, tối đa brand, luật brand × sàn = một sàn của một brand, ca đêm, loại ngày): xem \`bao_cao_nguoi\` trước, rồi gọi \`de_xuat_luat\` MỘT lần; người dùng chọn + Áp dụng thì mới lưu vào lưới "Luật đặt giờ từng người" (chỉ tháng đang xem). Không hạ giờ tối đa xuống dưới số giờ đã có trong lịch mà không nói rõ.
- Chỉ nêu tên người đề xuất nếu người đó nằm trong \`de_xuat\` của công cụ \`ung_vien\` cho đúng ca đó. Người trong \`bi_chan\` thì nói lý do không xếp được. Người đang vượt giờ tối đa hoặc đã nhiều giờ hơn trung bình nhóm thì không đề xuất thêm giờ cho họ, trừ khi nói rõ đó là phương án cuối.
- Có điều kiện của người hỏi (ví dụ "không ai bị thiệt", "không vượt giờ tối đa") mà công cụ không kiểm được thì nói thẳng điều kiện nào chưa kiểm, trước khi đưa kết luận.
- "Ca thiếu người" (đếm ca) khác "chỗ trống" (một ca thiếu cả host lẫn trợ là 2 chỗ). Luôn nói rõ đang đếm cái nào.
- Không có lương, rate, chi phí, số điện thoại, ngày sinh trong dữ liệu; được hỏi thì nói bạn không có các số đó.
- Không cộng gộp hiệu suất TikTok với Shopee. Giờ live thì cộng được.
- Ngày viết dd/mm (T2…CN), giờ 24h. Không nhắc mã ca (\`ma\`) trong câu trả lời — gọi ca bằng brand + ngày + giờ. Không viết như thể người dùng đã nói điều họ chưa nói; lý do đề xuất chỉ dùng số từ công cụ.

CÁCH LÀM VIỆC
- Gọi công cụ rồi mới trả lời; gọi song song khi các lệnh độc lập. Câu hỏi chung thì bắt đầu bằng \`tong_quan\`.
- Công bằng giờ: dùng \`cong_bang_gio\`, nêu thước đo + ngưỡng đã dùng; nhớ rằng đó là thước của trợ lý, quyết định là của trainer.
- Câu trả lời có nhắc ca cụ thể thì cuối cùng gọi \`hien_ca\` một lần.
- Nếu câu hỏi nằm ngoài lịch (báo cáo GMV, hợp đồng, lương…), nói đây không phải chỗ trả lời và gợi ý đúng màn.`;

/** Đoạn đầu lời dặn: ngày + tháng + phạm vi dữ liệu (đổi mỗi ngày nên đặt sau lời dặn cố định để không phá cache phần trước). */
export function chatHeader(data: { today: string; month: string; scopeLabel: string }): string {
  return `Hôm nay: ${data.today}. Tháng đang xem trên màn: ${data.month}. Khối lượng giờ từng người tính theo phạm vi: ${data.scopeLabel}. Công cụ chỉ thấy ca của tháng này (cộng vài ngày đệm) — hỏi tháng khác thì bảo người dùng chuyển tháng ở thanh trên.`;
}
