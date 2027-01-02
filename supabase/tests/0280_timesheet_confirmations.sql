-- Kiểm 0280 trên DB đã replay cả chuỗi (README, mục "Replay cả chuỗi"). In OK từng mục; RAISE là hỏng.
begin;
create function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
create function pg_temp.fails(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like p_like then raise notice 'OK chặn: %', sqlerrm; return; end if;
    raise exception 'sai lỗi: %', sqlerrm;
  end;
  raise exception 'đáng ra phải chặn: %', p_sql;
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@t'), ('00000000-0000-0000-0000-0000000000b1', 'b@t'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@t'), ('00000000-0000-0000-0000-0000000000d1', 'd@t');
insert into talents (id, name) values ('00000000-0000-0000-0000-00000000000a', 'An'), ('00000000-0000-0000-0000-00000000000b', 'Bình');
insert into brands (id, name) values ('00000000-0000-0000-0000-0000000000f1', 'B');
insert into profiles (id, email, name, role, status, assigned_talent_id) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@t', 'An', 'talent', 'Active', '00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@t', 'Bình', 'talent', 'Active', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@t', 'Admin', 'admin', 'Active', null),
  ('00000000-0000-0000-0000-0000000000d1', 'd@t', 'Ops', 'operations', 'Active', null)
on conflict (id) do update set role = excluded.role, status = excluded.status, assigned_talent_id = excluded.assigned_talent_id;
set local session_replication_role = replica;
insert into live_sessions (id, title, brand_id, host_id, date, start_time, end_time, status) values
  ('00000000-0000-0000-0000-000000000051', 'ca', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', '2026-12-05', '09:00', '12:00', 'Completed'),
  ('00000000-0000-0000-0000-000000000052', 'ca', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000b', '2026-12-06', '09:00', '12:00', 'Completed');
set local session_replication_role = origin;

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
do $$ declare r timesheet_confirmations; begin
  r := submit_my_timesheet('2026-12', '[{"session_id":"00000000-0000-0000-0000-000000000051","role":"host","minutes":180,"night":0}]');
  assert r.status = 'confirmed' and (r.lines->0->>'minutes')::int = 180; raise notice 'OK xác nhận';
  r := submit_my_timesheet('2026-12', '[{"session_id":"00000000-0000-0000-0000-000000000051","role":"host","minutes":180,"night":0}]', '[{"session_id":"00000000-0000-0000-0000-000000000051","note":" thiếu 15p "}]');
  assert r.status = 'disputed' and r.disputes->0->>'note' = 'thiếu 15p'; assert (select count(*) from timesheet_confirmations) = 1; raise notice 'OK báo sai thay lần trước';
end $$;
select pg_temp.fails($q$select submit_my_timesheet('2026-12', '[{"session_id":"00000000-0000-0000-0000-000000000052","role":"host","minutes":180,"night":0}]')$q$, 'Lịch ca vừa đổi%');
select pg_temp.fails($q$select submit_my_timesheet('2026-12', '[]')$q$, 'Bảng công không hợp lệ%');
select pg_temp.fails($q$select submit_my_timesheet('2099-12', '[{"session_id":"00000000-0000-0000-0000-000000000051"}]')$q$, 'Hết tháng%');
select pg_temp.fails($q$select submit_my_timesheet('2026-12', '[{"session_id":"00000000-0000-0000-0000-000000000051","role":"host","minutes":180,"night":0}]', '[{"session_id":"00000000-0000-0000-0000-000000000051","note":" "}]')$q$, 'Ghi rõ%');
select pg_temp.fails($q$insert into timesheet_confirmations (talent_id, month, status, lines) values ('00000000-0000-0000-0000-00000000000a', '2026-11', 'confirmed', '[]')$q$, 'permission denied%');
select pg_temp.fails($q$update timesheet_confirmations set status = 'confirmed'$q$, 'permission denied%');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin assert (select count(*) from timesheet_confirmations) = 0; raise notice 'OK talent khác không đọc được'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
do $$ begin assert (select count(*) from timesheet_confirmations) = 0; raise notice 'OK ops không đọc được'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
do $$ begin assert (select count(*) from timesheet_confirmations) = 1; raise notice 'OK admin đọc được'; end $$;
select pg_temp.fails($q$select submit_my_timesheet('2026-12', '[{"session_id":"00000000-0000-0000-0000-000000000051"}]')$q$, 'Chỉ host%');
set local role anon;
select pg_temp.fails($q$select count(*) from timesheet_confirmations$q$, 'permission denied%');
select pg_temp.fails($q$select submit_my_timesheet('2026-12', '[]')$q$, 'permission denied%');
rollback;
