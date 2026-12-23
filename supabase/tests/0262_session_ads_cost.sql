-- Kiểm 0262 trên DB đã replay CẢ CHUỖI migration (README, mục "Replay cả chuỗi"). ERROR là hỏng. Tự rollback.
\set ON_ERROR_STOP on
begin;
insert into talents (id, name) values
  ('11111111-1111-1111-1111-111111111111', 'Host A'), ('22222222-2222-2222-2222-222222222222', 'Tro B'), ('33333333-3333-3333-3333-333333333333', 'Nguoi khac');
insert into live_sessions (id, title, brand_name, shop_tiktok_handle, studio_name, host_name, host_id, co_host_id, platform, date, start_time, end_time, status, actual_gmv)
select v.id::uuid, 't', 'B', '', '', 'A', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'TikTok', current_date - 1, v.st::time, v.en::time, v.stt::session_status, v.gmv
from (values ('a0000000-0000-0000-0000-000000000001', '10:00', '12:00', 'Completed', 5000000),
             ('a0000000-0000-0000-0000-000000000002', '13:00', '15:00', 'Completed', 0),
             ('a0000000-0000-0000-0000-000000000003', '16:00', '18:00', 'Cancelled', 0)) v(id, st, en, stt, gmv);

create or replace function current_user_role() returns user_role language sql stable as $$ select nullif(current_setting('t.role', true), '')::user_role $$;
create or replace function current_user_talent_id() returns uuid language sql stable as $$ select nullif(current_setting('t.talent', true), '')::uuid $$;
create function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$ begin execute p_sql; return false; exception when others then return true; end $$;

do $$
declare c1 uuid := 'a0000000-0000-0000-0000-000000000001'; r live_session_reports;
begin
  perform set_config('t.role', 'talent', true), set_config('t.talent', '33333333-3333-3333-3333-333333333333', true);
  if not pg_temp.refused(format('select set_session_ads_cost(%L, 1)', c1)) then raise exception 'A: người ngoài ca vẫn nhập được'; end if;
  perform set_config('t.role', '', true), set_config('t.talent', '', true);
  if not pg_temp.refused(format('select set_session_ads_cost(%L, 1)', c1)) then raise exception 'B: phiên không role vẫn nhập được'; end if;
  perform set_config('t.role', 'brand', true);
  if not pg_temp.refused(format('select set_session_ads_cost(%L, 1)', c1)) then raise exception 'C: brand vẫn nhập được'; end if;

  perform set_config('t.role', 'talent', true), set_config('t.talent', '22222222-2222-2222-2222-222222222222', true);
  perform set_session_ads_cost(c1, 1250000);
  select * into r from live_session_reports where session_id = c1;
  if r.ads_cost is distinct from 1250000 or r.submitted_at is not null or r.handover_at is not null then raise exception 'D: trợ nhập sai / bị coi là đã giao ca'; end if;

  if not pg_temp.refused(format('select set_session_ads_cost(%L, -1)', c1)) then raise exception 'E: nhận số âm'; end if;
  if not pg_temp.refused($q$select set_session_ads_cost('a0000000-0000-0000-0000-000000000002', 1)$q$) then raise exception 'F: ca chưa có số vẫn nhập được'; end if;
  if exists (select 1 from live_session_reports where session_id = 'a0000000-0000-0000-0000-000000000002') then raise exception 'F2: đẻ report'; end if;
  if not pg_temp.refused($q$select set_session_ads_cost('a0000000-0000-0000-0000-000000000003', 1)$q$) then raise exception 'G: ca huỷ vẫn nhập được'; end if;

  -- Giao ca sau khi nhập Ads: số Ads còn nguyên.
  update live_sessions set data_source = 'live_snapshot' where id = c1;
  perform submit_file_handover(c1, 0, 0, 1, false, 'ok');
  select * into r from live_session_reports where session_id = c1;
  if r.ads_cost is distinct from 1250000 or r.restart_count <> 1 or r.handover_at is null then raise exception 'H: giao ca làm mất Ads'; end if;

  perform set_config('t.talent', '11111111-1111-1111-1111-111111111111', true);
  perform set_session_ads_cost(c1, null);
  select * into r from live_session_reports where session_id = c1;
  if r.ads_cost is not null or r.restart_count <> 1 then raise exception 'I: host xoá Ads sai'; end if;
  raise notice 'OK 0262: 9 mục';
end $$;
rollback;
do $$ begin
  if has_function_privilege('anon', 'public.set_session_ads_cost(uuid, numeric)', 'execute') then raise exception 'K: anon gọi được'; end if;
  raise notice 'OK anon bị chặn';
end $$;
