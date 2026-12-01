# Quy tắc chia target theo từng account — tổng hợp phiên 01/12/2026

Nguồn: rà target T12 của 6 account (VERA Shopee, Franklin TikTok, Franklin Shopee, VERA TikTok, CROCS TikTok, FUJIWA TikTok).
Script: `scratchpad/acct_check.ts` (đo lịch sử + hiện trạng), `scratchpad/acct_propose.ts` (đề xuất; `POOL=1` gộp Mid/Pay, `DDSPLIT=1` tách D-Day theo vị trí), `scratchpad/hist_shares.ts` (so tỷ trọng).
Engine hiện tại KHÔNG bị thay: đây là bộ quy tắc đã dùng để sửa tay dữ liệu, ghi lại để quyết định nâng cấp engine v2 (`src/lib/performance/allocationModel.ts`).

## 1. Quy trình (áp cho mọi account)

1. **Tổng target do người dùng/brand đặt — KHÔNG tự đổi.** Chỉ đo và báo mức chênh với "mức thật" (xem 3). Tổng vượt xa mức thật là quyết định kinh doanh, không phải việc của bộ chia.
2. **Chỉ tính ca đang chạy.** Ca huỷ (shift_slot `cancelled` hoặc phiên `Cancelled`) giữ target 0; target đã dồn sang ca còn lại (migration 0236). Nên ngày thường có 1–2 ca có thể mang cả target ngày.
3. **Đo GMV thật mỗi GIỜ** (không phải mỗi ca/ngày) từ `live_sessions` (Completed, bỏ `excluded_from_reports`), theo loại ngày + vị trí trong đợt, các tháng T6–T11 (account nào có bao nhiêu tháng dùng bấy nhiêu).
4. **Lớp (class) ngày:** ngày thường; D-Day vị trí 0/1/2 (2 = ngày đôi, vì khung D-Day của app là 3 ngày kết thúc ở ngày đôi); Mid-Month 13/14/15; Pay Day 23/24/25. 30–31/12 app gắn nhãn D-Day nhưng chưa có tháng mẫu ⇒ coi như "ngày trước ngày đôi".
5. **Mẫu thưa thì gộp để bớt nhiễu:** `POOL=1` gộp 3 ngày Mid và 3 ngày Pay; hai ngày trước ngày đôi gộp thành "ddEve". Dùng khi ≤ 4 tháng hoặc khi không thấy ngày chính nổi (Franklin, FUJIWA). Account nhiều tháng và có hình dạng rõ (VERA, CROCS) thì tách từng ngày.
6. **Kỳ vọng theo ngày = (GMV/giờ thật của lớp) × số giờ ca đang chạy của ngày đó.** Cộng các ngày ⇒ E (mức thật trên lịch hiện tại).
7. **Hệ số k = tổng target ÷ E**, nhân đều cho mọi ngày (giữ hình dạng, đổi mức). Chia trong ngày xuống ca theo tỷ lệ target ca hiện có (hoặc theo giờ nếu bằng 0). Làm tròn 100.000 đ, dồn dư vào ca lớn nhất để Σ đúng tổng.
8. **Báo trước khi ghi:** bảng hiện tại ↔ đề xuất theo ngày, hệ số k, cỡ mẫu từng lớp. Người dùng duyệt từng account.
9. **Ghi bằng RPC `rebase_month_plan` qua phiên admin** (trigger 0185 chỉ cho ceo/admin đổi target ca đã chốt; service-role bị chặn — đúng thiết kế, không lách). Sao lưu target cũ trước; nhật ký ở `plan_target_audit` theo `batch_id`.
10. **Kiểm sau ghi:** Σ target ca = tổng tháng; spot-check các ngày chính.

## 2. Hình dạng thật phát hiện theo account (GMV/giờ, triệu đồng)

