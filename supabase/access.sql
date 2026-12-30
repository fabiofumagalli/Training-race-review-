-- IQtraining · ACCESS (run once in Supabase › SQL Editor)
-- 1. New accounts start as "pending": they see nothing until the admin approves them (role -> rider / coach).
-- 2. Riders read only the tracks of their own sessions (their tracks, tracks assigned to them, and tracks of
--    the same day that overlap in time with one of theirs). Coaches and the admin read everything.
-- 3. Riders no longer read other people's profiles (emails): only their own.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
          case when not exists (select 1 from public.profiles) then 'admin' else 'pending' end)
  on conflict (id) do nothing;
  return new;
end $$;

-- allow the new role value if the column has a check constraint
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'profiles_role_check') then
    alter table public.profiles drop constraint profiles_role_check;
  end if;
end $$;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','coach','rider','pending','blocked'));

-- can the signed-in rider see this track?
create or replace function public.can_see_track(t_owner uuid, t_data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() = t_owner
      or coalesce(t_data->>'athlete','') = auth.uid()::text
      or exists (
        select 1 from public.docs m
        where m.coll = 'tracks'
          and (m.owner = auth.uid() or coalesce(m.data->>'athlete','') = auth.uid()::text)
          and m.data->>'day' = t_data->>'day'
          and (m.data->>'tStart')::numeric < (t_data->>'tEnd')::numeric
          and (m.data->>'tEnd')::numeric   > (t_data->>'tStart')::numeric
      )
$$;

drop policy if exists "docs read" on public.docs;
create policy "docs read" on public.docs for select to authenticated
  using (
    public.my_role() in ('admin','coach')
    or (public.my_role() = 'rider' and (coll <> 'tracks' or public.can_see_track(owner, data)))
  );

-- no anonymous reading (in case a public-read policy was added earlier)
drop policy if exists "docs public read" on public.docs;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() in ('admin','coach'));
