-- 0252 - Lịch sử xếp người từng ca (09/12, user: "ở Điều Phối Lịch Live xem được ca này trước đó mình đã sắp cho ai").
--
-- Trước: nháp (roster_drafts) bị ghi đè mỗi lần đổi và bị xoá khi công bố; roster_changes chỉ có ca đã chốt đổi qua RPC.
-- Nay: một sổ roster_assignment_log, GHI BẰNG TRIGGER nên mọi cửa đổi người đều vào (ô đổi người, ngăn chi tiết, tự fill,
-- trợ lý chat, Cửa sổ ca, Kế Hoạch Tháng, đổi ca giữa talent, bỏ trống vai, công bố).
--
-- stage: 'draft' = đổi nháp; 'finalize' = lúc ca được chốt vào lịch (from rỗng); 'published' = đổi người trên ca đã chốt.
-- Lý do đổi KHÔNG chép lại: roster_changes ghi cùng giao dịch nên cùng changed_at, màn ghép theo (session_id, changed_at).
-- slot_id / session_id không có khoá ngoại: xoá ca thì lịch sử vẫn còn. Dời ca thì ngày giờ trong sổ đi theo ca.
--
-- Chạy lại nhiều lần vẫn an toàn (nạp dữ liệu cũ chỉ khi sổ còn trống).

create table if not exists public.roster_assignment_log (
  id bigint generated always as identity primary key,
  slot_id uuid,
  session_id uuid,
  brand_id uuid,
  platform text,
  date date not null,
  start_time time not null,
  role text not null check (role in ('host', 'co_host')),
  from_talent_id uuid,
  to_talent_id uuid,
  stage text not null check (stage in ('draft', 'finalize', 'published')),
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);
create index if not exists roster_assignment_log_date_idx on public.roster_assignment_log (date, id);
create index if not exists roster_assignment_log_slot_idx on public.roster_assignment_log (slot_id);
create index if not exists roster_assignment_log_session_idx on public.roster_assignment_log (session_id);

alter table public.roster_assignment_log enable row level security;
drop policy if exists roster_assignment_log_read on public.roster_assignment_log;
create policy roster_assignment_log_read on public.roster_assignment_log for select
  using ((select current_user_role()) in ('ceo', 'operations', 'admin', 'trainer'));
-- Không có policy ghi: chỉ trigger bên dưới (security definer) ghi được.
revoke all on public.roster_assignment_log from anon, authenticated;
grant select on public.roster_assignment_log to authenticated;