| Account | Số tháng | Ngày thường | D-Day (2 ngày trước / ngày đôi) | Mid-Month | Pay Day | Ghi chú |
|---|---|---|---|---|---|---|
| VERA Shopee | 6 | 2,3 | ngày đôi 206–282M/NGÀY; ngày trước 88–123M; ngày sau 8–37M | ngày chính 15: 50–83M/ngày; 14: 22–50; 13: 8–22 | ngày chính 25: 28–89M/ngày; 24: 26–46; 23: 8–16 | Ngày đôi và ngày chính Mid/Pay NỔI RÕ, nhất quán 6/6 tháng |
| Franklin TikTok | 4 | 3,3 | ngày đôi 7,0; trước 4,4 | 2,4 (< ngày thường) | 2,1 (< ngày thường) | Camp Mid/Pay không tạo đột biến |
| Franklin Shopee | 2 | 0,51 | ngày đôi 1,96 (2 mẫu); trước 1,43 | 1,05 | 0,47 (≈ ngày thường) | Mẫu rất thưa |
| VERA TikTok | 6 | 2,3 | ngày đôi 4,6; trước 3,4; 2 ngày trước 2,8 | 2,4–2,6 | 1,9–2,4 | Engine đã chia gần đúng |
| CROCS TikTok | 6 | 19,7 | 27–29 (3 ngày ngang nhau, ≈1,4× thường) | 22,4 / 18,2 / 16,2 (GIẢM dần trong đợt) | 26,6 / 22,4 / 18,9 (GIẢM dần) | Không có ngày chính nổi; ngày đầu đợt mạnh nhất |
| FUJIWA TikTok | 1 (T11) | 0,44 | ngày đôi 1,8 (1 mẫu!); trước 0,64 | 0,41 (< ngày thường) | 0,57 | Chỉ có 1 tháng — kém chắc |

**Quy luật chung rút ra:**
- Quy tắc % cố định 21/16/18/45 (D-Day/Mid/Pay/Daily) chỉ khớp CROCS TikTok. D-Day thật chiếm 25–42% GMV (VERA Shopee 42%), Mid 11–18%, Pay 9–17%, ngày thường 32–53%.
- Mid-Month và Pay Day trên TikTok hầu như KHÔNG nâng mức mỗi giờ so với ngày thường (Franklin, FUJIWA, VERA TikTok); chỉ Shopee VERA mới có ngày chính nổi rõ.
- Ngày đôi cao hơn hẳn ngày liền kề ở VERA Shopee (gấp 2–3 lần ngày trước, gấp ~10 lần ngày sau), vừa phải ở Franklin/VERA TikTok, gần như phẳng ở CROCS.
- "Ngày chính" của đợt (15, 25) chỉ đúng ở một số account — phải đo từng account, không giả định chung.

## 3. Mức chênh tổng target ↔ mức thật (hệ số k, T12)

| Account | Tổng target T12 | Mức thật trên lịch hiện tại | k |
|---|---|---|---|
| CROCS TikTok | 5,959 tỷ | ≈5,9 tỷ | 1,01 |
| Franklin TikTok | 1,0 tỷ | ≈637M | 1,57 |
| VERA Shopee | 1,15 tỷ | ≈818M | 1,41 |
| VERA TikTok | 1,0 tỷ | ≈506M | 1,98 |
| FUJIWA TikTok | 450M | ≈105M | 4,3 |
| Franklin Shopee | 500M | ≈107M | 4,7 |

Engine dự báo của app (Kế Hoạch Tháng) và "target khả thi 80%" thấp hơn nhiều so với các tổng này (ví dụ FUJIWA 92M/65M). Người dùng chủ động giữ tổng.

## 4. Quyết định của người dùng (01/12)

- Giữ cách chia theo GMV thật mỗi giờ; KHÔNG ép tỷ trọng lịch sử (vì ngày thường chỉ còn 1–2 ca do ca huỷ, ép tỷ trọng sẽ đẩy target/giờ ngày thường quá cao).
- Áp dụng cho cả 6 account, duyệt từng cái.
- Lỗ hổng còn mở: ô "Target theo nhóm ngày" của 6 plan trống ⇒ bấm "Chia lại theo lịch hiện có" mà không nhập nhóm sẽ ghi đè hình dạng này.

## 5. Hạn chế (đọc trước khi tin các số)

