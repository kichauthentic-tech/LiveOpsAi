-- 0235 — Dời CA CHỜ (shift_slot) ở Điều Phối Lịch Live ⇒ ca kế hoạch gắn với nó dời theo.
--
-- Bối cảnh (30/11–01/12): lưới Kế Hoạch Tháng T12 lệch lịch thật ở cả 6 kênh — 40 ca kế hoạch giữ giờ cũ trong khi ca chờ đã được
-- trainer dời giờ TRƯỚC khi công bố tuần (vd CROCS 17/12 kế hoạch 18–21 + 21–00, ca thật 18–20 + 20–23). 0185 chỉ đồng bộ khi CA
-- THẬT (live_sessions) đổi giờ; ca chờ đổi giờ rồi mới công bố thành ca thật thì ca thật sinh ra đúng giờ mới ngay từ đầu ⇒ trigger
-- 0185 không bao giờ chạy. Nay bắt luôn ở shift_slots: ca chờ đổi ngày/giờ ⇒ dòng kế hoạch trỏ tới nó (slot_id) dời theo.
-- Cùng luật 0185: chỉ dời giờ, không đổi target; ca dời sang tháng khác thì dòng kế hoạch giữ nguyên; đụng khoá duy nhất (kế hoạch đã
-- có dòng đúng giờ mới) thì bỏ qua dòng đó. Dùng lại cửa app.plan_time_sync của guard_locked_plan_slot (0185) ⇒ dời được cả ca đã
-- chốt người / ca ngày đã qua.
-- Ca chờ bị HUỶ thì dòng kế hoạch giữ nguyên (luật run-rate "ca kế hoạch huỷ giữ target", brand thấy gạch ngang); lưới Kế Hoạch Tháng
-- không cộng giờ/số ca của ca đã huỷ (client 01/12).
-- Thứ tự deploy: chạy lúc nào cũng được, độc lập với client. Chạy lại nhiều lần không sao.

create or replace function sync_shift_slot_plan_time(p_slot_id uuid) returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ss shift_slots%rowtype;
  v_ps record;
  v_n int := 0;
begin
  select * into v_ss from shift_slots where id = p_slot_id;
  if v_ss.id is null or v_ss.status = 'cancelled' then
    return 0;
  end if;
  for v_ps in
    select ps.id, ps.plan_id, ps.date, ps.start_time, ps.end_time, p.month
      from brand_month_plan_slots ps join brand_month_plans p on p.id = ps.plan_id
     where ps.slot_id = v_ss.id
  loop
    continue when v_ps.date = v_ss.date and v_ps.start_time = v_ss.start_time and v_ps.end_time = v_ss.end_time;
    continue when date_trunc('month', v_ss.date)::date <> v_ps.month;
    perform set_config('app.plan_time_sync', v_ps.plan_id::text, true);
    begin
      update brand_month_plan_slots set date = v_ss.date, start_time = v_ss.start_time, end_time = v_ss.end_time where id = v_ps.id;
      v_n := v_n + 1;
    exception when unique_violation then
      null; -- kế hoạch đã có dòng đúng giờ mới
    end;
    perform set_config('app.plan_time_sync', '', true);
  end loop;
  return v_n;
end;
$$;
revoke all on function sync_shift_slot_plan_time(uuid) from public, anon, authenticated;

create or replace function trg_sync_shift_slot_plan_time() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform sync_shift_slot_plan_time(new.id);
  return new;
end;
$$;
revoke all on function trg_sync_shift_slot_plan_time() from public, anon, authenticated;

drop trigger if exists trg_sync_shift_slot_plan_time on shift_slots;
create trigger trg_sync_shift_slot_plan_time
  after update of date, start_time, end_time on shift_slots
  for each row
  when (new.date is distinct from old.date or new.start_time is distinct from old.start_time or new.end_time is distinct from old.end_time)
  execute function trg_sync_shift_slot_plan_time();

-- Đồng bộ một lần các dòng kế hoạch đang lệch giờ với ca chờ còn sống của nó.
do $$
declare
  r record;
begin
  for r in
    select distinct s.id
      from brand_month_plan_slots ps
      join shift_slots s on s.id = ps.slot_id and s.status <> 'cancelled'
     where ps.date <> s.date or ps.start_time <> s.start_time or ps.end_time <> s.end_time
  loop
    perform sync_shift_slot_plan_time(r.id);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_sync_shift_slot_plan_time') then
    raise exception '0235: thiếu trigger đồng bộ giờ ca chờ';
  end if;
end $$;
