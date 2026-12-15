-- 0254 — OPS ĐÃ NHẬP GIỜ GIAO CA TAY + ROOM CUỐI CÒN LIVE LÚC XUẤT FILE ⇒ ROOM LIVE ĐẾN GIỜ ĐÓ (user 10/12).
--
-- Lỗi (Franklin Shopee 09/12 20–22h): trợ tải file khi room 2 còn live (ended_at rỗng ⇒ giờ tắt = giờ xuất file ≈ 21:0x).
-- OPS nhập tay giờ giao ca 22:02. 0213 chỉ đẩy MỐC kết thúc ca (v_end) ra 22:02 (hoặc coi là "chờ" và dự tính), còn đoạn room 2 vẫn
-- bị cắt ở giờ xuất file ⇒ phút live = tổng đoạn room ≈ 60' ⇒ ô "Giờ live" ghi 1h / 2h trong khi khung giờ ghi 20:01–22:03.
--
-- Luật mới: ca có OPS nhập tay giờ giao ca (session_live_snapshots.boundary_manual) mà room cuối còn live lúc xuất file ⇒ kéo
-- đoạn room cuối đến giờ giao ca đó. Ca cuối chuỗi (không ca nối sau) có giờ giao ca tay thì kết thúc ĐÚNG giờ đó, không còn "chờ"
-- (end_pending). Room đã tắt thật trong file thì không đổi gì (giờ tắt trong file ưu tiên).
--
-- Không đổi bảng, không đổi RPC. Vá định nghĩa private.session_time_chain như 0239. Chạy sau 0213 + 0239. Chạy lại được.
-- Tháng đã phát hành Report KHÔNG đụng (session_time_apply đã chặn).

do $$
begin
  if to_regprocedure('private.session_time_chain(uuid)') is null then
    raise exception '0254: chạy 0213 + 0239 trước.';
  end if;
end $$;

do $$
declare
  v_def text;
  v_new text;
  v_a_old text := E'      select z.boundary_at into v_seg_from from session_live_snapshots z where z.session_id = s.id and z.boundary_manual;\n      if found then\n        v_end := greatest(v_seg_from, v_start);\n';
  v_a_new text := E'      select z.boundary_at into v_seg_from from session_live_snapshots z where z.session_id = s.id and z.boundary_manual;\n      if found then\n        v_end := greatest(v_seg_from, v_start);\n        if v_tail_open and v_e[i] < v_end then v_e[i] := v_end; end if; -- 0254\n';
  v_b_old text := E'    else\n      if v_tail_open then\n        if not v_reached then\n';
  v_b_new text := E'    else\n      select z.boundary_at into v_seg_from from session_live_snapshots z where z.session_id = s.id and z.boundary_manual; -- 0254\n      if v_tail_open and found then\n        v_end := greatest(v_seg_from, v_start);\n        if v_e[i] < v_end then v_e[i] := v_end; end if;\n      elsif v_tail_open then\n        if not v_reached then\n';
begin
  v_def := pg_get_functiondef('private.session_time_chain(uuid)'::regprocedure);
  if v_def like '%-- 0254%' then
    return;
  end if;
  if position(v_a_old in v_def) = 0 then
    raise exception '0254: không thấy nhánh boundary_manual (ca có ca nối sau) trong private.session_time_chain';
  end if;
  if position(v_b_old in v_def) = 0 then
    raise exception '0254: không thấy nhánh ca cuối chuỗi (v_tail_open) trong private.session_time_chain';
  end if;
  v_new := replace(replace(v_def, v_a_old, v_a_new), v_b_old, v_b_new);
  execute v_new;
end $$;

-- Tính lại các ca có giờ giao ca nhập tay, theo thứ tự giờ; báo ca nào đổi giờ live.
do $$
declare
  r record;
  v_before numeric;
  v_after numeric;
  v_n int := 0;
  v_changed int := 0;
begin
  for r in
    select distinct ls.id, ls.date, ls.start_time
      from session_live_snapshots x
      join live_sessions ls on ls.id = x.session_id
     where x.boundary_manual
       and not private.brand_month_published(ls.brand_id, ls.date, ls.platform::text)
     order by ls.date, ls.start_time
  loop
    select live_duration_minutes into v_before from live_sessions where id = r.id;
    begin
      perform private.session_time_apply(r.id);
    exception when others then
      raise warning '0254: không tính lại được ca %: %', r.id, sqlerrm;
      continue;
    end;
    select live_duration_minutes into v_after from live_sessions where id = r.id;
    v_n := v_n + 1;
    if v_before is distinct from v_after then
      v_changed := v_changed + 1;
      raise notice '0254: ca % (%): giờ live % -> % phút', r.id, r.date, round(coalesce(v_before, 0)), round(coalesce(v_after, 0));
    end if;
  end loop;
  raise notice '0254: đã tính lại % ca có giờ giao ca nhập tay, % ca đổi giờ live', v_n, v_changed;
end $$;

do $$
begin
  if pg_get_functiondef('private.session_time_chain(uuid)'::regprocedure) not like '%-- 0254%' then
    raise exception '0254 DỪNG: chưa vá được session_time_chain';
  end if;
  raise notice '0254 OK';
end $$;