- Tất cả đề xuất fit trên CHÍNH dữ liệu lịch sử; CHƯA có kiểm walk-forward (đoán tháng sau từ các tháng trước) nên chưa chứng minh tốt hơn engine v2.
- Backtest 09/10 (ghi ở `docs/WORKSPACE_HISTORY.md`, "Engine chia target ca v2"): chia theo giờ 27,2% → engine cũ 22,8% → GLM 22,0% → trộn 21,8% sai số ca; phần còn lại ~22% là nhiễu từng ca, trần fit 18%. Cải thiện từ hồ sơ riêng nhiều khả năng chỉ ~1–2 điểm %, trừ trường hợp D-Day ngày đôi của VERA Shopee (lệch rất lớn).
- Ghi chú trong engine: "vị trí ngày trong D-Day" đã thử trên CROCS TikTok và không giúp — khớp với CROCS phẳng ở D-Day; nhưng VERA Shopee có ngày đôi nổi rõ ⇒ nên cho phép bật theo account có kiểm chứng.
- Mẫu mỏng: FUJIWA (1 tháng), Franklin Shopee (2 tháng), Franklin TikTok (4 tháng). Rà lại khi có thêm tháng.
- 30–31/12 chưa có mẫu.

## 6. Đề xuất nâng cấp engine (chưa làm)

Không thay engine v2; mở rộng thành **hồ sơ theo account**:
1. Prior tỷ trọng nhóm ngày theo LỊCH SỬ từng account thay cho % cố định 21/16/18/45 khi ô nhóm trống.
2. Cho phép hệ số vị trí D-Day (ngày đôi) và "ngày chính" Mid/Pay bật theo account, qua cổng walk-forward có sẵn; tắt khi mẫu < ngưỡng.
3. Gộp lớp khi mẫu thưa (shrink về trung bình gộp nhiều account), có ngưỡng số tháng.
4. Chặn target/giờ trần so với GMV/giờ thật khi dồn target từ ca huỷ (tránh ca đơn lẻ mang cả ngày).
5. Hiển thị hồ sơ + cỡ mẫu ở AI Training Center (một nơi cấu hình), đo bằng bảng backtest trước khi đổi logic.
Điều kiện trước khi build: chạy backtest walk-forward 6 account, so engine v2 hiện tại với hồ sơ account.

## 7. Kết quả backtest walk-forward (01/12/2026) — `scratchpad/backtest_profile.ts`

Cách đo: dùng đúng bộ đo của engine v2 (`prepareBacktest` + `scoreBacktest`, tham số mặc định, ≥ 2 tháng lịch sử, chia đúng tổng GMV thật của tháng thử, sai số = |chia − thật| ÷ GMV thật). Thêm phương án "hồ sơ account" = GMV/giờ thật theo lớp ngày (xem mục 1) fit chỉ từ các tháng TRƯỚC; biến thể thô (không co), co về GMV/giờ chung của bucket với 15 giờ, gộp Mid/Pay.

Sai số ca theo account (gộp các tháng thử): 

| Account (số fold) | Chia theo giờ | Engine v2 | Hồ sơ thô | Hồ sơ co 15h |
|---|---|---|---|---|
| VERA Shopee (T8–T11) | 67,9% | 45,7% | **40,0%** | 42,6% |
| VERA TikTok (T8–T11) | 36,1% | 34,3% | **31,1%** | 31,3% |
| Franklin TikTok (T10–T11) | 70,6% | 68,9% | **57,9%** | 57,0% |
| CROCS TikTok (T8–T11) | 30,7% | **27,4%** | 29,4% | 28,5% |
| Franklin Shopee, FUJIWA TikTok | không đủ tháng để thử (cần ≥ 2 tháng trước + ≥ 15 ca tháng thử) | | | |
| **Gộp 4 account** | 36,6% | 31,3% | 31,6% | 31,2% |

Theo từng tháng thử (ca): hồ sơ thô tốt hơn v2 ở 3/4 tháng VERA Shopee (T9: 26,3% vs 38,4%), 3/4 tháng VERA TikTok, 2/2 tháng Franklin TikTok; kém hơn ở 3/4 tháng CROCS.

Kết luận: gộp chung thì KHÔNG hơn engine v2 (31,2–31,6% vs 31,3%). Lợi ích tập trung ở VERA (cả hai sàn) và Franklin TikTok; CROCS thì engine v2 tốt hơn (hồ sơ fit quá khít). Franklin TikTok chỉ 2 fold, rất nhiễu. Chọn "account nào dùng hồ sơ" sau khi đã thấy kết quả là chọn trong mẫu ⇒ cần cổng walk-forward tự chọn theo account chứ không chọn tay.
