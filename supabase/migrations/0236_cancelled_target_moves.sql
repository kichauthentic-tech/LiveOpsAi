-- 0236 — Ca kế hoạch bị huỷ TRƯỚC ngày live ⇒ target của nó tự dồn sang các ca sắp tới; mở lại ca ⇒ lấy lại.
--
-- User đổi luật run-rate 28/09 ("ca huỷ giữ target") ngày 01/12: "nếu huỷ rồi mà giữ target đó thì làm sao biết đường mà chạy thêm
-- số?" — giữ target trên ca đã huỷ thì phần hụt chỉ hiện ở tổng tháng, ca còn lại vẫn target cũ, host/trainer không thấy phải bù.
-- Luật mới (user chốt 01/12):
--   1) Tổng target tháng KHÔNG đổi (Σ target ca giữ nguyên tới từng đồng).
--   2) Ca bị huỷ khi NGÀY CA còn ở tương lai (date > hôm nay, giờ VN): target ca ⇒ 0, phần đó chia cho các ca kế hoạch CÒN CHẠY từ
--      ngày mai trở đi — cùng đợt ngày (D-Day / Mid-Month / Pay Day / ngày thường, theo khung camp của kế hoạch như
--      resolveCampBucketType) trước; đợt đó không còn ca nào thì chia cho mọi ca còn chạy của tháng. Chia theo tỷ lệ target đang có
--      (cả nhóm target 0 thì theo giờ ca). Không còn ca nào để nhận ⇒ ca huỷ giữ target.
--   3) Ca huỷ khi ngày ca đã tới / đã qua ⇒ GIỮ target (là ca hụt; dời sang tương lai làm run-rate tới nay đẹp giả).
--   4) Mở lại ca đã huỷ (ca chờ về open, ca chốt về finalized, phiên hết Cancelled, hoặc dòng kế hoạch được gắn lại ca sống) ⇒ lấy lại
--      đúng phần đã dồn đi, trừ theo cùng luật nhóm từ các ca còn chạy từ ngày mai.
--   5) Mỗi lần dồn / lấy lại ghi plan_target_audit (một batch mỗi sự kiện).
-- Phần target đã dồn đi lưu ở brand_month_plan_slots.cancelled_target (null = chưa dồn). Hàm idempotent: gọi lại không dồn hai lần.
-- Bắt ở DB (trigger) để mọi đường huỷ/mở lại đều qua: cancel_session, huỷ ca mở ở Điều Phối, roster_reopen_cancelled, mở lại ca mở,
-- script sheet đổi status, "Chốt lại" gắn lại ca thay thế.
-- Chỉ kế hoạch ĐÃ CHỐT. Đổi target đi qua cửa app.retarget_plan của guard_locked_plan_slot (0164/0185) rồi trả cửa về rỗng.
-- Kèm chạy một lần cho các ca đã huỷ sẵn có ngày ở tương lai. Chạy lại nhiều lần không sao.

alter table brand_month_plan_slots add column if not exists cancelled_target numeric;
comment on column brand_month_plan_slots.cancelled_target is
  '0236: target đã dồn sang ca khác khi ca bị huỷ trước ngày live (null = chưa dồn). Mở lại ca thì lấy lại đúng số này.';

-- Đợt ngày của một ngày theo khung camp của kế hoạch — bản SQL của resolveCampBucketType (src/lib/campaignDays.ts).
create or replace function private.plan_camp_bucket(p_date date, p_camp jsonb) returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_type text;
  v_r jsonb;
  v_d int := extract(day from p_date);
  v_fixed text;
  v_dd date;
  y int;
  m int;
