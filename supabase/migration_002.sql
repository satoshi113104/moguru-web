-- Moguru 2回目の変更：閉店予定時刻・出店場所の履歴
-- （何回実行しても大丈夫な書き方です）

-- 出店記録に「閉店予定時刻」を追加（自動終了はこの30分後）
alter table public.sessions add column if not exists planned_end_at timestamptz;

-- 出店場所の履歴（お店ごと・最大30件。名前が同じでも場所が違えば別の行）
create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  lat double precision not null,
  lng double precision not null,
  use_count integer not null default 1,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists places_store on public.places (store_id, use_count desc, last_used_at desc);

alter table public.places enable row level security;
grant select, insert, update, delete on public.places to authenticated;

-- 履歴は本人だけが読み書きできる（お客さんには見せない）
drop policy if exists places_owner on public.places;
create policy places_owner on public.places for all to authenticated
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()));
