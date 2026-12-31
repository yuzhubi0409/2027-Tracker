create table if not exists public.practice_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_date date not null,
  activity text not null check (activity in ('ballet', 'coding')),
  hours numeric(4, 2) not null check (hours > 0 and hours <= 24),
  primary key (user_id, entry_date, activity)
);

alter table public.practice_logs enable row level security;

drop policy if exists "Users can manage their own practice logs" on public.practice_logs;
create policy "Users can manage their own practice logs"
  on public.practice_logs
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.practice_logs from anon;
grant select, insert, update, delete on public.practice_logs to authenticated;
