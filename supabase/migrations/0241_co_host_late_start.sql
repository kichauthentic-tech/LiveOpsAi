-- 0241 - TRỢ VÀO MUỘN Ở GIAO CA (user 05/12/2026)
--
-- Chuyện cần giải: host lên live đúng giờ, trợ tới sau. File live không cho biết điều này (room bật đúng giờ), nên lương trợ
-- vẫn tính đủ ca. Lối có sẵn "Đổi người giữa ca" (0138) chỉ CEO/Admin/Operations dùng được, nằm xa màn Giao ca, và từ 01/10 tới
-- 05/12 chưa ghi lần trợ trễ nào (0/757 ca có trợ).
--
-- Cách làm: màn Giao ca có chip "Trợ vào muộn", người giao ca chọn GIỜ trợ tới. App đổi giờ đó ra số phút tính từ lúc ca thật
-- sự bắt đầu (giờ room bật / ca trước giao, luật 0213), rồi gọi hàm dưới. Hàm ghi MỘT đoạn giờ cho trợ chính của ca:
-- [phút vào muộn, hết ca], vào đúng bảng session_staff_segments của 0138. Lương (pnl.ts), sheet Chấm công (sheetFeed.payLines),
-- tab Tôi của trợ và kiểm trùng người đều đọc đoạn này sẵn rồi, không phải sửa phép tính nào. Host, giờ ca, GMV, target không đổi.
--
-- Luật:
--   * Ai gọi được: đúng người được giao ca (private.can_handover, 0144): CEO/Admin/Operations, hoặc trợ của chính ca đó.
--   * 0 phút = bỏ đoạn (trợ làm cả ca như cũ).
--   * Ca đã đổi người giữa ca theo kiểu khác (có đoạn host, hoặc nhiều đoạn trợ, hoặc đoạn trợ không tới hết ca) thì KHÔNG đụng.
--     Khi đó sửa ở "Đổi người giữa ca" (Cửa sổ Ca Live).
--   * Ca huỷ, ca nạp từ file, tháng đã phát hành Report cho brand thì từ chối, giống 0138.
--   * Mỗi lần đổi ghi một dòng roster_changes kind 'segments', lý do "Trợ vào muộn N'" hoặc "Bỏ trợ vào muộn".
--
-- Chạy sau 0240. Không đổi bảng, chỉ thêm một hàm. Chạy lại lần hai vẫn sạch.

create or replace function public.set_co_host_late_start(p_session_id uuid, p_late_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s live_sessions;
  v_dur integer;
  v_late integer := coalesce(p_late_minutes, 0);
  v_before jsonb;
  v_other integer;
  v_name text;
begin
  if coalesce(current_user_role()::text, '') = '' then
    raise exception 'Cần đăng nhập để giao ca.' using errcode = '42501';
  end if;

  select * into s from live_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Không thấy ca.' using errcode = 'P0002';
  end if;
  if not private.can_handover(s) then
    raise exception 'Chỉ trợ live của ca hoặc OPS mới ghi được giờ trợ vào muộn.' using errcode = '42501';
  end if;
  if s.status = 'Cancelled' or s.is_backfill then
    raise exception 'Ca đã huỷ hoặc ca nạp từ file, không ghi giờ trợ.' using errcode = 'P0001';
  end if;
  if s.brand_id is not null and private.brand_month_published(s.brand_id, s.date) then
    raise exception 'Tháng %/% của % đã phát hành Report cho brand, số và lịch đã đóng sổ.',
      to_char(s.date, 'MM'), to_char(s.date, 'YYYY'), coalesce(nullif(s.brand_name, ''), 'brand')
      using errcode = 'P0001';
  end if;
  if s.co_host_id is null then
    raise exception 'Ca này không có trợ live.' using errcode = 'P0001';
  end if;

  v_dur := (extract(epoch from (s.end_time - s.start_time)) / 60)::integer;
  if v_dur <= 0 then v_dur := v_dur + 1440; end if;
  if v_late < 0 or v_late >= v_dur then
    raise exception 'Số phút trợ vào muộn phải từ 0 tới dưới độ dài ca (% phút).', v_dur using errcode = '22023';
  end if;

  -- Chỉ đụng ca chưa chia đoạn, hoặc ca đã có đúng một đoạn "trợ chính vào muộn, làm tới hết ca" (do chính hàm này ghi).
  select count(*) into v_other
    from session_staff_segments g
   where g.session_id = s.id
     and not (g.role = 'co_host' and g.talent_id = s.co_host_id and g.to_min = v_dur);
  if v_other > 0 or (select count(*) from session_staff_segments where session_id = s.id) > 1 then
    raise exception 'Ca đang đổi người giữa ca. Sửa giờ trợ ở "Đổi người giữa ca" trong Cửa sổ Ca Live.' using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('talent_id', talent_id, 'role', role, 'from_min', from_min, 'to_min', to_min)), '[]'::jsonb)
    into v_before
    from session_staff_segments where session_id = s.id;
  if v_before = '[]'::jsonb and v_late = 0 then
    return jsonb_build_object('late_minutes', 0, 'duration_min', v_dur, 'changed', false);
  end if;
  if v_before <> '[]'::jsonb and (v_before -> 0 ->> 'from_min')::integer = v_late then
    return jsonb_build_object('late_minutes', v_late, 'duration_min', v_dur, 'changed', false);
  end if;

  delete from session_staff_segments where session_id = s.id;
  if v_late > 0 then
    select coalesce(nullif(s.co_host_name, ''), t.name, '') into v_name from talents t where t.id = s.co_host_id;
    insert into session_staff_segments (session_id, talent_id, talent_name, role, from_min, to_min)
    values (s.id, s.co_host_id, coalesce(v_name, ''), 'co_host', v_late, v_dur);
  end if;
  -- Đổi đoạn không đổi dòng ca; chạm updated_at để màn khác và sheet đọc lại ca này.
  update live_sessions set updated_at = now() where id = s.id;

  insert into roster_changes (session_id, kind, reason, before, after, changed_by)
  values (s.id, 'segments',
    case when v_late > 0 then format('Trợ vào muộn %s''', v_late) else 'Bỏ trợ vào muộn' end,
    jsonb_build_object('segments', v_before, 'co_host_id', s.co_host_id, 'co_host_name', s.co_host_name),
    jsonb_build_object('segments', case when v_late > 0
      then jsonb_build_array(jsonb_build_object('talent_id', s.co_host_id, 'role', 'co_host', 'from_min', v_late, 'to_min', v_dur))
      else '[]'::jsonb end, 'co_host_id', s.co_host_id, 'co_host_name', s.co_host_name),
    auth.uid());

  return jsonb_build_object('late_minutes', v_late, 'duration_min', v_dur, 'changed', true);
end;
$$;

revoke all on function public.set_co_host_late_start(uuid, integer) from public, anon;
grant execute on function public.set_co_host_late_start(uuid, integer) to authenticated;

-- Chốt tự kiểm
do $$
begin
  if to_regprocedure('public.set_co_host_late_start(uuid,integer)') is null then
    raise exception '0241 tự kiểm: thiếu hàm set_co_host_late_start';
  end if;
  if to_regprocedure('private.can_handover(live_sessions)') is null then
    raise exception '0241 tự kiểm: thiếu private.can_handover (0144)';
  end if;
end;
$$;
