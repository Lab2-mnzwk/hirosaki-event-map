-- 巡回・取込バッチの同時実行防止ロック（期限付き）。
-- GitHub Actions・管理画面の手動実行・連打が重なっても、公的サイトへの巡回は同時に1本だけにする。
-- 関数がタイムアウト等で release できなかった場合も locked_until を過ぎれば自動で取り直せる。
begin;
create table if not exists public.job_locks (
  name text primary key,
  holder text not null,
  locked_until timestamptz not null
);
alter table public.job_locks enable row level security;
revoke all on public.job_locks from public, anon, authenticated;
grant select, insert, update, delete on public.job_locks to service_role;

-- 取得できれば true。期限切れのロックは奪い取る。同時呼び出しは行ロックで直列化される。
create or replace function public.try_acquire_job_lock(p_name text, p_holder text, p_ttl_seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  acquired text;
begin
  if p_name is null or length(p_name) not between 1 and 64
     or p_holder is null or length(p_holder) not between 1 and 64
     or p_ttl_seconds is null or p_ttl_seconds < 1 or p_ttl_seconds > 900 then
    raise exception 'invalid job lock request';
  end if;
  insert into public.job_locks as l (name, holder, locked_until)
    values (p_name, p_holder, clock_timestamp() + make_interval(secs => p_ttl_seconds))
  on conflict (name) do update set holder = excluded.holder, locked_until = excluded.locked_until
  where l.locked_until <= clock_timestamp()
  returning holder into acquired;
  return acquired is not null;
end;
$$;

-- 自分が持っているロックだけを解放する（期限切れ後に他者が取り直したロックは消さない）
create or replace function public.release_job_lock(p_name text, p_holder text)
returns void language sql security invoker set search_path = '' as $$
  delete from public.job_locks where name = p_name and holder = p_holder;
$$;

revoke all on function public.try_acquire_job_lock(text, text, integer) from public, anon, authenticated;
revoke all on function public.release_job_lock(text, text) from public, anon, authenticated;
grant execute on function public.try_acquire_job_lock(text, text, integer) to service_role;
grant execute on function public.release_job_lock(text, text) to service_role;
commit;
