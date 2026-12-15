-- 0257 — TALENT THẤY ĐỦ "CHIA NGƯỜI THEO ĐOẠN" CỦA MỌI CA GẦN ĐÂY (user 15/12: "lịch ở role talent không đồng bộ với toàn bộ,
-- thiếu … chia người theo đoạn").
--
-- Vì sao thiếu: `session_staff_segments_read` (0147/0176) chỉ cho talent đọc đoạn của ca CÓ TÊN MÌNH (private.talent_on_session).
-- Ca của người khác về app talent mà không kèm đoạn nào ⇒ thẻ ca chỉ còn host/trợ "đầu ca" trong cột live_sessions, mất bảng
-- đổi người (giờ vào · tên · số giờ), mất chip "A → B" — trong khi cùng ca đó ở lịch agency hiện đủ. User đã chốt (05/11, 02/12):
-- talent đọc được MỌI ca của agency (lịch ngày, lịch tuần, cả agency) ⇒ đoạn giờ của ca đó là một phần của ca, không phải thông tin
-- riêng: bảng chỉ có session_id, talent_id, tên, vai, từ phút, tới phút.
--
-- Không mở cả bảng lịch sử (egress): client talent chỉ nạp ca từ hôm nay − 7 ngày + ca của mình (TALENT_SESSION_WINDOW_DAYS), nên
-- chỉ mở đoạn của ca có ngày ≥ hôm nay − 8 (dư 1 ngày cho lệch múi giờ). Đoạn của ca CŨ do mình đứng vẫn đọc được qua
-- talent_on_session như trước (tab Tôi cần cả lịch sử của chính mình).
--
-- Không đổi bảng, không đổi client (fetchAllSegments đọc gì RLS cho thì nhận nấy; dấu sessions_change_stamp đã là md5 toàn bảng).
-- Chạy lại được.

create or replace function private.segment_in_talent_window(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (select current_user_role()) = 'talent'
     and exists (select 1 from live_sessions ls where ls.id = p_session_id and ls.date >= current_date - 8);
$$;
revoke all on function private.segment_in_talent_window(uuid) from public, anon;
grant execute on function private.segment_in_talent_window(uuid) to authenticated;

drop policy if exists session_staff_segments_read on public.session_staff_segments;
create policy session_staff_segments_read on public.session_staff_segments
  for select to authenticated
  using (
    (select current_user_role()) in ('ceo', 'operations', 'trainer', 'admin')
    or ((select current_user_role()) = 'talent'
        and (private.talent_on_session(session_id) or private.segment_in_talent_window(session_id)))
  );

do $$
begin
  if to_regprocedure('private.segment_in_talent_window(uuid)') is null then
    raise exception '0257 chốt 1: thiếu private.segment_in_talent_window';
  end if;
  if has_function_privilege('anon', 'private.segment_in_talent_window(uuid)', 'execute') then
    raise exception '0257 chốt 2: anon không được gọi segment_in_talent_window';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'session_staff_segments' and policyname = 'session_staff_segments_read') then
    raise exception '0257 chốt 3: mất policy session_staff_segments_read';
  end if;
end $$;
