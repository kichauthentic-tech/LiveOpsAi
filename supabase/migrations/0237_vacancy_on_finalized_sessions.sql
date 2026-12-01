-- 0237 — Ca ĐÃ CHỐT mà còn thiếu Host / Trợ live VẪN hiện ở Đăng Ký Ca cho talent đăng ký thêm (01/12).
--
-- Trước: slot chốt xong (status 'finalized' + có phiên) bị ẩn khỏi Đăng Ký Ca và DB chặn đăng ký thêm
-- (private.slot_open_for_registration chỉ cho ca 'open' chưa có phiên). Ca đã chốt host mà chưa trợ ⇒ không ai thấy để đăng ký trợ.
-- Luật user: "bất kỳ ca nào thiếu người vẫn phải hiện ở đăng ký kèm tag thiếu trợ/host; ca chốt chỉ chốt cho 1 người vào chip ca đó".
--
-- Mô hình: CHỖ TRỐNG là thuộc tính của ca, tách khỏi trạng thái chốt. Không đổi `status`.
--   * shift_slots.open_need ('host' | 'co_host') từ nay cũng được giữ cho ca 'finalized' còn phiên Upcoming chưa qua ngày:
--       host trống ⇒ 'host'; có host, trợ trống, không "No Asst", không chia đoạn người ⇒ 'co_host'; còn lại null.
--   * Đăng ký ('session_availability', theo slot_id) mở cho ca open HOẶC ca finalized còn open_need, chưa qua ngày.
--   * RPC mới cho ops: roster_release_role (host/trợ rút ⇒ bỏ trống vai, mở tìm người). Chọn người vào vai trống dùng luôn
--     roster_reassign có sẵn (danh sách ứng viên = người đã đăng ký slot). Ghi roster_changes; thông báo tới host/trợ cũ-mới do trigger 0083/0116.
--   * Hạn đăng ký giữ luật 0226: qua hạn vẫn đăng ký thêm được, đã đăng ký thì khoá sửa/huỷ.
-- Chạy SAU 0236. Không động tới roster_reassign (vẫn bắt ca phải có host khi đổi người).

-- ===== 1) tính chỗ trống của một phiên =====
create or replace function private.session_open_need(p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when s.status <> 'Upcoming' then null
    when s.date < (now() at time zone 'Asia/Ho_Chi_Minh')::date then null
    when exists (select 1 from session_staff_segments g where g.session_id = s.id) then null
    when s.host_id is null then 'host'
    when s.co_host_id is null and not coalesce(sl.no_assistant, false) then 'co_host'
    else null
  end
  from live_sessions s
  left join shift_slots sl on sl.session_id = s.id
  where s.id = p_session_id
$$;
revoke all on function private.session_open_need(uuid) from public;

-- ===== 2) BEFORE trigger của shift_slots (0211): ca finalized lấy chỗ trống từ phiên =====
create or replace function private.shift_slot_open_need_default()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d record;
begin
  if new.status = 'open' and new.session_id is null then
    select host_id, co_host_id, no_assistant into d from roster_drafts where slot_id = new.id limit 1;
    if found then
      new.open_need := private.slot_open_need(d.host_id, d.co_host_id, d.no_assistant);
    end if;  -- không có nháp: giữ nguyên open_need hiện có
  elsif new.status = 'finalized' and new.session_id is not null then
    -- Hàm chỉ thấy slot cũ (chưa chốt) nên "No Asst" của dòng đang ghi phải tự xét ở đây.
    new.open_need := private.session_open_need(new.session_id);
    if new.open_need = 'co_host' and coalesce(new.no_assistant, false) then
      new.open_need := null;
    end if;
  else
    new.open_need := null;
  end if;
  return new;
end;
$$;
revoke all on function private.shift_slot_open_need_default() from public;

-- ===== 3) đổi người / trạng thái / ngày của phiên, chia đoạn, bật-tắt No Asst ⇒ tính lại =====
create or replace function private.refresh_slot_open_need_by_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v text;
begin
  v := private.session_open_need(p_session_id);
  update shift_slots set open_need = v
   where session_id = p_session_id and status = 'finalized' and open_need is distinct from v;
end;
$$;
revoke all on function private.refresh_slot_open_need_by_session(uuid) from public;

create or replace function private.trg_session_open_need()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform private.refresh_slot_open_need_by_session(old.session_id);
    return old;
  end if;
  perform private.refresh_slot_open_need_by_session(new.id);
  return new;
end;
$$;
revoke all on function private.trg_session_open_need() from public;

drop trigger if exists trg_live_sessions_open_need on public.live_sessions;
create trigger trg_live_sessions_open_need
  after update of host_id, co_host_id, status, date on public.live_sessions
  for each row execute function private.trg_session_open_need();

create or replace function private.trg_segments_open_need()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform private.refresh_slot_open_need_by_session(case when tg_op = 'DELETE' then old.session_id else new.session_id end);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.trg_segments_open_need() from public;

