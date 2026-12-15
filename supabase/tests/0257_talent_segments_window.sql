-- Kiểm 0257: talent đọc được đoạn của ca trong cửa sổ (kể cả ca người khác), KHÔNG đọc đoạn ca cũ của người khác.
-- Cách chạy: xem README.md (cluster tạm). Bộ kiểm TỰ dựng bảng tối thiểu + chạy migration; ERROR là hỏng.
\set ON_ERROR_STOP on
create extension if not exists pgcrypto;
do $r$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
end $r$;
create schema if not exists private;
drop table if exists session_staff_segments, live_sessions cascade;
create table live_sessions (id uuid primary key default gen_random_uuid(), date date not null, host_id uuid, co_host_id uuid);
create table session_staff_segments (session_id uuid references live_sessions(id), talent_id uuid, talent_name text, role text, from_min int, to_min int);
create or replace function current_user_role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
create or replace function current_user_talent_id() returns uuid language sql stable as $$ select nullif(current_setting('t.talent', true), '')::uuid $$;
-- bản 0147 của talent_on_session
create or replace function private.talent_on_session(p_session_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select current_user_talent_id() is not null
     and (exists (select 1 from live_sessions ls where ls.id = p_session_id and current_user_talent_id() in (ls.host_id, ls.co_host_id))
          or exists (select 1 from session_staff_segments g where g.session_id = p_session_id and g.talent_id = current_user_talent_id()));
$$;
alter table session_staff_segments enable row level security;
grant usage on schema private, public to authenticated;
grant select on session_staff_segments, live_sessions to authenticated;
grant execute on function private.talent_on_session(uuid), current_user_role(), current_user_talent_id() to authenticated;
create policy session_staff_segments_read on session_staff_segments for select to authenticated
  using ((select current_user_role()) in ('ceo','operations','admin') or ((select current_user_role()) = 'talent' and private.talent_on_session(session_id)));

\set mine   '''11111111-1111-1111-1111-111111111111'''
\set other  '''22222222-2222-2222-2222-222222222222'''
insert into live_sessions (id, date, host_id) values
  ('a0000000-0000-0000-0000-000000000001', current_date + 1, :other),   -- ca mai của người khác (có đổi người)
  ('a0000000-0000-0000-0000-000000000002', current_date - 30, :other),  -- ca cũ của người khác
  ('a0000000-0000-0000-0000-000000000003', current_date - 30, :mine);   -- ca cũ của mình
insert into session_staff_segments values
  ('a0000000-0000-0000-0000-000000000001', :other, 'B', 'host', 0, 60), ('a0000000-0000-0000-0000-000000000001', :other, 'C', 'host', 60, 120),
  ('a0000000-0000-0000-0000-000000000002', :other, 'B', 'host', 0, 120),
  ('a0000000-0000-0000-0000-000000000003', :mine, 'A', 'host', 0, 120);

\i supabase/migrations/0257_talent_sees_all_segments.sql

set role authenticated;
select set_config('t.role', 'talent', false), set_config('t.talent', '11111111-1111-1111-1111-111111111111', false);
do $$ declare n int; begin
  select count(*) into n from session_staff_segments where session_id = 'a0000000-0000-0000-0000-000000000001';
  if n <> 2 then raise exception 'A: ca mai của người khác phải thấy 2 đoạn, got %', n; end if;
  select count(*) into n from session_staff_segments where session_id = 'a0000000-0000-0000-0000-000000000002';
  if n <> 0 then raise exception 'B: ca cũ của người khác KHÔNG được thấy, got %', n; end if;
  select count(*) into n from session_staff_segments where session_id = 'a0000000-0000-0000-0000-000000000003';
  if n <> 1 then raise exception 'C: ca cũ của chính mình phải thấy, got %', n; end if;
  raise notice 'OK talent: cửa sổ + ca của mình';
end $$;
select set_config('t.role', 'brand', false);
do $$ declare n int; begin
  select count(*) into n from session_staff_segments;
  if n <> 0 then raise exception 'D: role brand không được thấy đoạn nào, got %', n; end if;
  raise notice 'OK brand: 0 dòng';
end $$;
select set_config('t.role', 'operations', false);
do $$ declare n int; begin
  select count(*) into n from session_staff_segments;
  if n <> 4 then raise exception 'E: ops thấy cả 4 dòng, got %', n; end if;
  raise notice 'OK ops: đủ';
end $$;
reset role;
