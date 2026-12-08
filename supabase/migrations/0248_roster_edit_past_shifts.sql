-- 0248 — Điều Phối Lịch Live: xếp / đổi người được ở BẤT KỲ ngày nào, kể cả ca đã qua (08/12, user: "cho phép sắp xếp người ở
-- bất kỳ thời điểm nào đi chứ? sao lại khóa").
--
-- Trước: roster_reassign (0176) và roster_set_segments (0233) từ chối ca có ngày < hôm nay, bắt sửa ở Sổ Ca / Cửa sổ Ca Live.
-- Nay: bỏ hai khối chặn đó. Ca đã qua KHÔNG gửi tin cho host/trợ (trigger 0116 đã vậy với đổi cả ca; roster_set_segments tự gửi
-- nên phải thêm điều kiện ở đây).
--
-- Giữ nguyên: tháng đã phát hành Report cho brand vẫn đóng sổ (guard_published_month_sessions), chống trùng người
-- (guard_person_clash), bắt buộc lý do + ghi roster_changes, ca đã huỷ không sửa. Dời ca, mở lại ca huỷ, "Host rút" (mở tìm
-- người) vẫn chỉ cho ca chưa qua — đó không phải việc xếp người.
--
-- Cắt bằng regexp trên thân hàm đang chạy (như 0243) để không đè các bản vá sau 0176/0233. Chạy lại nhiều lần vẫn an toàn.

do $$
declare
  def text;
  new_def text;
begin
  -- 1) đổi người cả ca
  select pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure) into def;
  if position('Ca ngày đã qua' in def) > 0 then
    new_def := regexp_replace(def,
      'if v_s\.date < \(now\(\) at time zone ''Asia/Ho_Chi_Minh''\)::date then\s+raise exception ''Ca ngày đã qua[^'']*'';\s+end if;',
      '-- 0248: ca đã qua vẫn đổi người được (không gửi tin — trigger thông báo tự bỏ qua).');
    if new_def = def or position('Ca ngày đã qua' in new_def) > 0 then
      raise exception '0248: không cắt được khối chặn ca đã qua ở roster_reassign — kiểm tay';
    end if;
    execute new_def;
  end if;

  -- 2) xếp người theo đoạn
  select pg_get_functiondef('public.roster_set_segments(uuid,jsonb,text)'::regprocedure) into def;
  if position('Ca ngày đã qua' in def) > 0 then
    new_def := regexp_replace(def,
      'if v_s\.date < \(now\(\) at time zone ''Asia/Ho_Chi_Minh''\)::date then\s+raise exception ''Ca ngày đã qua[^'']*'';\s+end if;',
      '-- 0248: ca đã qua vẫn chia đoạn được.');
    -- Tin theo từng người: chỉ gửi cho ca từ hôm nay trở đi.
    new_def := regexp_replace(new_def,
      'for v_key in select k from jsonb_object_keys\(v_before\) k union select k from jsonb_object_keys\(v_after\) k loop',
      'for v_key in select q.k from (select k from jsonb_object_keys(v_before) k union select k from jsonb_object_keys(v_after) k) q where v_row.date >= (now() at time zone ''Asia/Ho_Chi_Minh'')::date loop');
    if position('Ca ngày đã qua' in new_def) > 0 or position('q where v_row.date >=' in new_def) = 0 then
      raise exception '0248: không sửa được roster_set_segments — kiểm tay';
    end if;
    execute new_def;
  end if;
end $$;

-- ===== Chốt tự kiểm =====
do $$
declare
  a text := pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure);
  s text := pg_get_functiondef('public.roster_set_segments(uuid,jsonb,text)'::regprocedure);
begin
  if position('Ca ngày đã qua' in a) > 0 or position('Ca ngày đã qua' in s) > 0 then
    raise exception '0248 tự kiểm: còn khối chặn ca đã qua';
  end if;
  if position('Ghi lý do đổi người' in a) = 0 or position('Ca phải có host' in a) = 0 or position('Ca đã huỷ' in a) = 0
     or position('đã chia đoạn người đứng' in a) = 0 or position('Ghi lý do xếp người theo đoạn' in s) = 0
     or position('Ca đã huỷ' in s) = 0 then
    raise exception '0248 tự kiểm: cắt nhầm phần không liên quan';
  end if;
end $$;

notify pgrst, 'reload schema';