begin
  foreach v_type in array array['dday', 'midmonth', 'payday'] loop
    v_r := p_camp -> v_type;
    if v_r is not null and coalesce(v_r ->> 'start', '') <> '' and coalesce(v_r ->> 'end', '') <> ''
       and p_date between (v_r ->> 'start')::date and (v_r ->> 'end')::date then
      return v_type;
    end if;
  end loop;
  if v_d between 13 and 15 then
    v_fixed := 'midmonth';
  elsif v_d between 23 and 25 then
    v_fixed := 'payday';
  else
    -- D-Day = ngày m/m và 2 ngày trước nó (D-Day 1/1 kéo về 30–31/12 năm trước).
    for y in extract(year from p_date)::int .. extract(year from p_date)::int + 1 loop
      for m in 1 .. 12 loop
        v_dd := make_date(y, m, m);
        if v_dd - p_date between 0 and 2 then
          v_fixed := 'dday';
        end if;
      end loop;
    end loop;
  end if;
  if v_fixed is null then
    return 'daily';
  end if;
  v_r := p_camp -> v_fixed;
  if v_r is not null and coalesce(v_r ->> 'start', '') <> '' and coalesce(v_r ->> 'end', '') <> '' then
    return 'daily'; -- ngày rơi vào lịch cố định của một camp đã bị ghi đè khung ⇒ không còn là camp đó
  end if;
  return v_fixed;
end;
$$;

-- Dòng kế hoạch còn chạy? (cùng luật trạng thái "cancelled" của planRunRate: ca chờ huỷ, hoặc phiên gắn với nó đã huỷ)
create or replace function private.plan_slot_is_live(p_slot_id uuid) returns boolean
language sql
stable
set search_path = public
as $$
  select case
    when p_slot_id is null then true
    else coalesce((
      select s.status <> 'cancelled' and ls.status is distinct from 'Cancelled'
        from shift_slots s left join live_sessions ls on ls.id = s.session_id
       where s.id = p_slot_id
    ), true)
  end;
$$;

