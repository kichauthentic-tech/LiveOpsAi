-- 0239 — ROOM "CÒN LIVE LÚC XUẤT FILE" CHỈ KHI GIỜ TẮT TRÙNG GIỜ XUẤT ±10 GIÂY (trước ±2 phút) + LUẬT TRỄ MỚI (user 01/12).
--
-- Lỗi (FUJIWA TikTok 01/12 10–13h): room tắt 13:34:42, trợ xuất file 13:35:41 (cách 59 giây) ⇒ 0213 coi room còn live
-- (ended_at trùng giờ xuất ±120 giây) ⇒ ca "chờ" (end_pending), giờ kết thúc tính dự ⇒ app không thấy ca đã live bù đủ giờ.
-- Đo 372 dòng room TikTok từ 01/10: 58/58 room thật sự còn live có ended_at cách giờ xuất 0–5 giây; trong khoảng 6 giây – 2 phút
-- không có room nào còn live (5 room có file sau xác nhận đã tắt, 9 room chỉ có một file). ⇒ ngưỡng 10 giây.
--
-- Luật trễ mới (user duyệt 01/12): trợ không nhập số phút trễ nữa.
--   * Ca KHÔNG có ca nối sau: file tự cho biết — live đủ giờ lịch = đã bù (không trừ), thiếu = gợi ý Kết thúc sớm đúng số phút thiếu.
--   * Ca CÓ ca nối sau, room bật trễ > 5': hỏi "Ca sau lùi X'" (late_minutes = 0) hay "Giao đúng giờ, mất X'" (late_minutes = X).
--   ⇒ late_minutes > 0 chỉ còn ý nghĩa ở ca có ca nối sau. Ca từ 01/12 không có ca nối sau mà đang khai trễ ⇒ về 0 (chỉ FUJIWA
--   01/12 10–13h khi viết: khai 34', live thật ~180'). Ca T11 khai trễ (6 ca, 3–30') giữ nguyên — tháng đã tính lương.
--
-- Không đổi bảng, không đổi RPC. Chạy sau 0213. Chạy lại được.

do $$
begin
  if to_regprocedure('private.session_time_chain(uuid)') is null then
    raise exception '0239: chạy 0213 trước.';
  end if;
end $$;

-- 1. Ngưỡng "room còn live" 120 giây → 10 giây (vá định nghĩa đang có, như 0209/0213).
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('private.session_time_chain(uuid)'::regprocedure);
  if v_def ~ 'ended_at - export_at\)\)\) <= 10\) as open' then
    return;
  end if;
  v_new := replace(v_def, 'ended_at - export_at))) <= 120) as open', 'ended_at - export_at))) <= 10) as open');
  if v_new = v_def then
    raise exception '0239: không thấy chỗ vá ngưỡng 120 giây trong private.session_time_chain';
  end if;
  execute v_new;
end $$;

-- 2. Ca từ 01/12 không có ca nối sau mà đang khai trễ ⇒ về 0. Trigger 0213 (trg_report_time_changed) tự tính lại cả chuỗi.
update live_session_reports rp
   set late_minutes = 0,
       host_late = false,
       updated_at = now()
  from live_sessions ls
 where ls.id = rp.session_id
   and rp.late_minutes > 0
   and ls.date >= date '2026-12-01'
   and private.session_time_next(ls.id) is null
   and not private.brand_month_published(ls.brand_id, ls.date, ls.platform::text);

-- 3. Tính lại các ca có room tắt cách giờ xuất 10 giây – 2 phút (trước bị coi là còn live), cả chuỗi, theo thứ tự giờ.
do $$
declare
  r record;
  v_id uuid;
  v_n int := 0;
begin
  for r in
    select distinct ls.id, ls.date, ls.start_time
      from session_live_snapshots x
      join session_live_snapshot_rows rw on rw.snapshot_id = x.id
      join live_sessions ls on ls.id = x.session_id
     where rw.ended_at is not null
       and abs(extract(epoch from (rw.ended_at - private.snapshot_export_at(x.file_name, x.captured_at)))) > 10
       and abs(extract(epoch from (rw.ended_at - private.snapshot_export_at(x.file_name, x.captured_at)))) <= 120
     order by ls.date, ls.start_time
  loop
    for v_id in select c.session_id from private.session_time_chain(r.id) c order by c.start_at loop
      begin
        if exists (select 1
                     from session_live_snapshots z
                     join live_sessions s on s.id = z.session_id
                    where z.session_id = v_id
                      and not z.is_estimated
                      and not private.brand_month_published(s.brand_id, s.date, s.platform::text)) then
          if not coalesce((select boundary_manual from session_live_snapshots where session_id = v_id), false) then
            perform private.snapshot_auto_split(v_id);
          end if;
          perform private.snapshot_recompute_after(v_id);
        end if;
      exception when others then
        raise warning '0239: không tính lại được ca %: %', v_id, sqlerrm;
      end;
    end loop;
    perform private.session_time_apply(r.id);
    v_n := v_n + 1;
  end loop;
  raise notice '0239: đã tính lại % ca có room tắt cách giờ xuất 10 giây – 2 phút', v_n;
end $$;

do $$
begin
  if pg_get_functiondef('private.session_time_chain(uuid)'::regprocedure) !~ 'ended_at - export_at\)\)\) <= 10\) as open' then
    raise exception '0239 DỪNG: ngưỡng chưa đổi';
  end if;
  raise notice '0239 OK';
end $$;
