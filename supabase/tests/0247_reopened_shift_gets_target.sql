-- Kiểm 0247 (ca huỷ mở lại tự nhận target) trên Postgres TRỐNG bằng bảng giả tối thiểu — KHÔNG phải replay cả chuỗi migration.
-- Chạy từ thư mục gốc, trên một DB trống:  psql -v ON_ERROR_STOP=1 -f supabase/tests/0247_reopened_shift_gets_target.sql
-- File tự nạp guard_locked_plan_slot (cắt từ 0185), 0219, 0236, 0247. Ngày ca tính theo "hôm nay" nên chạy lúc nào cũng được.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create role anon; create role authenticated;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function current_user_role() returns text language sql as $$ select 'operations'::text $$;
create type session_status as enum ('Live Now', 'Upcoming', 'Completed', 'Cancelled');
create type session_platform as enum ('TikTok', 'Shopee');
create table brand_month_plans (id uuid primary key default gen_random_uuid(), brand_id uuid, platform text default 'TikTok', month date, status text, camp_ranges jsonb default '{}');
create table live_sessions (id uuid primary key default gen_random_uuid(), brand_id uuid, platform session_platform default 'TikTok', date date, start_time time, end_time time, status session_status default 'Upcoming');
create table shift_slots (id uuid primary key default gen_random_uuid(), brand_id uuid, platform session_platform default 'TikTok', date date, start_time time, end_time time, status text, session_id uuid references live_sessions(id));
create table brand_month_plan_slots (id uuid primary key default gen_random_uuid(), plan_id uuid references brand_month_plans(id), date date, start_time time, end_time time, target_gmv numeric default 0, slot_id uuid references shift_slots(id) on delete set null, unique (plan_id, date, start_time, end_time));
create table plan_target_audit (batch_id uuid, plan_id uuid, plan_slot_id uuid, date date, start_time time, end_time time, old_target numeric, new_target numeric, note text, changed_by uuid);

\! awk '/^create or replace function guard_locked_plan_slot\(\)/,/^\$\$;/' supabase/migrations/0185*.sql > /tmp/guard_0185.sql
\i /tmp/guard_0185.sql
create trigger trg_guard_locked_plan_slot before insert or update or delete on brand_month_plan_slots for each row execute function guard_locked_plan_slot();
\i supabase/migrations/0219_relink_plan_slot_on_reopen.sql
\i supabase/migrations/0236_cancelled_target_moves.sql
\i supabase/migrations/0247_reopened_shift_gets_target.sql
\i supabase/migrations/0247_reopened_shift_gets_target.sql

create function today() returns date language sql as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
-- Ca thứ n (ngày = hôm nay + n), khung giờ h→h+3; target theo triệu. dead = đang huỷ sẵn (chưa từng có target).
create function mk(tag text, n int, h int, tgt numeric, dead boolean, sess boolean default true) returns void language plpgsql as $$
declare
  v_s uuid; v_sl uuid := md5(tag)::uuid; v_d date := today() + n; v_st time := make_time(h, 0, 0); v_en time := make_time((h + 3) % 24, 0, 0);
  v_b uuid := '22222222-2222-2222-2222-222222222222';
begin
  if sess then
    insert into live_sessions (id, brand_id, date, start_time, end_time, status)
    values (md5('s' || tag)::uuid, v_b, v_d, v_st, v_en, case when dead then 'Cancelled' else 'Upcoming' end::session_status) returning id into v_s;
  end if;
  insert into shift_slots (id, brand_id, date, start_time, end_time, status, session_id)
  values (v_sl, v_b, v_d, v_st, v_en, case when dead then 'cancelled' when sess then 'finalized' else 'open' end, v_s);
  insert into brand_month_plan_slots (plan_id, date, start_time, end_time, target_gmv, slot_id)
  values ('11111111-1111-1111-1111-111111111111', v_d, v_st, v_en, tgt * 1e6, v_sl);
end $$;

insert into brand_month_plans (id, brand_id, month, status)
values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', date_trunc('month', today())::date, 'draft');
select mk('a', 1, 20, 12, false);
select mk('b', 2, 20, 12, false);
select mk('c', 3, 20, 12, false);
select mk('d', 3, 10, 0, true);          -- huỷ từ trước khi có target (khôi phục ca)
select mk('e', 4, 10, 0, true, false);   -- ca mở huỷ (mở lại tại Điều Phối)
select mk('f', 4, 20, 12, false);
select mk('g', 5, 20, 0, false);         -- đang chạy, người cố ý để 0
select mk('h', 6, 20, 0, true);          -- huỷ, mở lại bằng ca mới đúng khung (0219)
select mk('i', 7, 20, 12, false);
update brand_month_plans set status = 'locked';

create function t(tag text) returns numeric language sql as $$
  select target_gmv from brand_month_plan_slots where date = (select date from shift_slots where id = md5(tag)::uuid)
    and start_time = (select start_time from shift_slots where id = md5(tag)::uuid)
$$;
create function total() returns numeric language sql as $$ select sum(target_gmv) from brand_month_plan_slots $$;
create function check_(label text, ok boolean) returns text language plpgsql as $$
begin
  if ok is not true then raise exception 'SAI: %', label; end if;
  return 'ok  ' || label;
end $$;
select total() as before \gset

-- S1: khôi phục ca huỷ (phiên + slot cùng transaction) — đúng đường VERA TikTok 07/12.
begin;
update live_sessions set status = 'Upcoming' where id = md5('sd')::uuid;
update shift_slots set status = 'finalized' where id = md5('d')::uuid;
commit;
select check_('S1 ca khôi phục có target', t('d') > 0);
select check_('S1 gần mức ca cùng ngày sau khi giảm đều', t('d') between 9e6 and 12e6);
select check_('S1 tổng tháng giữ nguyên', total() = :before);
select check_('S1 chỉ cấp một lần', (select count(*) from plan_target_audit where note = 'Ca mở lại — cấp target') = 1);

-- S2: mở lại ca mở đã huỷ.
update shift_slots set status = 'open' where id = md5('e')::uuid;
select check_('S2 ca mở lại có target', t('e') > 0);
select check_('S2 tổng tháng giữ nguyên', total() = :before);
select check_('S3 ca đang chạy để 0 không bị đụng', t('g') = 0);

-- S4: huỷ rồi mở lại ca đang có target — 0236 trả đúng, 0247 không cấp thêm.
select t('b') as b0 \gset
update shift_slots set status = 'cancelled' where id = md5('b')::uuid;
update shift_slots set status = 'finalized' where id = md5('b')::uuid;
select check_('S4 lấy lại đúng số cũ (lệch làm tròn ≤ 5đ)', abs(t('b') - :b0) <= 5);
select check_('S4 không cấp thêm', (select count(*) from plan_target_audit where note = 'Ca mở lại — cấp target') = 2);
select check_('S4 tổng tháng giữ nguyên', total() = :before);

-- S5: tạo ca MỚI đúng khung ca đã huỷ.
insert into shift_slots (brand_id, date, start_time, end_time, status)
select brand_id, date, start_time, end_time, 'open' from shift_slots where id = md5('h')::uuid;
select check_('S5 ca tạo lại đúng khung có target', t('h') > 0);
select check_('S5 tổng tháng giữ nguyên', total() = :before);

-- S6: đang chia lại (app.retarget_plan) thì không chen.
begin;
select set_config('app.retarget_plan', '11111111-1111-1111-1111-111111111111', true);
update brand_month_plan_slots set target_gmv = 0 where slot_id = md5('a')::uuid;
commit;
select check_('S6 target 0 do người đặt giữ nguyên', t('a') = 0);
