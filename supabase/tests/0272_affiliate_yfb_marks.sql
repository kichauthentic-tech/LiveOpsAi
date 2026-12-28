-- Kiểm 0272 trên DB trắng: chỉ ceo, admin, operations đọc và ghi; dấu trùng khóa thì thay; xóa brand thì hết dấu.
-- Cách chạy: README. Cần brands, profiles, auth.uid(), current_user_role() (khối dưới tự dựng nếu chưa có).
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create or replace function public.current_user_role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
end $$;
grant usage on schema public, auth to authenticated, anon;
create table if not exists public.brands (id uuid primary key);
create table if not exists public.profiles (id uuid primary key);
\ir ../migrations/0272_affiliate_yfb_marks.sql
\ir ../migrations/0272_affiliate_yfb_marks.sql

insert into public.brands values ('00000000-0000-0000-0000-0000000000b1');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1');
do $$
declare n int; b uuid := '00000000-0000-0000-0000-0000000000b1'; r text;
begin
  set local role authenticated;
  perform set_config('t.uid', '00000000-0000-0000-0000-0000000000a1', true);
  foreach r in array array['ceo', 'admin', 'operations'] loop
    perform set_config('t.role', r, true);
    insert into public.brand_affiliate_yfb_marks (brand_id, platform, kind, key) values (b, 'TikTok', 'creator', 'an')
      on conflict (brand_id, platform, kind, key) do update set yfb = not public.brand_affiliate_yfb_marks.yfb;
  end loop;
  select count(*) into n from public.brand_affiliate_yfb_marks where updated_by is not null;
  if n <> 1 then raise exception 'phải còn đúng một dấu, có %', n; end if;
  raise notice 'OK ba vai nội bộ ghi được, dấu trùng khóa thì thay';
  foreach r in array array['brand', 'talent', ''] loop
    perform set_config('t.role', r, true);
    select count(*) into n from public.brand_affiliate_yfb_marks;
    if n <> 0 then raise exception 'vai % đọc được % dấu', r, n; end if;
    begin
      insert into public.brand_affiliate_yfb_marks (brand_id, platform, kind, key) values (b, 'TikTok', 'creator', 'x' || r);
      raise exception 'vai % ghi được', r;
    exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'OK brand, talent, chưa đăng nhập không đọc, không ghi được';
  set local role anon;
  begin perform count(*) from public.brand_affiliate_yfb_marks; raise exception 'anon đọc được'; exception when insufficient_privilege then null; end;
  raise notice 'OK anon bị chặn';
end $$;
delete from public.brands;
select case when count(*) = 0 then 'OK xóa brand thì hết dấu' else 'HỎNG' end from public.brand_affiliate_yfb_marks;
