-- 0276 — Chốt số ca: ca nhận phiên theo MÃ PHÒNG đã lưu lúc giao ca, không khớp lại từ đầu theo giờ (user chốt 28/12).
--
-- Lỗi đo 28/12 (VERA T12): import khớp "giao nhau bất kỳ > 0 giây", nên phiên 07:01→10:00:xx dính vào ca 10:00–13:00 và ca đó
-- nhận trọn GMV của phiên (06/12: 13,4M thay vì 8,3M). Trong khi file giao ca đã ghi rõ ca nào là phòng nào.
--
-- Luật mới, cho mỗi dòng phiên:
--   1) Ca có file giao ca (hoặc ca nhập bù từ file) chứa mã phòng đó ⇒ nhận phiên.
--   2) Ca CHƯA có file giao ca ⇒ khớp theo giờ, nhưng phải chồng ≥ min(30 phút, nửa phiên). Chạm mép không tính.
--   3) Phiên không ca nào nhận theo (1) (vd bật lại stream sau khi trợ đã gửi file) ⇒ mọi ca khớp theo giờ ở ngưỡng (2).
--      Phiên đã có ca nhận thì ca có file giao ca mà KHÔNG liệt kê phòng này không được nhận.
-- Nguồn mã phòng là session_room_deltas (file giao ca), KHÔNG dùng live_sessions.live_room_ids: lần đối soát theo giờ trước đó đã
-- ghi đè cột này. Ca đã ghi sai phải "Trả về số trước đó" rồi thả lại file.
-- Chạy tay trên Supabase SQL Editor; chạy lại nhiều lần không sao.

create or replace function private.recon_match_rooms(p_batch_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  with b as (
    select brand_id, platform from live_reconciliation_batches where id = p_batch_id
  ),
  r as (
    select rr.id as row_id, rr.started_at, rr.ended_at,
           array[rr.room_id] || array(
             select m->>'roomId'
               from jsonb_array_elements(case when jsonb_typeof(rr.raw->'merged_from') = 'array' then rr.raw->'merged_from' else '[]'::jsonb end) m
           ) as rooms
      from live_reconciliation_rows rr
     where rr.batch_id = p_batch_id and rr.bucket in ('agency', 'review', 'unassigned')
  ),
  s as (
    select ls.id, ls.date, ls.start_time,
           (ls.date + ls.start_time) at time zone 'Asia/Ho_Chi_Minh' as ss,
           session_boundary_at(ls.id) as se,
           coalesce(ls.is_backfill, false) as is_backfill,
           ls.live_room_ids, ls.tiktok_room_id,
           exists (select 1 from session_live_snapshots x where x.session_id = ls.id) as has_snap,
           coalesce(ls.is_backfill, false)
             or exists (select 1 from session_live_snapshots x
                         where x.session_id = ls.id and (not x.is_estimated or x.typed_gmv is not null)) as known
      from live_sessions ls
      join b on ls.brand_id = b.brand_id and ls.platform::text = b.platform
     where ls.status <> 'Cancelled'
  ),
  claim as (
    select distinct r.row_id, s.id as session_id
      from r
      join session_room_deltas d on d.room_id = any(r.rooms)
      join s on s.id = d.session_id and s.known
    union
    select r.row_id, s.id
      from r
      join s on s.is_backfill and (s.tiktok_room_id = any(r.rooms) or s.live_room_ids && r.rooms)
  ),
  by_time as (
    select r.row_id, s.id as session_id, s.known
      from r
      join s on r.started_at < s.se and r.ended_at > s.ss
     where extract(epoch from (least(r.ended_at, s.se) - greatest(r.started_at, s.ss)))
           >= least(1800, extract(epoch from (r.ended_at - r.started_at)) / 2)
  ),
  pick as (
    select row_id, session_id from claim
    union
    select t.row_id, t.session_id from by_time t
     where not t.known or not exists (select 1 from claim c where c.row_id = t.row_id)
  ),
  m as (
    select p.row_id,
           array_agg(s.id order by s.date, s.start_time) as sess,
           count(*) as n_sess,
           count(*) filter (where s.has_snap) as n_snap
      from pick p join s on s.id = p.session_id
     group by p.row_id
  )
  update live_reconciliation_rows rr set
    matched_session_ids = coalesce(m.sess, '{}'::uuid[]),
    bucket = case when m.sess is null then 'unassigned' when m.n_sess > 1 and m.n_snap < m.n_sess then 'review' else 'agency' end
  from r left join m on m.row_id = r.row_id
  where rr.id = r.row_id;
$$;
revoke all on function private.recon_match_rooms(uuid) from public, anon, authenticated;

-- GMV mỗi ca lúc giao ca, cho màn Chốt số ca. Client không đọc thẳng session_room_deltas được (view gọi hàm trong schema private).
create or replace function public.recon_handover_gmv(p_session_ids uuid[])
returns table (session_id uuid, gmv numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(current_user_role()::text, '') not in ('ceo', 'admin', 'operations') then
    raise exception 'Không có quyền xem số đối soát';
  end if;
  return query
    select d.session_id, sum(d.gmv)::numeric from session_room_deltas d where d.session_id = any(p_session_ids) group by d.session_id;
end;
$$;
revoke all on function public.recon_handover_gmv(uuid[]) from public, anon;
grant execute on function public.recon_handover_gmv(uuid[]) to authenticated;

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.import_live_reconciliation(text, text, date, date, jsonb, uuid, text)'::regprocedure);
  if v_def ~ 'recon_match_rooms' then
    return;
  end if;
  v_new := replace(v_def, 'return v_batch_id;', 'perform private.recon_match_rooms(v_batch_id);
  return v_batch_id;');
  if v_new = v_def then
    raise exception '0276: không thấy "return v_batch_id" trong import_live_reconciliation';
  end if;
  execute v_new;
end $$;

do $$
begin
  if pg_get_functiondef('public.import_live_reconciliation(text, text, date, date, jsonb, uuid, text)'::regprocedure) !~ 'recon_match_rooms' then
    raise exception '0276: import_live_reconciliation chưa gọi recon_match_rooms';
  end if;
end $$;
