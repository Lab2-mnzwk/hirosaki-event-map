-- 単発投稿と下書き解析の送信枠。生のIPや投稿本文は保存しない。
begin;
create table if not exists public.submission_limits (
  bucket text primary key,
  hits integer not null,
  expires_at timestamptz not null
);
create index if not exists submission_limits_expiry on public.submission_limits (expires_at);
alter table public.submission_limits enable row level security;
revoke all on public.submission_limits from public, anon, authenticated;
grant select, insert, update, delete on public.submission_limits to service_role;

create or replace function public.consume_submission_limit(p_bucket text, p_limit integer)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz := statement_timestamp();
  accepted integer;
  expiry timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 or length(p_bucket) <> 64 then
    raise exception 'invalid submission limit';
  end if;
  delete from public.submission_limits where expires_at <= t and bucket <> p_bucket;
  -- 同じキーの同時リクエストは行ロック下で判定。拒否しても有効期限は延長しない。
  insert into public.submission_limits as b (bucket, hits, expires_at)
    values (p_bucket, 1, t + interval '10 minutes')
  on conflict (bucket) do update set
    hits = case when b.expires_at <= t then 1 else b.hits + 1 end,
    expires_at = case when b.expires_at <= t then excluded.expires_at else b.expires_at end
  where b.expires_at <= t or b.hits < p_limit
  returning hits into accepted;
  if accepted is not null then return 0; end if;
  select expires_at into expiry from public.submission_limits where bucket = p_bucket;
  return greatest(1, ceil(extract(epoch from expiry - t))::integer);
end;
$$;
revoke all on function public.consume_submission_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_submission_limit(text, integer) to service_role;
commit;
