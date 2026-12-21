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
