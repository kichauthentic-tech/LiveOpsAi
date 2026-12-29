# Quy tắc làm việc với Git (Bắt buộc)

- **KHÔNG tự ý `git push`** lên remote (cả nhánh phụ lẫn `main`) và **không tự mở PR** khi người dùng chưa kiểm tra (check) và xác nhận duyệt rõ ràng.
- Mọi thay đổi code/UI phải thực hiện và kiểm thử (`tsc`, `test`, `build`) ở **local** trước, sau đó báo tóm tắt cho người dùng kiểm tra trên local.
- Chỉ được chạy `git push` hoặc tạo/merge PR sau khi người dùng đã xem xong và yêu cầu push cụ thể.
