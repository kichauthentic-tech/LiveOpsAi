-- 0260 - GHI CHÚ INSIGHT DƯỚI TỪNG PHẦN CỦA DASHBOARD (user 20/12/2026, để làm Báo Cáo Tuần)
--
-- Mỗi (tuần, khoá phần) một ghi chú tự do, sửa được (20/12: giữ theo tuần, KHÔNG đổi cột). App ghi month = tháng của thứ Hai và
-- note_key = '<thứ Hai YYYY-MM-DD>|<khoá phần>', ví dụ '2026-12-14|all:table', '2026-12-14|acc:<brandId>:<sàn>:metrics'. Ghi chú là nội bộ agency: chỉ ceo/operations/admin đọc và ghi
-- (brand và talent không thấy). Chạy lại nhiều lần vẫn an toàn. Chưa chạy bảng này thì app lưu tạm trên máy người dùng.

create table if not exists public.dashboard_notes (
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  note_key text not null check (char_length(note_key) between 1 and 200),
  body text not null default '',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (month, note_key)
);

alter table public.dashboard_notes enable row level security;

drop policy if exists "dashboard_notes_ops_all" on public.dashboard_notes;
create policy "dashboard_notes_ops_all" on public.dashboard_notes for all
  using ((select current_user_role()) in ('ceo', 'operations', 'admin'))
  with check ((select current_user_role()) in ('ceo', 'operations', 'admin'));
