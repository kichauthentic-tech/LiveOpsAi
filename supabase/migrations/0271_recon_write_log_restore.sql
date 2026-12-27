-- 0271 — Chốt số ca: lưu số cũ trước khi ghi, trả về được; nhận kênh của file theo mã phiên (27/12/2026).
--
-- Trước đây Áp dụng đối soát đè thẳng số của ca và không giữ lại gì ("Số đã ghi vào ca giữ nguyên, không trả về như trước").
-- Bảng Chốt số ca tự ghi ngay sau khi thả file, nên phải có đường lùi:
--   1) live_reconciliation_writes: mỗi lần ghi một dòng (kênh, file, kỳ, số ca, GMV trước và sau).
--      live_reconciliation_write_sessions: số cũ của từng ca trong lần ghi đó. Chỉ hàm của DB đọc bảng này.
--   2) apply_live_reconciliation lưu số cũ TRƯỚC câu ghi. Vá trên định nghĩa đang chạy (khuôn 0230/0231), cách chia không đổi.
--   3) undo_live_reconciliation_write trả số cũ. Ca đã được một lần ghi SAU đè lên thì bỏ qua (so reconciled_at với giờ ghi),
--      nên không bao giờ đè số mới bằng số cũ. Tháng đã phát hành report vẫn bị khoá như mọi đường ghi khác.
--   4) guess_recon_channel: file của kênh nào, theo mã phiên đã có ở file giao ca và ở các lần đối soát trước (Shopee thêm mã shop).
--
-- Không đổi số nào khi chạy. Chạy lại không sao. App bản mới chạy được khi chưa có 0271: không tự ghi, hỏi trước như cũ.

create table if not exists live_reconciliation_writes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references live_reconciliation_batches(id) on delete set null,
  brand_id uuid not null references brands(id) on delete cascade,
  platform text not null,
  file_name text,
  period_start date,
  period_end date,
  written_at timestamptz not null default now(),
  written_by uuid,
  session_count int not null default 0,
  gmv_before numeric not null default 0,
  gmv_after numeric not null default 0,
  undone_at timestamptz,
  undone_by uuid
);
create index if not exists live_reconciliation_writes_channel on live_reconciliation_writes (brand_id, platform, written_at desc);

