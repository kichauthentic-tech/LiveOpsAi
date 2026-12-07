-- THỬ 0247 TRÊN DB THẬT — KHÔNG LƯU GÌ. Dán cả file vào SQL Editor rồi Run.
-- Khối này lấy một ca sắp tới, giả lập "huỷ từ trước khi có target rồi mở lại", đọc kết quả rồi CỐ Ý báo lỗi để hoàn tác sạch.
-- Thấy "ERROR: KIỂM 0247 …" là đúng. Kết quả đạt: trigger = 4, ba số cấp đều lớn hơn 0, tổng tháng trước = sau.
do $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v record;
  v_trg int;
  v_total numeric;
  v_after numeric;
  v_slot_path numeric;
  v_session_path numeric;
  v_new_path numeric;
  v_new uuid;
begin
  set constraints all immediate;
  select count(*) into v_trg from pg_trigger where tgname in ('trg_grant_reopened_target', 'trg_grant_reopened_target_new');

  select ps.id, ps.plan_id, ps.slot_id, ps.date, ps.start_time, s.status as slot_status, s.session_id, ls.status as session_status
    into v
    from brand_month_plan_slots ps
    join brand_month_plans p on p.id = ps.plan_id and p.status = 'locked'
    join shift_slots s on s.id = ps.slot_id and s.status <> 'cancelled'
    join live_sessions ls on ls.id = s.session_id and ls.status = 'Upcoming'
   where ps.date > v_today + 1 and ps.target_gmv > 0 and ps.cancelled_target is null
   order by ps.date, ps.start_time
   limit 1;
  if v.id is null then
    raise exception 'KIỂM 0247: không có ca sắp tới nào để thử';
  end if;
  select sum(target_gmv) into v_total from brand_month_plan_slots where plan_id = v.plan_id;

  -- 1) Ca chờ: huỷ (0236 dồn target đi), xoá dấu đã dồn để thành ca "chưa từng có target", mở lại.
  update shift_slots set status = 'cancelled' where id = v.slot_id;
  perform set_config('app.retarget_plan', v.plan_id::text, true);
  update brand_month_plan_slots set cancelled_target = null where id = v.id;
  perform set_config('app.retarget_plan', '', true);
  update shift_slots set status = v.slot_status where id = v.slot_id;
  select target_gmv into v_slot_path from brand_month_plan_slots where id = v.id;

  -- 2) Phiên: huỷ rồi khôi phục.
  update live_sessions set status = 'Cancelled' where id = v.session_id;
  perform set_config('app.retarget_plan', v.plan_id::text, true);
  update brand_month_plan_slots set cancelled_target = null where id = v.id;
  perform set_config('app.retarget_plan', '', true);
  update live_sessions set status = v.session_status where id = v.session_id;
  select target_gmv into v_session_path from brand_month_plan_slots where id = v.id;

  -- 3) Tạo ca mới đúng khung ca đã huỷ.
  update shift_slots set status = 'cancelled' where id = v.slot_id;
  perform set_config('app.retarget_plan', v.plan_id::text, true);
  update brand_month_plan_slots set cancelled_target = null where id = v.id;
  perform set_config('app.retarget_plan', '', true);
  insert into shift_slots (date, start_time, end_time, brand_id, brand_name, platform, studio_id, studio_name, notes, status, created_by)
  select date, start_time, end_time, brand_id, brand_name, platform, studio_id, studio_name, notes, 'open', created_by
    from shift_slots where id = v.slot_id
  returning id into v_new;
  select target_gmv into v_new_path from brand_month_plan_slots where id = v.id;

  select sum(target_gmv) into v_after from brand_month_plan_slots where plan_id = v.plan_id;
  raise exception 'KIỂM 0247 (đã hoàn tác) | ca % % | trigger = % | mở lại ca chờ = % | khôi phục phiên = % | tạo lại ca = % | tổng tháng % → %',
    to_char(v.date, 'DD/MM'), to_char(v.start_time, 'HH24:MI'), v_trg,
    round(v_slot_path), round(v_session_path), round(v_new_path), round(v_total), round(v_after);
end $$;
