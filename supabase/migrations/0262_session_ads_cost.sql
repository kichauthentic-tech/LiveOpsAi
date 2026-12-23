-- 0262 - ADS COST TỪNG CA (user 23/12/2026)
--
-- Cột live_session_reports.ads_cost có từ 0046 nhưng từ khi giao ca chuyển sang file (0145/0154) không còn ô nào ghi vào.
-- Hàm này ghi ĐÚNG một cột đó: gọi từ khối file số liệu lúc giao ca và từ màn "Lịch sử ca" của host/trợ. Giao ca lại
-- (submit_file_handover) không đụng ads_cost nên số đã nhập không mất.
--
-- Quyền: can_edit_session_snapshot (0178) — ceo/operations/admin, hoặc host/trợ có tên trong ca (kể cả đứng một đoạn).
-- Chỉ nhận ca ĐÃ CÓ số liệu hoặc report: một dòng report là "bằng chứng đã live" (tính công), nên không cho ô Ads tự tạo ra
-- bằng chứng đó ở ca chưa diễn ra.
--
-- Chạy sau 0261. Chỉ thêm hàm, không đổi dữ liệu. Chạy lại được.

do $$
begin
  if to_regprocedure('public.can_edit_session_snapshot(uuid)') is null then
    raise exception '0262: chạy 0178 trước.';
  end if;
end $$;

create or replace function public.set_session_ads_cost(p_session_id uuid, p_ads_cost numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s live_sessions;
begin
  if not coalesce(can_edit_session_snapshot(p_session_id), false) then
    raise exception 'Chỉ host, trợ live của ca hoặc OPS mới nhập được Ads cost.' using errcode = '42501';
  end if;
  select * into s from live_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Không thấy ca.' using errcode = 'P0002';
  end if;
  if p_ads_cost is not null and (p_ads_cost < 0 or p_ads_cost > 10000000000) then
    raise exception 'Ads cost không hợp lệ.' using errcode = 'P0001';
  end if;
  if s.status::text = 'Cancelled' then
    raise exception 'Ca đã huỷ, không nhập Ads cost.' using errcode = 'P0001';
  end if;

  update live_session_reports set ads_cost = p_ads_cost, updated_at = now() where session_id = s.id;
  if found or p_ads_cost is null then
    return;
  end if;

  if not exists (select 1 from session_live_snapshots where session_id = s.id)
     and coalesce(s.data_source::text, 'manual') = 'manual'
     and coalesce(s.actual_gmv, 0) <= 0 and coalesce(s.total_views, 0) <= 0 and coalesce(s.live_duration_minutes, 0) <= 0 then
    raise exception 'Ca chưa có số liệu. Tải file của ca lên trước rồi nhập Ads cost.' using errcode = 'P0001';
  end if;
  insert into live_session_reports (session_id, ads_cost, updated_at) values (s.id, p_ads_cost, now());
end;
$$;

revoke all on function public.set_session_ads_cost(uuid, numeric) from public, anon;
grant execute on function public.set_session_ads_cost(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
