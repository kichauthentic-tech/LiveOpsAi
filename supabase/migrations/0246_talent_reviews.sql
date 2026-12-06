-- 0246: GHI CHÚ REVIEW THÁNG TỪNG NGƯỜI (màn Review Đội Live, thay bảng xếp hạng của Hiệu Suất Host — 06/12/2026).
-- Trainer review từng host / trợ live mỗi tháng: một đánh giá ngắn + việc cần làm. Tháng sau màn hiện lại việc của tháng trước để đối chiếu.
-- TUỲ CHỌN — không ô nào bắt buộc, không chặn luồng nào. Một dòng = (month, talent_id).
-- Chỉ ceo / operations / trainer / admin đọc + ghi (host/trợ không thấy review của mình hay người khác).
-- updated_by / updated_at do trigger ghi (không phụ thuộc app nhớ gửi).

create table if not exists talent_reviews (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  talent_id uuid not null references talents(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 2000),
  action text not null default '' check (char_length(action) <= 1000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (month, talent_id)
);
create index if not exists idx_talent_reviews_talent on talent_reviews (talent_id, month);

create or replace function talent_reviews_stamp() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists talent_reviews_stamp on talent_reviews;
create trigger talent_reviews_stamp before insert or update on talent_reviews
  for each row execute function talent_reviews_stamp();

alter table talent_reviews enable row level security;
drop policy if exists "talent_reviews_read_staff" on talent_reviews;
create policy "talent_reviews_read_staff" on talent_reviews for select
  using ((select current_user_role()) in ('ceo', 'operations', 'trainer', 'admin'));
drop policy if exists "talent_reviews_write_staff" on talent_reviews;
create policy "talent_reviews_write_staff" on talent_reviews for all
  using ((select current_user_role()) in ('ceo', 'operations', 'trainer', 'admin'))
  with check ((select current_user_role()) in ('ceo', 'operations', 'trainer', 'admin'));

notify pgrst, 'reload schema';
