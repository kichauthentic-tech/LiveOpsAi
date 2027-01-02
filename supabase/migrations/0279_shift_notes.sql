-- 0279 - Lưu ý ca: việc trợ live và host cần biết trong ngày (03/01/2027).
--
-- Một dòng = một ý của một brand x sàn: hết hàng (out), cần đẩy (push), khuyến mãi / deal (deal), lưu ý khác (note).
--   source = 'manual': OPS hoặc trainer ghi ở Bảng Vận Hành.
--   source = 'shop'  : lấy từ Seller Center, data_at = giờ lấy số. Lấy lần mới thì thay hết dòng 'shop' cũ của kênh đó (replace_shop_notes).
--                      Chỉ hiện ngày lấy và ngày kế tiếp: đo tháng 12, số tồn cũ 4 ngày đã bỏ sót 21-29% phân loại hết hàng.
--   source = 'team'  : trợ live / host báo hết hàng ngay trong ca (report_out_of_stock), chỉ hiện trong ngày.
-- Talent đọc, báo hết hàng, báo một dòng chưa đúng. Không sửa, không xoá được dòng nào.
-- Brand KHÔNG đọc được. Không đụng bảng cũ. Chạy lại không sao. Nên chạy trước khi deploy; app bản mới chưa có bảng thì ẩn khối này.

create table if not exists public.shift_notes (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  platform text not null check (platform in ('TikTok', 'Shopee')),
  kind text not null check (kind in ('out', 'push', 'deal', 'note')),
  body text not null check (char_length(btrim(body)) between 1 and 300),
  from_date date not null,
  to_date date not null,
  source text not null default 'manual' check (source in ('manual', 'shop', 'team')),
  data_at timestamptz,
  sort_no integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  wrong_by_name text,
  wrong_at timestamptz,
  check (to_date >= from_date),
  check ((source = 'shop') = (data_at is not null))
);
create index if not exists shift_notes_to_date_idx on public.shift_notes (to_date);

-- Tên người ghi lấy từ hồ sơ, không tin tên client gửi lên.
create or replace function private.trg_shift_note_author() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_by := auth.uid();
  new.created_by_name := coalesce((select name from public.profiles where id = auth.uid()), '');
  return new;
end $$;
revoke all on function private.trg_shift_note_author() from public;
drop trigger if exists shift_note_author on public.shift_notes;
create trigger shift_note_author before insert on public.shift_notes for each row execute function private.trg_shift_note_author();

alter table public.shift_notes enable row level security;
revoke all on public.shift_notes from public, anon, authenticated;
grant select, insert, update, delete on public.shift_notes to authenticated;

drop policy if exists shift_notes_read on public.shift_notes;
create policy shift_notes_read on public.shift_notes for select to authenticated
  using ((select current_user_role())::text in ('ceo', 'admin', 'operations', 'trainer', 'talent'));
drop policy if exists shift_notes_insert on public.shift_notes;
create policy shift_notes_insert on public.shift_notes for insert to authenticated
  with check ((select current_user_role())::text in ('ceo', 'admin', 'operations', 'trainer'));
drop policy if exists shift_notes_update on public.shift_notes;
create policy shift_notes_update on public.shift_notes for update to authenticated
  using ((select current_user_role())::text in ('ceo', 'admin', 'operations', 'trainer'))
  with check ((select current_user_role())::text in ('ceo', 'admin', 'operations', 'trainer'));
drop policy if exists shift_notes_delete on public.shift_notes;
create policy shift_notes_delete on public.shift_notes for delete to authenticated
  using ((select current_user_role())::text in ('ceo', 'admin', 'operations', 'trainer'));

-- Thay toàn bộ dòng lấy từ sàn của một kênh. p_lines = [{"kind": "out", "body": "..."}].
create or replace function public.replace_shop_notes(p_brand_id uuid, p_platform text, p_data_at timestamptz, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (p_data_at at time zone 'Asia/Ho_Chi_Minh')::date;
  n integer;
begin
  if coalesce((select current_user_role())::text, '') not in ('ceo', 'admin', 'operations', 'trainer') then
    raise exception 'Chỉ OPS hoặc trainer ghi được lưu ý ca.' using errcode = '42501';
  end if;
  if p_data_at is null or p_data_at > now() + interval '10 minutes' then
    raise exception 'Giờ lấy số chưa đúng.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 60 then
    raise exception 'Cần từ 1 đến 60 dòng.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('shift_notes' || p_brand_id::text || p_platform));
  delete from shift_notes where brand_id = p_brand_id and platform = p_platform and source = 'shop';
  insert into shift_notes (brand_id, platform, kind, body, from_date, to_date, source, data_at, sort_no)
  select p_brand_id, p_platform, x.value ->> 'kind', btrim(x.value ->> 'body'), d, d + 1, 'shop', p_data_at, x.ordinality::integer
    from jsonb_array_elements(p_lines) with ordinality x;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.replace_shop_notes(uuid, text, timestamptz, jsonb) from public, anon;
grant execute on function public.replace_shop_notes(uuid, text, timestamptz, jsonb) to authenticated;

-- Trợ live / host báo hết hàng giữa ca. Ngày theo giờ Việt Nam; ca qua đêm thì app gửi ngày của ca.
create or replace function public.report_out_of_stock(p_brand_id uuid, p_platform text, p_date date, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if coalesce((select current_user_role())::text, '') not in ('ceo', 'admin', 'operations', 'trainer', 'talent') then
    raise exception 'Tài khoản này không báo hết hàng được.' using errcode = '42501';
  end if;
  if p_date is null or p_date not between d - 1 and d + 7 then
    raise exception 'Ca này không còn nhận báo hết hàng.' using errcode = '22023';
  end if;
  if (select count(*) from shift_notes where created_by = auth.uid() and source = 'team' and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Bạn đã báo 30 lần trong ngày. Nhắn OPS nếu còn hàng hết.' using errcode = '22023';
  end if;
  insert into shift_notes (brand_id, platform, kind, body, from_date, to_date, source)
  values (p_brand_id, p_platform, 'out', btrim(p_body), least(p_date, d), greatest(p_date, d), 'team');
end $$;
revoke all on function public.report_out_of_stock(uuid, text, date, text) from public, anon;
grant execute on function public.report_out_of_stock(uuid, text, date, text) to authenticated;

-- Báo một dòng chưa đúng: dòng vẫn còn, hiện tên người báo để cả ca và OPS cùng biết. OPS sửa, giữ hoặc xoá.
create or replace function public.flag_shift_note(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce((select current_user_role())::text, '') not in ('ceo', 'admin', 'operations', 'trainer', 'talent') then
    raise exception 'Tài khoản này không báo được.' using errcode = '42501';
  end if;
  update shift_notes
     set wrong_by_name = coalesce((select name from profiles where id = auth.uid()), ''), wrong_at = now()
   where id = p_id and wrong_at is null;
end $$;
revoke all on function public.flag_shift_note(uuid) from public, anon;
grant execute on function public.flag_shift_note(uuid) to authenticated;

notify pgrst, 'reload schema';