create table if not exists live_reconciliation_write_sessions (
  write_id uuid not null references live_reconciliation_writes(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  before jsonb not null,
  primary key (write_id, session_id)
);
create index if not exists live_reconciliation_write_sessions_session on live_reconciliation_write_sessions (session_id);

alter table live_reconciliation_writes enable row level security;
alter table live_reconciliation_write_sessions enable row level security;
revoke all on live_reconciliation_writes, live_reconciliation_write_sessions from public, anon, authenticated;
grant select on live_reconciliation_writes to authenticated;
drop policy if exists live_recon_writes_read on live_reconciliation_writes;
create policy live_recon_writes_read on live_reconciliation_writes for select to authenticated
  using ((select current_user_role()) in ('ceo', 'admin', 'operations'));

-- ---------------------------------------------------------------------------
-- Lưu số cũ của các ca sắp ghi. Gọi từ apply_live_reconciliation, cùng giao dịch nên written_at = reconciled_at của ca.
-- ---------------------------------------------------------------------------
create or replace function private.log_recon_write(p_batch_id uuid, p_session_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into live_reconciliation_writes (batch_id, brand_id, platform, file_name, period_start, period_end, written_by, session_count, gmv_before)
  select b.id, b.brand_id, b.platform, b.file_name, b.period_start, b.period_end, auth.uid(),
         coalesce(array_length(p_session_ids, 1), 0),
         coalesce((select sum(ls.actual_gmv) from live_sessions ls where ls.id = any(p_session_ids)), 0)
    from live_reconciliation_batches b where b.id = p_batch_id
  returning id into v_id;

  insert into live_reconciliation_write_sessions (write_id, session_id, before)
  select v_id, ls.id,
         jsonb_build_object(
           'actual_gmv', ls.actual_gmv, 'total_orders', ls.total_orders, 'total_views', ls.total_views,
           'attributed_items_sold', ls.attributed_items_sold, 'attributed_sku_orders', ls.attributed_sku_orders,
           'impressions', ls.impressions, 'product_impressions', ls.product_impressions, 'product_clicks', ls.product_clicks,
           'new_followers', ls.new_followers, 'comments_count', ls.comments_count, 'shares_count', ls.shares_count,
           'likes_count', ls.likes_count, 'live_duration_minutes', ls.live_duration_minutes,
           'actual_start_at', ls.actual_start_at, 'actual_end_at', ls.actual_end_at, 'live_room_ids', to_jsonb(ls.live_room_ids),
           'ctr_avg', ls.ctr_avg, 'avg_watch_time_seconds', ls.avg_watch_time_seconds,
           'data_source', ls.data_source, 'reconciled_at', ls.reconciled_at,
           'atc_count', (select r.atc_count from live_session_reports r where r.session_id = ls.id)
         )
    from live_sessions ls where ls.id = any(p_session_ids);

  -- Số cũ chỉ cần trong lúc còn có thể trả về; tháng cũ hơn 120 ngày đã phát hành report.
  delete from live_reconciliation_writes where written_at < now() - interval '120 days';
  return v_id;
end;
$$;
revoke all on function private.log_recon_write(uuid, uuid[]) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('public.apply_live_reconciliation(uuid)'::regprocedure);
  v_new text;
begin
  if v_def ~ 'log_recon_write' then return; end if;
  v_new := replace(v_def, '  update live_sessions ls set
    actual_gmv = a.gmv,', '  -- 0271: giữ số cũ của các ca sắp ghi để trả về được.
  perform private.log_recon_write(p_batch_id, array(select distinct t.session_id from tmp_share t))
    where exists (select 1 from tmp_share);

  update live_sessions ls set
    actual_gmv = a.gmv,');
  if v_new = v_def then
    raise exception '0271: không thấy câu ghi số trong apply_live_reconciliation';
  end if;
  v_def := v_new;
  v_new := replace(v_def, '  get diagnostics v_sessions = row_count;
', '  get diagnostics v_sessions = row_count;
  update live_reconciliation_writes w
     set gmv_after = coalesce((select sum(t.gmv) from tmp_share t join live_sessions l on l.id = t.session_id), 0)
   where w.batch_id = p_batch_id and w.written_at = now();
');
  if v_new = v_def then
    raise exception '0271: không thấy chỗ đếm số ca trong apply_live_reconciliation';
  end if;
  execute v_new;
end $$;

-- ---------------------------------------------------------------------------
-- Trả về số trước đó. Trả số ca đã trả về.
-- ---------------------------------------------------------------------------
create or replace function undo_live_reconciliation_write(p_write_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  w live_reconciliation_writes;
  v_ids uuid[];
  v_id uuid;
begin
  if coalesce(current_user_role()::text, '') not in ('ceo', 'admin', 'operations') then
    raise exception 'Không có quyền trả về số của ca';
  end if;
  select * into w from live_reconciliation_writes where id = p_write_id for update;
  if not found then
    raise exception 'Không thấy lần ghi này.';
  end if;
  if w.undone_at is not null then
    raise exception 'Lần ghi này đã được trả về rồi.';
  end if;

  -- Chỉ ca mà số đang hiện đúng là số của lần ghi này.
  select coalesce(array_agg(ls.id), '{}') into v_ids
    from live_reconciliation_write_sessions x
    join live_sessions ls on ls.id = x.session_id
   where x.write_id = w.id and ls.reconciled_at = w.written_at and ls.data_source::text = 'tiktok_reconciled';
  if cardinality(v_ids) = 0 then
    raise exception 'Các ca này đã được ghi lại bằng một file khác sau đó. Trả về lần ghi mới nhất trước.';
  end if;

  update live_sessions ls set
    actual_gmv = b.actual_gmv, total_orders = b.total_orders, total_views = b.total_views,
    attributed_items_sold = b.attributed_items_sold, attributed_sku_orders = b.attributed_sku_orders,
    impressions = b.impressions, product_impressions = b.product_impressions, product_clicks = b.product_clicks,
    new_followers = b.new_followers, comments_count = b.comments_count, shares_count = b.shares_count,
    likes_count = b.likes_count, live_duration_minutes = b.live_duration_minutes,
    actual_start_at = b.actual_start_at, actual_end_at = b.actual_end_at, live_room_ids = b.live_room_ids,
    ctr_avg = b.ctr_avg, avg_watch_time_seconds = b.avg_watch_time_seconds,
    data_source = b.data_source, reconciled_at = b.reconciled_at
  from live_reconciliation_write_sessions x
  cross join lateral jsonb_populate_record(null::live_sessions, x.before) b
  where x.write_id = w.id and ls.id = x.session_id and ls.id = any(v_ids);

  update live_session_reports r set atc_count = (x.before->>'atc_count')::int
    from live_reconciliation_write_sessions x
   where x.write_id = w.id and r.session_id = x.session_id and r.session_id = any(v_ids)
     and r.atc_count is distinct from (x.before->>'atc_count')::int;

  -- File giao ca tải lên SAU lần ghi: lúc đó ca đang giữ số file sàn nên chưa tính, giờ phải tính.
  for v_id in
    select s.session_id from session_live_snapshots s
     where s.session_id = any(v_ids) and s.captured_at > w.written_at
  loop
    perform recompute_session_from_snapshot(v_id);
  end loop;

  update live_reconciliation_writes set undone_at = now(), undone_by = auth.uid() where id = w.id;
  update live_reconciliation_batches set applied_at = null where id = w.batch_id and applied_at = w.written_at;
  return cardinality(v_ids);
end;
$$;
revoke all on function undo_live_reconciliation_write(uuid) from public, anon;
grant execute on function undo_live_reconciliation_write(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- File này của kênh nào. File TikTok không có cột tên shop; mã phiên là duy nhất toàn TikTok nên trùng mã = đúng kênh.
-- Mã phiên Shopee do app đặt theo ngày giờ (hai shop mở cùng phút thì trùng) nên ưu tiên mã shop.
-- ---------------------------------------------------------------------------
create or replace function guess_recon_channel(p_platform text, p_room_ids text[], p_shop_id text default null)
returns table (brand_id uuid, hits int, same_shop boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if coalesce(current_user_role()::text, '') not in ('ceo', 'admin', 'operations') then
    raise exception 'Không có quyền xem đối soát';
  end if;
  return query
  with seen as (
    select ls.brand_id, r.room_id
      from session_live_snapshot_rows r
      join session_live_snapshots s on s.id = r.snapshot_id
      join live_sessions ls on ls.id = s.session_id
     where r.room_id = any(p_room_ids) and ls.platform::text = p_platform
    union
    select b.brand_id, r.room_id
      from live_reconciliation_rows r
      join live_reconciliation_batches b on b.id = r.batch_id
     where r.room_id = any(p_room_ids) and b.platform = p_platform
  ),
  shop as (
    select distinct i.brand_id
      from brand_dataraw_imports i
     where p_platform = 'Shopee' and p_shop_id is not null
       and i.report_type::text = 'shopee_live_list' and i.summary->>'shopId' = p_shop_id
  ),
  h as (select seen.brand_id, count(*)::int as n from seen where seen.brand_id is not null group by seen.brand_id)
  select coalesce(h.brand_id, shop.brand_id), coalesce(h.n, 0), shop.brand_id is not null
    from h full join shop on shop.brand_id = h.brand_id
   order by 3 desc, 2 desc;
end;
$$;
revoke all on function guess_recon_channel(text, text[], text) from public, anon;
grant execute on function guess_recon_channel(text, text[], text) to authenticated;

create index if not exists live_reconciliation_rows_room on live_reconciliation_rows (room_id);

-- ---------------------------------------------------------------------------
-- Chốt tự kiểm
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.apply_live_reconciliation(uuid)'::regprocedure);
begin
  if v_def !~ 'log_recon_write' or v_def !~ 'set gmv_after' then
    raise exception '0271: apply_live_reconciliation chưa lưu số cũ';
  end if;
  if v_def !~ 'recon_empty_rows' or v_def !~ 'session_boundary_at\(sh\.session_id\) <= now\(\)' then
    raise exception '0271: apply_live_reconciliation mất chốt của 0230/0231';
  end if;
  if v_def !~ 'live_session_reports \(session_id, atc_count\)' or v_def !~ 'not rr\.excluded' then
    raise exception '0271: apply_live_reconciliation mất phần ATC Shopee hoặc dòng bỏ chọn';
  end if;
end $$;

notify pgrst, 'reload schema';
