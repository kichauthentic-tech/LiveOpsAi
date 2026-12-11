-- 0256 - HOST VÀO MUỘN Ở GIAO CA (user 11/12/2026)
--
-- Giống "Trợ vào muộn" (0241) nhưng cho host: host tới sau lúc ca bắt đầu, room vẫn live đủ giờ (host trước OT, hoặc trợ live
-- một mình) nên file không cho biết và công host vẫn tính đủ. Người giao ca chọn GIỜ host tới; app đổi ra số phút rồi gọi hàm
-- dưới. Hàm ghi MỘT đoạn cho host chính của ca: [phút vào muộn, hết ca] vào session_staff_segments (0138). Lương (pnl.ts), sheet
-- Chấm công, tab Tôi và kiểm trùng người đã đọc đoạn này sẵn. Trợ, giờ ca, GMV, target không đổi.
--
-- Luật y như 0241, thêm: host và trợ có thể CÙNG vào muộn (mỗi vai một đoạn). Ca có đoạn kiểu khác (đổi người giữa ca, đoạn
-- không phải "người chính làm tới hết ca", nhiều hơn một đoạn mỗi vai) thì KHÔNG đụng.
--   0 phút = bỏ đoạn của vai đó. Mỗi lần đổi ghi roster_changes kind 'segments', lý do "Host vào muộn N'" / "Bỏ host vào muộn".
--
-- Hàm set_co_host_late_start (0241) viết lại trên cùng lõi để không xoá nhầm đoạn host; hành vi cho trợ giữ nguyên.
-- Chạy sau 0255. Không đổi bảng. Chạy lại lần hai vẫn sạch.

create or replace function private.set_role_late_start(p_session_id uuid, p_role text, p_late_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s live_sessions;
  v_dur integer;
  v_late integer := coalesce(p_late_minutes, 0);
  v_id uuid;
  v_name text;
  v_label text := case when p_role = 'host' then 'Host' else 'Trợ' end;
  v_other integer;
  v_cur_from integer;
  v_before jsonb;
  v_after jsonb;
begin
  if p_role not in ('host', 'co_host') then
    raise exception 'Vai không hợp lệ.' using errcode = '22023';
  end if;
  if coalesce(current_user_role()::text, '') = '' then
    raise exception 'Cần đăng nhập để giao ca.' using errcode = '42501';
  end if;

  select * into s from live_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Không thấy ca.' using errcode = 'P0002';
  end if;
  if not private.can_handover(s) then
    raise exception 'Chỉ trợ live của ca hoặc OPS mới ghi được giờ vào muộn.' using errcode = '42501';
  end if;
  if s.status = 'Cancelled' or s.is_backfill then
    raise exception 'Ca đã huỷ hoặc ca nạp từ file, không ghi giờ.' using errcode = 'P0001';
  end if;
  if s.brand_id is not null and private.brand_month_published(s.brand_id, s.date) then
    raise exception 'Tháng %/% của % đã phát hành Report cho brand, số và lịch đã đóng sổ.',
      to_char(s.date, 'MM'), to_char(s.date, 'YYYY'), coalesce(nullif(s.brand_name, ''), 'brand')
      using errcode = 'P0001';
  end if;

  v_id := case when p_role = 'host' then s.host_id else s.co_host_id end;
  if v_id is null then
    raise exception 'Ca này không có %.', case when p_role = 'host' then 'host' else 'trợ live' end using errcode = 'P0001';
  end if;

  v_dur := (extract(epoch from (s.end_time - s.start_time)) / 60)::integer;
  if v_dur <= 0 then v_dur := v_dur + 1440; end if;
  if v_late < 0 or v_late >= v_dur then
    raise exception 'Số phút vào muộn phải từ 0 tới dưới độ dài ca (% phút).', v_dur using errcode = '22023';
  end if;

  -- Chỉ đụng ca mà mọi đoạn đều là "người chính của vai, vào muộn, làm tới hết ca" (tối đa một đoạn mỗi vai).
  select count(*) into v_other
    from session_staff_segments g
   where g.session_id = s.id
     and not (g.to_min = v_dur
              and ((g.role = 'host' and g.talent_id = s.host_id) or (g.role = 'co_host' and g.talent_id = s.co_host_id)));
  if v_other > 0
     or (select count(*) from session_staff_segments where session_id = s.id and role = 'host') > 1
     or (select count(*) from session_staff_segments where session_id = s.id and role = 'co_host') > 1 then
    raise exception 'Ca đang đổi người giữa ca. Sửa giờ ở "Đổi người giữa ca" trong Cửa sổ Ca Live.' using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('talent_id', talent_id, 'role', role, 'from_min', from_min, 'to_min', to_min)), '[]'::jsonb)
    into v_before
    from session_staff_segments where session_id = s.id;
  select from_min into v_cur_from from session_staff_segments where session_id = s.id and role = p_role;
  if (v_cur_from is null and v_late = 0) or (v_cur_from is not null and v_cur_from = v_late) then
    return jsonb_build_object('late_minutes', v_late, 'duration_min', v_dur, 'changed', false);
  end if;

  delete from session_staff_segments where session_id = s.id and role = p_role;
  if v_late > 0 then
    select coalesce(nullif(case when p_role = 'host' then s.host_name else s.co_host_name end, ''), t.name, '')
      into v_name from talents t where t.id = v_id;
    insert into session_staff_segments (session_id, talent_id, talent_name, role, from_min, to_min)
    values (s.id, v_id, coalesce(v_name, ''), p_role, v_late, v_dur);
  end if;
  update live_sessions set updated_at = now() where id = s.id;

  select coalesce(jsonb_agg(jsonb_build_object('talent_id', talent_id, 'role', role, 'from_min', from_min, 'to_min', to_min)), '[]'::jsonb)
    into v_after
    from session_staff_segments where session_id = s.id;

  insert into roster_changes (session_id, kind, reason, before, after, changed_by)
  values (s.id, 'segments',
    case when v_late > 0 then format('%s vào muộn %s''', v_label, v_late) else format('Bỏ %s vào muộn', lower(v_label)) end,
    jsonb_build_object('segments', v_before, 'host_id', s.host_id, 'host_name', s.host_name, 'co_host_id', s.co_host_id, 'co_host_name', s.co_host_name),
    jsonb_build_object('segments', v_after, 'host_id', s.host_id, 'host_name', s.host_name, 'co_host_id', s.co_host_id, 'co_host_name', s.co_host_name),
    auth.uid());

  return jsonb_build_object('late_minutes', v_late, 'duration_min', v_dur, 'changed', true);
end;
$$;
revoke all on function private.set_role_late_start(uuid, text, integer) from public, anon, authenticated;

create or replace function public.set_co_host_late_start(p_session_id uuid, p_late_minutes integer)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select private.set_role_late_start(p_session_id, 'co_host', p_late_minutes);
$$;
revoke all on function public.set_co_host_late_start(uuid, integer) from public, anon;
grant execute on function public.set_co_host_late_start(uuid, integer) to authenticated;

create or replace function public.set_host_late_start(p_session_id uuid, p_late_minutes integer)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select private.set_role_late_start(p_session_id, 'host', p_late_minutes);
$$;
revoke all on function public.set_host_late_start(uuid, integer) from public, anon;
grant execute on function public.set_host_late_start(uuid, integer) to authenticated;

do $$
begin
  if to_regprocedure('public.set_host_late_start(uuid,integer)') is null
     or to_regprocedure('private.can_handover(live_sessions)') is null then
    raise exception '0256 tự kiểm: thiếu hàm (cần 0144 + 0241).';
  end if;
end;
$$;
