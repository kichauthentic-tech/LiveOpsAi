-- 0243 — Bỏ hẳn luật chặn 48 giờ/tuần khi đổi người / dời ca (05/12, user: "bỏ cái rule này đi").
--
-- Lỗi gặp: "Không đổi được lịch ca: T.Ngân sẽ có 50.0 giờ trong tuần (tối đa 48). (P0001)".
-- 0206 (09/11) đã viết để bỏ đúng khối này nhưng chưa từng chạy trên DB thật; nay chạy 0206 sẽ hỏng vì phần tự kiểm của nó
-- đòi câu 'chưa có host' trong publish_roster_week — các bản 0225/0227/0234 đã thay hàm đó (và đã không còn chặn giờ tuần).
-- Nên migration này CHỈ cắt khối kiểm giờ tuần ở roster_reassign + roster_move_session (cùng regexp của 0206), không động
-- publish_roster_week. Phần còn lại giữ nguyên: bắt buộc lý do, host ≠ trợ, ca chưa có số, ca đã chia đoạn người...
-- roster_rules.max_week_hours vẫn dùng cho cảnh báo ở client. Chạy lại nhiều lần vẫn an toàn (đã cắt thì bỏ qua).

do $$
declare
  def text;
  new_def text;
begin
  select pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure) into def;
  if position('tối đa %' in def) > 0 then
    new_def := regexp_replace(def, '  foreach v_tid in array array_remove\(array\[p_host_id, p_co_host_id\], null\) loop.*?    end if;\n  end loop;\n', E'  -- 0243: không chặn giờ tuần; client chỉ cảnh báo.\n', 's');
    if new_def = def or position('tối đa %' in new_def) > 0 then
      raise exception '0243: không cắt được khối kiểm giờ tuần ở roster_reassign — kiểm tay';
    end if;
    execute new_def;
  end if;

  select pg_get_functiondef('public.roster_move_session(uuid,date,time,time,text)'::regprocedure) into def;
  if position('tối đa %' in def) > 0 then
    new_def := regexp_replace(def, '  foreach v_tid in array array_remove\(array\[v_s.host_id, v_s.co_host_id\], null\) loop.*?    end if;\n  end loop;\n', E'  -- 0243: không chặn giờ tuần; client chỉ cảnh báo.\n', 's');
    if new_def = def or position('tối đa %' in new_def) > 0 then
      raise exception '0243: không cắt được khối kiểm giờ tuần ở roster_move_session — kiểm tay';
    end if;
    execute new_def;
  end if;
end $$;

-- ===== Chốt tự kiểm =====
do $$
begin
  if position('tối đa %' in pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure)) > 0
     or position('tối đa %' in pg_get_functiondef('public.roster_move_session(uuid,date,time,time,text)'::regprocedure)) > 0 then
    raise exception '0243 tự kiểm: còn khối chặn giờ tuần';
  end if;
  if position('Ghi lý do đổi người' in pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure)) = 0
     or position('Ghi lý do dời ca' in pg_get_functiondef('public.roster_move_session(uuid,date,time,time,text)'::regprocedure)) = 0
     or position('Ca phải có host' in pg_get_functiondef('public.roster_reassign(uuid,uuid,uuid,text)'::regprocedure)) = 0
     or position('Ca đã có số' in pg_get_functiondef('public.roster_move_session(uuid,date,time,time,text)'::regprocedure)) = 0 then
    raise exception '0243 tự kiểm: cắt nhầm phần không liên quan';
  end if;
end $$;