-- Cộng p_amount (dương = dồn vào, âm = lấy ra) lên các ca còn chạy từ ngày mai của kế hoạch, cùng đợt trước rồi cả tháng.
-- Trả số đã thực sự phân (lấy ra không vượt Σ target đang có).
create or replace function private.spread_plan_target(p_plan_id uuid, p_except uuid, p_bucket text, p_amount numeric, p_batch uuid, p_note text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_camp jsonb;
  v_ids uuid[];
  v_sum numeric;
  v_hours numeric;
  v_amount numeric;
  v_given numeric := 0;
  v_part numeric;
  v_last uuid;
  v_prev text := coalesce(current_setting('app.retarget_plan', true), '');
  r record;
begin
  if p_amount = 0 then
    return 0;
  end if;
  select coalesce(camp_ranges, '{}'::jsonb) into v_camp from brand_month_plans where id = p_plan_id;

  -- Cùng đợt trước; không có ca nào (hoặc lấy ra mà đợt không đủ target) thì cả tháng.
  select array_agg(ps.id order by ps.date, ps.start_time) into v_ids
    from brand_month_plan_slots ps
   where ps.plan_id = p_plan_id and ps.id <> p_except and ps.date > v_today
     and private.plan_slot_is_live(ps.slot_id)
     and private.plan_camp_bucket(ps.date, v_camp) = p_bucket;
  if v_ids is not null and p_amount < 0
     and (select coalesce(sum(target_gmv), 0) from brand_month_plan_slots where id = any(v_ids)) < -p_amount then
    v_ids := null;
  end if;
  if v_ids is null then
    select array_agg(ps.id order by ps.date, ps.start_time) into v_ids
      from brand_month_plan_slots ps
     where ps.plan_id = p_plan_id and ps.id <> p_except and ps.date > v_today
       and private.plan_slot_is_live(ps.slot_id);
  end if;
  if v_ids is null then
    return 0;
  end if;

  select coalesce(sum(target_gmv), 0),
         coalesce(sum(extract(epoch from (end_time - start_time + case when end_time <= start_time then interval '24 hours' else interval '0' end)) / 3600), 0)
    into v_sum, v_hours
    from brand_month_plan_slots where id = any(v_ids);
  v_amount := case when p_amount < 0 then greatest(p_amount, -v_sum) else p_amount end;
  if v_amount = 0 or (v_sum <= 0 and v_hours <= 0) then
    return 0;
  end if;

  perform set_config('app.retarget_plan', p_plan_id::text, true);
  for r in
    select id, date, start_time, end_time, target_gmv,
           extract(epoch from (end_time - start_time + case when end_time <= start_time then interval '24 hours' else interval '0' end)) / 3600 as hours
      from brand_month_plan_slots where id = any(v_ids)
     order by target_gmv desc, date, start_time
  loop
    v_part := greatest(round(v_amount * case when v_sum > 0 then r.target_gmv / v_sum else r.hours / v_hours end), -r.target_gmv);
    if v_part = 0 then
      continue;
    end if;
    update brand_month_plan_slots set target_gmv = target_gmv + v_part where id = r.id;
    insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
    values (p_batch, p_plan_id, r.id, r.date, r.start_time, r.end_time, r.target_gmv, r.target_gmv + v_part, p_note, auth.uid());
    v_given := v_given + v_part;
    v_last := coalesce(v_last, r.id); -- ca target lớn nhất nhận phần lẻ
  end loop;
  -- Phần lẻ do làm tròn: dồn vào ca target lớn nhất để Σ tháng giữ đúng từng đồng.
  if v_amount - v_given <> 0 then
    if v_last is null then
      select id into v_last from brand_month_plan_slots where id = any(v_ids) order by target_gmv desc, date, start_time limit 1;
    end if;
    update brand_month_plan_slots set target_gmv = target_gmv + (v_amount - v_given) where id = v_last;
    insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
    select p_batch, p_plan_id, id, date, start_time, end_time, target_gmv - (v_amount - v_given), target_gmv, p_note || ' (phần lẻ)', auth.uid()
      from brand_month_plan_slots where id = v_last;
  end if;
  perform set_config('app.retarget_plan', v_prev, true);
  return v_amount;
end;
$$;
revoke all on function private.spread_plan_target(uuid, uuid, text, numeric, uuid, text) from public, anon, authenticated;

-- Đưa một dòng kế hoạch về đúng luật: huỷ trước ngày ⇒ dồn đi; sống lại ⇒ lấy lại. Trả số target thay đổi trên chính dòng này.
create or replace function rebalance_cancelled_plan_slot(p_plan_slot_id uuid) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_ps brand_month_plan_slots%rowtype;
  v_plan brand_month_plans%rowtype;
  v_live boolean;
  v_bucket text;
  v_moved numeric;
  v_batch uuid := gen_random_uuid();
  v_prev text := coalesce(current_setting('app.retarget_plan', true), '');
begin
  select * into v_ps from brand_month_plan_slots where id = p_plan_slot_id for update;
  if v_ps.id is null then
    return 0;
  end if;
  -- Đang trong "Chia lại theo lịch hiện có" (rebase_month_plan đặt app.retarget_plan): RPC đó tự đặt target mọi ca ⇒ không dồn xen
  -- vào; ca được gắn lại ca sống thì chỉ xoá dấu "đã dồn" (target do rebase quyết).
  if v_prev <> '' then
    if v_ps.cancelled_target is not null and private.plan_slot_is_live(v_ps.slot_id) then
      update brand_month_plan_slots set cancelled_target = null where id = v_ps.id;
    end if;
    return 0;
  end if;
  select * into v_plan from brand_month_plans where id = v_ps.plan_id;
  if v_plan.status is distinct from 'locked' then
    return 0;
  end if;
  v_live := private.plan_slot_is_live(v_ps.slot_id);
  v_bucket := private.plan_camp_bucket(v_ps.date, coalesce(v_plan.camp_ranges, '{}'::jsonb));

  if not v_live and v_ps.cancelled_target is null and v_ps.target_gmv > 0 and v_ps.date > v_today then
    v_moved := private.spread_plan_target(v_ps.plan_id, v_ps.id, v_bucket, v_ps.target_gmv, v_batch, 'Dồn target ca huỷ ' || to_char(v_ps.date, 'DD/MM') || ' ' || to_char(v_ps.start_time, 'HH24:MI'));
    if v_moved > 0 then
      perform set_config('app.retarget_plan', v_ps.plan_id::text, true);
      update brand_month_plan_slots set target_gmv = target_gmv - v_moved, cancelled_target = v_moved where id = v_ps.id;
      perform set_config('app.retarget_plan', v_prev, true);
      insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
      values (v_batch, v_ps.plan_id, v_ps.id, v_ps.date, v_ps.start_time, v_ps.end_time, v_ps.target_gmv, v_ps.target_gmv - v_moved, 'Ca huỷ trước ngày live — target dồn sang ca sắp tới', auth.uid());
      return -v_moved;
    end if;
    return 0;
  end if;

  if v_live and v_ps.cancelled_target is not null then
    v_moved := -private.spread_plan_target(v_ps.plan_id, v_ps.id, v_bucket, -v_ps.cancelled_target, v_batch, 'Trả target cho ca mở lại ' || to_char(v_ps.date, 'DD/MM') || ' ' || to_char(v_ps.start_time, 'HH24:MI'));
    perform set_config('app.retarget_plan', v_ps.plan_id::text, true);
    update brand_month_plan_slots set target_gmv = target_gmv + v_moved, cancelled_target = null where id = v_ps.id;
    perform set_config('app.retarget_plan', v_prev, true);
    if v_moved <> 0 then
      insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
      values (v_batch, v_ps.plan_id, v_ps.id, v_ps.date, v_ps.start_time, v_ps.end_time, v_ps.target_gmv, v_ps.target_gmv + v_moved, 'Ca mở lại — lấy lại target đã dồn', auth.uid());
    end if;
    return v_moved;
  end if;
  return 0;
end;
$$;
revoke all on function rebalance_cancelled_plan_slot(uuid) from public, anon, authenticated;

-- ===== Trigger =====
-- Constraint trigger DEFERRABLE INITIALLY DEFERRED: chạy lúc commit, đọc trạng thái CUỐI của transaction. Vd cancel_session(…, mở lại
-- ca chờ) đổi phiên → Cancelled rồi mới trả slot về open: chạy ngay thì dồn target đi rồi lấy lại (lệch làm tròn + nhật ký rác).
create or replace function private.trg_rebalance_from_shift_slot() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in select id from brand_month_plan_slots where slot_id = new.id loop
    perform rebalance_cancelled_plan_slot(r.id);
  end loop;
  return new;
end;
$$;

create or replace function private.trg_rebalance_from_session() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select ps.id from brand_month_plan_slots ps join shift_slots s on s.id = ps.slot_id where s.session_id = new.id
  loop
    perform rebalance_cancelled_plan_slot(r.id);
  end loop;
  return new;
end;
$$;

create or replace function private.trg_rebalance_from_plan_slot() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform rebalance_cancelled_plan_slot(new.id);
  return new;
end;
$$;

drop trigger if exists trg_rebalance_cancelled_target on shift_slots;
create constraint trigger trg_rebalance_cancelled_target
  after update of status, session_id on shift_slots
  deferrable initially deferred
  for each row
  when (new.status is distinct from old.status or new.session_id is distinct from old.session_id)
  execute function private.trg_rebalance_from_shift_slot();

drop trigger if exists trg_rebalance_cancelled_target on live_sessions;
create constraint trigger trg_rebalance_cancelled_target
  after update of status on live_sessions
  deferrable initially deferred
  for each row
  when ((new.status = 'Cancelled') is distinct from (old.status = 'Cancelled'))
  execute function private.trg_rebalance_from_session();

-- Dòng kế hoạch được gắn sang ca khác (Chốt lại gắn ca thay thế, 0219 nối lại ca mở mới).
drop trigger if exists trg_rebalance_cancelled_target on brand_month_plan_slots;
create constraint trigger trg_rebalance_cancelled_target
  after update of slot_id on brand_month_plan_slots
  deferrable initially deferred
  for each row
  when (new.slot_id is distinct from old.slot_id)
  execute function private.trg_rebalance_from_plan_slot();

-- Chạy một lần cho ca đã huỷ sẵn có ngày ở tương lai (kế hoạch đã chốt).
do $$
declare
  r record;
begin
  for r in
    select ps.id
      from brand_month_plan_slots ps join brand_month_plans p on p.id = ps.plan_id
     where p.status = 'locked' and ps.target_gmv > 0 and ps.cancelled_target is null
       and ps.date > (now() at time zone 'Asia/Ho_Chi_Minh')::date
       and not private.plan_slot_is_live(ps.slot_id)
     order by ps.date, ps.start_time
  loop
    perform rebalance_cancelled_plan_slot(r.id);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_rebalance_cancelled_target') then
    raise exception '0236: thiếu trigger dồn target ca huỷ';
  end if;
end $$;
