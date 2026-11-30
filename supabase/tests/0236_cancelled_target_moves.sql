-- Kiểm migration 0236 (dồn target ca huỷ) trên Postgres TRỐNG bằng bảng giả tối thiểu — KHÔNG phải bản replay cả chuỗi.
-- Cách chạy (01/12): initdb tạm → psql -f file này phần SCHEMA → nạp guard_locked_plan_slot (cắt từ 0185, kèm trigger
-- trg_guard_locked_plan_slot) → psql -f 0236 → psql -f phần KỊCH BẢN. Hôm nay giả định 01/12/2026 (ngày ca trong kịch bản tính từ đó).
-- Kết quả mong đợi (đã chạy 01/12): S1 c=0 (đã dồn 20M), b 10→15, d 30→45; S2 trả về 10/20/30; S3 f=80; S4 d giữ 30, 0 dòng nhật ký;
-- S5 a giữ 7M; S6 Mid-Month duy nhất chia cả tháng, tổng giữ 172M; S7 có app.retarget_plan ⇒ không dồn; S8 tổng giữ đúng từng đồng.

-- ===== SCHEMA =====
create role anon; create role authenticated;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function current_user_role() returns text language sql as $$ select coalesce(current_setting('test.role', true),'operations') $$;
create table brand_month_plans (id uuid primary key default gen_random_uuid(), month date, status text, camp_ranges jsonb default '{}');
create type session_status as enum ('Live Now', 'Upcoming', 'Completed', 'Cancelled');
create table live_sessions (id uuid primary key default gen_random_uuid(), date date, start_time time, end_time time, status session_status default 'Upcoming');
create table shift_slots (id uuid primary key default gen_random_uuid(), date date, start_time time, end_time time, status text, session_id uuid references live_sessions(id));
create table brand_month_plan_slots (id uuid primary key default gen_random_uuid(), plan_id uuid references brand_month_plans(id), date date, start_time time, end_time time, target_gmv numeric default 0, slot_id uuid references shift_slots(id) on delete set null, unique(plan_id,date,start_time,end_time));
create table plan_target_audit (batch_id uuid, plan_id uuid, plan_slot_id uuid, date date, start_time time, end_time time, old_target numeric, new_target numeric, note text, changed_by uuid);

-- ===== KỊCH BẢN =====
\set ON_ERROR_STOP 1
insert into brand_month_plans(id,month,status) values ('11111111-1111-1111-1111-111111111111','2026-12-01','draft');
-- slots: d=daily, D=dday(10-12), today 01/12
create function mk(tag text, d date, st time, en time, tgt numeric, sess boolean) returns void language plpgsql as $$
declare v_s uuid; v_sl uuid := (tag||'0000000-0000-0000-0000-000000000000')::uuid;
begin
  if sess then insert into live_sessions(date,start_time,end_time) values (d,st,en) returning id into v_s; end if;
  insert into shift_slots(id,date,start_time,end_time,status,session_id) values (v_sl,d,st,en, case when sess then 'finalized' else 'open' end, v_s);
  insert into brand_month_plan_slots(plan_id,date,start_time,end_time,target_gmv,slot_id) values ('11111111-1111-1111-1111-111111111111',d,st,en,tgt,v_sl);
end $$;
select mk('a','2026-12-01','20:00','23:00',7000000,true);   -- hôm nay
select mk('b','2026-12-02','20:00','23:00',10000000,true);
select mk('c','2026-12-03','20:00','23:00',20000000,false);
select mk('d','2026-12-04','20:00','23:00',30000000,true);
select mk('e','2026-12-10','20:00','23:00',40000000,false); -- D-Day
select mk('f','2026-12-11','20:00','23:00',40000000,true);  -- D-Day
select mk('9','2026-12-13','20:00','23:00',25000000,true);  -- Mid-Month duy nhất
update brand_month_plans set status='locked';
create view v as select left(slot_id::text,1) k, date, target_gmv/1e6 t, cancelled_target/1e6 moved from brand_month_plan_slots order by date;
create function total() returns numeric language sql as $$ select sum(target_gmv)/1e6 from brand_month_plan_slots $$;
\echo == S1 huỷ ca mở c (03/12, daily 20M) bởi ops
update shift_slots set status='cancelled' where id='c0000000-0000-0000-0000-000000000000';
select * from v; select total();
\echo == S2 mở lại c
update shift_slots set status='open' where id='c0000000-0000-0000-0000-000000000000';
select * from v where k in ('b','c','d'); select total();
\echo == S3 huỷ D-Day e (10/12) -> f
update shift_slots set status='cancelled' where id='e0000000-0000-0000-0000-000000000000';
select * from v where k in ('e','f');
\echo == S4 cancel_session + mở lại ca chờ trong 1 transaction (ca d) -> không đổi
begin;
update live_sessions set status='Cancelled' where id=(select session_id from shift_slots where id='d0000000-0000-0000-0000-000000000000');
update shift_slots set status='open', session_id=null where id='d0000000-0000-0000-0000-000000000000';
commit;
select * from v where k='d'; select count(*) audit_rows_for_d from plan_target_audit where note like '%04/12%';
\echo == S5 huỷ ca hôm nay a (phiên Cancelled) -> giữ 7M
update live_sessions set status='Cancelled' where id=(select session_id from shift_slots where id='a0000000-0000-0000-0000-000000000000');
select * from v where k='a';
\echo == S6 huỷ Mid-Month duy nhất (13/12, 25M) -> chia cả tháng (b,d,f)
update live_sessions set status='Cancelled' where id=(select session_id from shift_slots where id='90000000-0000-0000-0000-000000000000');
select * from v; select total();
\echo == S7 chia lại kiểu rebase (app.retarget_plan đặt) gắn ca 9 sang ca sống -> không dồn, chỉ xoá dấu
begin;
select set_config('app.retarget_plan','11111111-1111-1111-1111-111111111111',true);
update brand_month_plan_slots set slot_id='b0000000-0000-0000-0000-000000000000' where slot_id='90000000-0000-0000-0000-000000000000' and false; -- no-op guard
insert into shift_slots(id,date,start_time,end_time,status) values ('80000000-0000-0000-0000-000000000000','2026-12-13','20:00','23:00','open');
update brand_month_plan_slots set slot_id='80000000-0000-0000-0000-000000000000' where slot_id='90000000-0000-0000-0000-000000000000';
commit;
select * from v where date='2026-12-13'; select total();
\echo == S8 làm tròn: đặt b=10.000.001 rồi huỷ b
begin; select set_config('test.role','admin',true);
update brand_month_plan_slots set target_gmv=10000001 where slot_id='b0000000-0000-0000-0000-000000000000';
commit;
select total() before;
update live_sessions set status='Cancelled' where id=(select session_id from shift_slots where id='b0000000-0000-0000-0000-000000000000');
select total() after, (select sum(target_gmv) from brand_month_plan_slots) exact, (select min(target_gmv) from brand_month_plan_slots) min_target;