drop trigger if exists trg_segments_open_need on public.session_staff_segments;
create trigger trg_segments_open_need
  after insert or update or delete on public.session_staff_segments
  for each row execute function private.trg_segments_open_need();

create or replace function private.trg_slot_no_asst_open_need()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'finalized' and new.session_id is not null then
    perform private.refresh_slot_open_need_by_session(new.session_id);
  end if;
  return new;
end;
$$;
revoke all on function private.trg_slot_no_asst_open_need() from public;

drop trigger if exists trg_shift_slots_no_asst_open_need on public.shift_slots;
create trigger trg_shift_slots_no_asst_open_need
  after update of no_assistant on public.shift_slots
  for each row execute function private.trg_slot_no_asst_open_need();

-- ===== 4) đăng ký mở cho ca finalized còn chỗ trống =====
create or replace function private.slot_open_for_registration(p_slot_id uuid, p_require_future boolean default true)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from shift_slots s
     where s.id = p_slot_id
       and ((s.status = 'open' and s.session_id is null)
            or (s.status = 'finalized' and s.session_id is not null and s.open_need is not null))
       and (not p_require_future or s.date >= (now() at time zone 'Asia/Ho_Chi_Minh')::date)
  )
$$;
revoke all on function private.slot_open_for_registration(uuid, boolean) from public;
grant execute on function private.slot_open_for_registration(uuid, boolean) to authenticated;

-- ===== 5) sổ thay đổi nhận thêm loại 'release' =====
alter table public.roster_changes drop constraint if exists roster_changes_kind_check;
alter table public.roster_changes add constraint roster_changes_kind_check
  check (kind in ('reassign', 'move', 'restore', 'segments', 'release'));

-- ===== 6) ops: bỏ trống một vai để mở tìm người =====
create or replace function public.roster_release_role(p_session_id uuid, p_role text, p_reason text)
returns live_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_s live_sessions;
  v_row live_sessions;
begin
  perform private.roster_staff_guard();
  if coalesce(p_role, '') not in ('host', 'co_host') then
    raise exception 'Vai phải là host hoặc co_host.';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'Ghi lý do bỏ trống vai.';
  end if;
  select * into v_s from live_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Không thấy ca %', p_session_id;
  end if;
  if v_s.status <> 'Upcoming' then
    raise exception 'Chỉ bỏ trống vai ở ca chưa diễn ra.';
  end if;
  if v_s.date < (now() at time zone 'Asia/Ho_Chi_Minh')::date then
    raise exception 'Ca ngày đã qua — sửa người ở Cửa sổ Ca Live / Sổ Ca.';
  end if;
  if exists (select 1 from session_staff_segments where session_id = p_session_id) then
    raise exception 'Ca này đã chia đoạn người đứng — đổi ở Cửa sổ Ca Live.';
  end if;
  if not exists (select 1 from shift_slots where session_id = p_session_id and status = 'finalized') then
    raise exception 'Ca này không có ca chờ đăng ký đi kèm nên talent không đăng ký được — dùng "Sửa ca · thay người".';
  end if;
  if p_role = 'host' and v_s.host_id is null then
    raise exception 'Host đã trống.';
  end if;
  if p_role = 'co_host' and v_s.co_host_id is null then
    raise exception 'Trợ live đã trống.';
  end if;

  if p_role = 'host' then
    update live_sessions set host_id = null, host_name = '' where id = p_session_id returning * into v_row;
  else
    update live_sessions set co_host_id = null, co_host_name = '' where id = p_session_id returning * into v_row;
  end if;

  insert into roster_changes (session_id, kind, reason, before, after, changed_by)
  values (p_session_id, 'release', btrim(p_reason),
    jsonb_build_object('host_id', v_s.host_id, 'host_name', v_s.host_name, 'co_host_id', v_s.co_host_id, 'co_host_name', v_s.co_host_name),
    jsonb_build_object('host_id', v_row.host_id, 'host_name', v_row.host_name, 'co_host_id', v_row.co_host_id, 'co_host_name', v_row.co_host_name),
    auth.uid());
  return v_row;
end;
$$;
revoke all on function public.roster_release_role(uuid, text, text) from public;
grant execute on function public.roster_release_role(uuid, text, text) to authenticated;

-- ===== 7) nạp lại chỗ trống cho ca đã chốt hiện có =====
update shift_slots s
   set open_need = private.session_open_need(s.session_id)
 where s.status = 'finalized' and s.session_id is not null
   and s.open_need is distinct from private.session_open_need(s.session_id);

-- ===== 8) tự kiểm =====
do $$
begin
  if position('finalized' in pg_get_functiondef('private.slot_open_for_registration(uuid,boolean)'::regprocedure)) = 0 then
    raise exception '0237 tự kiểm: slot_open_for_registration chưa nhận ca finalized';
  end if;
  if position('session_open_need' in pg_get_functiondef('private.shift_slot_open_need_default()'::regprocedure)) = 0 then
    raise exception '0237 tự kiểm: trigger open_need chưa tính cho ca finalized';
  end if;
end $$;

notify pgrst, 'reload schema';
