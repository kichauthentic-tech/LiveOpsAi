-- 0249 - TRỄ DO AI (user 08/12/2026)
--
-- App chỉ biết room bật trễ từ file, không biết do ai. Từ nay ca đầu chuỗi room bật trễ > 5' thì người giao ca chọn ở bước 3:
-- Host / Trợ (chọn cả hai được) hoặc Không do host/trợ. Ca nối sau không phải khai; restart không hỏi.
-- Lý do không đổi giờ ca, tiền công hay GMV.
--
-- Bảng riêng (không nhét vào live_session_reports) để brand KHÔNG đọc được. Một ca một dòng.
-- Ghi qua set_session_late_reasons: đúng người được giao ca (private.can_handover, 0144). OPS đã sửa thì trợ không ghi đè được.
--
-- Kèm: trainer đọc được session_time_checks (0213) — màn Review Đội Live dành cho trainer đang thấy 0 ca trễ vì thiếu quyền này.
--
-- Chạy sau 0248. Chỉ thêm bảng/hàm/quyền đọc. Chạy lại được.

do $$
begin
  if to_regprocedure('private.can_handover(live_sessions)') is null or to_regclass('public.session_time_checks') is null then
    raise exception '0249: chạy 0144 và 0213 trước.';
  end if;
end $$;

create table if not exists session_late_reasons (
  session_id uuid primary key references live_sessions(id) on delete cascade,
  reasons text[] not null
    check (cardinality(reasons) between 1 and 2 and reasons <@ array['host', 'tro', 'other']::text[]),
  by_ops boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table session_late_reasons enable row level security;
drop policy if exists session_late_reasons_read on session_late_reasons;
create policy session_late_reasons_read on session_late_reasons for select to authenticated
  using (coalesce((select current_user_role())::text, '') in ('ceo', 'operations', 'admin', 'trainer') or can_edit_session_snapshot(session_id));
revoke all on session_late_reasons from public, anon, authenticated;
grant select on session_late_reasons to authenticated;

create or replace function public.set_session_late_reasons(p_session_id uuid, p_reasons text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s live_sessions;
  v_ops boolean := coalesce((select current_user_role())::text, '') in ('ceo', 'operations', 'admin');
  v_reasons text[];
begin
  if coalesce((select current_user_role())::text, '') = '' then
    raise exception 'Cần đăng nhập để giao ca.' using errcode = '42501';
  end if;
  select * into s from live_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Không thấy ca.' using errcode = 'P0002';
  end if;
  if not private.can_handover(s) then
    raise exception 'Chỉ trợ live của ca hoặc OPS mới ghi được lý do trễ.' using errcode = '42501';
  end if;
  -- OPS đã sửa lý do ⇒ giữ nguyên, trợ cập nhật giao ca không ghi đè.
  if not v_ops and exists (select 1 from session_late_reasons where session_id = s.id and by_ops) then
    return;
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_reasons from unnest(coalesce(p_reasons, '{}')) x;
  if cardinality(v_reasons) = 0 then
    delete from session_late_reasons where session_id = s.id;
    return;
  end if;
  insert into session_late_reasons (session_id, reasons, by_ops, updated_by, updated_at)
  values (s.id, v_reasons, v_ops, auth.uid(), now())
  on conflict (session_id) do update set
    reasons = excluded.reasons,
    -- OPS bấm giao lại mà không đổi lý do của trợ thì chưa coi là OPS chốt.
    by_ops = session_late_reasons.by_ops or (excluded.by_ops and session_late_reasons.reasons is distinct from excluded.reasons),
    updated_by = excluded.updated_by,
    updated_at = now()
  where session_late_reasons.reasons is distinct from excluded.reasons;
end;
$$;
revoke all on function public.set_session_late_reasons(uuid, text[]) from public, anon;
grant execute on function public.set_session_late_reasons(uuid, text[]) to authenticated;

drop policy if exists session_time_checks_read on session_time_checks;
create policy session_time_checks_read on session_time_checks for select to authenticated
  using (coalesce((select current_user_role())::text, '') in ('ceo', 'operations', 'admin', 'trainer') or can_edit_session_snapshot(session_id));

notify pgrst, 'reload schema';