create or replace function private.roster_log_change(
  p_slot uuid, p_session uuid, p_brand uuid, p_platform text, p_date date, p_start time,
  p_role text, p_from uuid, p_to uuid, p_stage text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into roster_assignment_log
    (slot_id, session_id, brand_id, platform, date, start_time, role, from_talent_id, to_talent_id, stage, changed_by, changed_by_name)
  select p_slot, p_session, p_brand, p_platform, p_date, p_start, p_role, p_from, p_to, p_stage,
         auth.uid(), (select name from profiles where id = auth.uid())
   where p_from is distinct from p_to
$$;
revoke all on function private.roster_log_change(uuid, uuid, uuid, text, date, time, text, uuid, uuid, text) from public;

-- ===== Nháp =====
create or replace function private.trg_roster_draft_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot shift_slots;
  v_slot_id uuid;
  v_old_host uuid; v_old_co uuid; v_new_host uuid; v_new_co uuid;
begin
  if tg_op = 'DELETE' then
    v_slot_id := old.slot_id; v_old_host := old.host_id; v_old_co := old.co_host_id;
  elsif tg_op = 'INSERT' then
    v_slot_id := new.slot_id; v_new_host := new.host_id; v_new_co := new.co_host_id;
  else
    v_slot_id := new.slot_id; v_old_host := old.host_id; v_old_co := old.co_host_id; v_new_host := new.host_id; v_new_co := new.co_host_id;
  end if;
  select * into v_slot from shift_slots where id = v_slot_id;
  if not found then
    return null;  -- ca bị xoá hẳn, nháp xoá theo
  end if;
  -- Xoá nháp vì ca đã chốt (công bố, chốt ngay, mở lại ca huỷ): người vẫn ở trên ca, không phải gỡ người.
  if tg_op = 'DELETE' and (v_slot.session_id is not null or v_slot.status::text <> 'open') then
    return null;
  end if;
  perform private.roster_log_change(v_slot.id, v_slot.session_id, v_slot.brand_id, v_slot.platform::text, v_slot.date, v_slot.start_time,
    'host', v_old_host, v_new_host, 'draft');
  perform private.roster_log_change(v_slot.id, v_slot.session_id, v_slot.brand_id, v_slot.platform::text, v_slot.date, v_slot.start_time,
    'co_host', v_old_co, v_new_co, 'draft');
  return null;
end;
$$;

-- ===== Ca trong lịch =====
create or replace function private.trg_session_people_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot_id uuid;
  v_old_host uuid; v_old_co uuid;
  v_stage text := 'finalize';
begin
  if tg_op = 'UPDATE' then
    v_old_host := old.host_id; v_old_co := old.co_host_id; v_stage := 'published';
  end if;
  select id into v_slot_id from shift_slots where session_id = new.id limit 1;
  perform private.roster_log_change(v_slot_id, new.id, new.brand_id, new.platform::text, new.date, new.start_time,
    'host', v_old_host, new.host_id, v_stage);
  perform private.roster_log_change(v_slot_id, new.id, new.brand_id, new.platform::text, new.date, new.start_time,
    'co_host', v_old_co, new.co_host_id, v_stage);
  return null;
end;
$$;

-- ===== Lịch sử đi theo ca: dời giờ, gắn nháp với phiên vừa chốt =====
create or replace function private.trg_session_moved_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update roster_assignment_log set date = new.date, start_time = new.start_time
   where session_id = new.id or slot_id in (select id from shift_slots where session_id = new.id);
  return null;
end;
$$;

create or replace function private.trg_shift_slot_log_follow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.date is distinct from old.date or new.start_time is distinct from old.start_time then
    update roster_assignment_log set date = new.date, start_time = new.start_time where slot_id = new.id;
  end if;
  if new.session_id is not null and new.session_id is distinct from old.session_id then
    update roster_assignment_log set session_id = new.session_id where slot_id = new.id and session_id is null;
    update roster_assignment_log set slot_id = new.id where session_id = new.session_id and slot_id is null;
  end if;
  return null;
end;
$$;

-- ===== Nạp dữ liệu cũ (chạy TRƯỚC khi gắn trigger, chỉ khi sổ còn trống) =====
do $$
begin
  if exists (select 1 from roster_assignment_log) then
    return;
  end if;
  -- Ca đã chốt: các lần đổi đã vào nhật ký đổi lịch (từ 0176).
  insert into roster_assignment_log
    (slot_id, session_id, brand_id, platform, date, start_time, role, from_talent_id, to_talent_id, stage, changed_by, changed_by_name, changed_at)
  select (select sl.id from shift_slots sl where sl.session_id = s.id limit 1), s.id, s.brand_id, s.platform::text, s.date, s.start_time,
         v.role, v.f, v.t, 'published', c.changed_by, p.name, c.changed_at
    from roster_changes c
    join live_sessions s on s.id = c.session_id
    left join profiles p on p.id = c.changed_by
    cross join lateral (values
      ('host', nullif(c.before ->> 'host_id', '')::uuid, nullif(c.after ->> 'host_id', '')::uuid),
      ('co_host', nullif(c.before ->> 'co_host_id', '')::uuid, nullif(c.after ->> 'co_host_id', '')::uuid)
    ) v(role, f, t)
   where (c.kind in ('reassign', 'release') or (c.kind = 'restore' and coalesce(c.after ->> 'mode', '') <> 'open'))
     and v.f is distinct from v.t
   order by c.changed_at;
  -- Nháp đang có: chỉ biết người hiện tại và lần sửa cuối.
  insert into roster_assignment_log
    (slot_id, session_id, brand_id, platform, date, start_time, role, from_talent_id, to_talent_id, stage, changed_by, changed_by_name, changed_at)
  select sl.id, sl.session_id, sl.brand_id, sl.platform::text, sl.date, sl.start_time, v.role, null, v.t, 'draft', d.updated_by, p.name, d.updated_at
    from roster_drafts d
    join shift_slots sl on sl.id = d.slot_id
    left join profiles p on p.id = d.updated_by
    cross join lateral (values ('host', d.host_id), ('co_host', d.co_host_id)) v(role, t)
   where v.t is not null and sl.status::text = 'open' and sl.session_id is null
   order by d.updated_at;
end $$;

drop trigger if exists trg_roster_drafts_assignment_log on public.roster_drafts;
create trigger trg_roster_drafts_assignment_log
  after insert or update or delete on public.roster_drafts
  for each row execute function private.trg_roster_draft_log();

drop trigger if exists trg_live_sessions_people_log_ins on public.live_sessions;
create trigger trg_live_sessions_people_log_ins
  after insert on public.live_sessions
  for each row execute function private.trg_session_people_log();

drop trigger if exists trg_live_sessions_people_log_upd on public.live_sessions;
create trigger trg_live_sessions_people_log_upd
  after update on public.live_sessions
  for each row when (old.host_id is distinct from new.host_id or old.co_host_id is distinct from new.co_host_id)
  execute function private.trg_session_people_log();

drop trigger if exists trg_live_sessions_moved_log on public.live_sessions;
create trigger trg_live_sessions_moved_log
  after update on public.live_sessions
  for each row when (old.date is distinct from new.date or old.start_time is distinct from new.start_time)
  execute function private.trg_session_moved_log();

drop trigger if exists trg_shift_slots_log_follow on public.shift_slots;
create trigger trg_shift_slots_log_follow
  after update on public.shift_slots
  for each row when (old.session_id is distinct from new.session_id or old.date is distinct from new.date or old.start_time is distinct from new.start_time)
  execute function private.trg_shift_slot_log_follow();

-- ===== Chốt tự kiểm =====
do $$
begin
  if (select count(*) from pg_trigger where tgname in (
        'trg_roster_drafts_assignment_log', 'trg_live_sessions_people_log_ins', 'trg_live_sessions_people_log_upd',
        'trg_live_sessions_moved_log', 'trg_shift_slots_log_follow') and not tgisinternal) <> 5 then
    raise exception '0252 tự kiểm: thiếu trigger';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.roster_assignment_log'::regclass) then
    raise exception '0252 tự kiểm: sổ chưa bật RLS';
  end if;
end $$;

notify pgrst, 'reload schema';
