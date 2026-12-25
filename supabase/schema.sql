-- Hibi Note のデータの保存場所（Supabase の SQL Editor に貼り付けて、実行します）
--
-- ユーザー1人につき1行。予定・ToDo・日記・達成記録は、まとめて data（JSON）に入ります。

create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 「本人だけが見られる・書ける」ルール（RLS）を有効にする
alter table public.user_data enable row level security;

-- ログインしている人（authenticated）が、この表を使える権限を与える
-- （ログインしていない人（anon）には、与えない）
-- ※ 新しい Supabase では、この権限が自動では付かないことがあるため、明示しておく。
--   使える行は、下の RLS のルールで「本人の行だけ」に絞られる。
grant select, insert, update, delete on public.user_data to authenticated;

-- すでに同じ名前のルールがあっても、やり直せるようにする
drop policy if exists "own data: select" on public.user_data;
drop policy if exists "own data: insert" on public.user_data;
drop policy if exists "own data: update" on public.user_data;
drop policy if exists "own data: delete" on public.user_data;

-- ログインしている本人（auth.uid()）の行だけを、見る・足す・直す・消せる
create policy "own data: select" on public.user_data
  for select to authenticated using (auth.uid() = user_id);

create policy "own data: insert" on public.user_data
  for insert to authenticated with check (auth.uid() = user_id);

create policy "own data: update" on public.user_data
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own data: delete" on public.user_data
  for delete to authenticated using (auth.uid() = user_id);

-- ===== 退会（本人のアカウントと、データをすべて削除する） =====
-- 画面からは、ログイン用のアカウント（auth.users）を直接は消せないため、
-- 「ログインしている本人のアカウントだけを消す」命令を用意する。
-- アカウントを消すと、user_data の行も一緒に消える（上の on delete cascade）。
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

-- ログインしている人だけが、この命令を使える
revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- ===== 退会済みかどうかを確かめる =====
-- ほかの端末でログインしたままのときに、「このアカウントは退会済みです」と出すための命令。
-- アカウントの目印（推測できない長いID）を渡すと、そのアカウントがまだあるかだけを返す。
-- ログインが切れた端末からも確かめるため、ログインしていない人（anon）も使える。
create or replace function public.account_exists(account_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users where id = account_id);
$$;

revoke all on function public.account_exists(uuid) from public;
grant execute on function public.account_exists(uuid) to anon, authenticated;
