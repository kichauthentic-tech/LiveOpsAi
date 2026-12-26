-- Kiểm 0263: talents_secure có left_on, phần che lương/SĐT giữ như 0198, view vẫn chỉ đọc; vận hành ghi được ngày nghỉ, talent thì không.
-- Cách chạy: xem README.md (cluster tạm). Bộ kiểm TỰ dựng bảng tối thiểu + chạy migration; ERROR là hỏng.
\set ON_ERROR_STOP on
do $r$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
end $r$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create or replace function current_user_role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
create or replace function current_user_talent_id() returns uuid language sql stable as $$ select nullif(current_setting('t.talent', true), '')::uuid $$;
drop table if exists talents cascade;
create table talents (id uuid primary key, name text, avatar text, role text, gender text, niches text[], avg_gmv_per_session numeric, total_gmv numeric,
  ctr_avg numeric, cvr_avg numeric, rate_per_session numeric, commission_rate numeric, overall_score int, availability_status text, brands_worked_with text[],
  phone text, date_of_birth date, profile_id uuid, created_at timestamptz default now(), updated_at timestamptz default now(), rate_per_hour numeric,
  nickname text, assistant_rate_per_hour numeric);
alter table talents enable row level security;
create policy talents_write_ceo_ops on talents for all to authenticated using ((select current_user_role()) in ('ceo','operations','admin')) with check ((select current_user_role()) in ('ceo','operations','admin'));
grant usage on schema public, auth to authenticated, anon;
grant insert, update, delete, select (id) on talents to authenticated;
insert into talents (id, name, nickname, phone, assistant_rate_per_hour) values
  ('11111111-1111-1111-1111-111111111111', 'A', 'a', '0901', 50000), ('22222222-2222-2222-2222-222222222222', 'B', 'b', '0902', 60000);

\i supabase/migrations/0263_talent_left_on.sql
\i supabase/migrations/0263_talent_left_on.sql

set role authenticated;
set t.role = 'operations';
update talents set left_on = '2026-12-26' where id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  if (select left_on from talents_secure where name = 'A') is distinct from date '2026-12-26' then raise exception 'S1: ops ghi ngày nghỉ không ăn'; end if;
  if (select assistant_rate_per_hour from talents_secure where name = 'A') is not null then raise exception 'S2: ops thấy lương'; end if;
end $$;
set t.role = 'talent'; set t.talent = '22222222-2222-2222-2222-222222222222';
update talents set left_on = null where id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  if (select left_on from talents_secure where name = 'A') is distinct from date '2026-12-26' then raise exception 'S3: talent xoá được ngày nghỉ / không đọc được left_on'; end if;
  if (select phone from talents_secure where name = 'A') is not null then raise exception 'S4: talent thấy SĐT người khác'; end if;
  if (select assistant_rate_per_hour from talents_secure where name = 'B') is distinct from 60000 then raise exception 'S5: talent không thấy lương của mình'; end if;
end $$;
do $$ begin
  begin
    update talents_secure set left_on = null;
    raise exception 'S6: view ghi được';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select '0263 OK' as ket_qua;
