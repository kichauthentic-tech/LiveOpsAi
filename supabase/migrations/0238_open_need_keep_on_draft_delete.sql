-- 0238 — Ca đã chốt còn thiếu người mất nhãn "Cần host/trợ" ở Đăng Ký Ca sau khi công bố (01/12).
--
-- Nguyên nhân: private.sync_slot_open_need (0211) nhánh DELETE đặt open_need = null cho MỌI slot của nháp bị xoá.
-- Công bố: slot chuyển 'finalized' (BEFORE trigger 0237 tính open_need) rồi nháp bị xoá ⇒ nhánh DELETE xoá sạch open_need
-- ⇒ talent không thấy ca (RPC/RLS 0237 cũng chặn đăng ký). Chỉ ca chốt TRƯỚC khi chạy 0237 mới còn nhãn nhờ backfill.
-- Sửa: nhánh DELETE chỉ đụng ca MỞ chưa có phiên; ca finalized do session_open_need quản. Rồi nạp lại như 0237 mục 7.
-- Chạy SAU 0237.

create or replace function private.sync_slot_open_need()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update shift_slots
       set open_need = null
     where id = old.slot_id and open_need is not null
       and status = 'open' and session_id is null;
    return old;
  end if;
  update shift_slots
     set open_need = private.slot_open_need(new.host_id, new.co_host_id, new.no_assistant)
   where id = new.slot_id
     and status = 'open' and session_id is null
     and open_need is distinct from private.slot_open_need(new.host_id, new.co_host_id, new.no_assistant);
  return new;
end;
$$;
revoke all on function private.sync_slot_open_need() from public;

-- Nạp lại chỗ trống cho mọi ca đã chốt (kể cả ca công bố sau 0237 bị xoá nhãn).
update shift_slots s
   set open_need = private.session_open_need(s.session_id)
 where s.status = 'finalized' and s.session_id is not null
   and s.open_need is distinct from private.session_open_need(s.session_id)
   and not (private.session_open_need(s.session_id) = 'co_host' and coalesce(s.no_assistant, false));

notify pgrst, 'reload schema';
