-- IQtraining · TEAMS (run once in Supabase › SQL Editor, after setup.sql)
-- Each account and every piece of data belongs to a team. Riders and coaches see only their team;
-- the admin sees every team. Existing data and accounts stay in the main team (team = null).
-- New accounts join a team through its join link (…/iqtraining.html?join=CODE); without a link they go to the main team.

alter table public.profiles add column if not exists team text;
alter table public.docs     add column if not exists team text;

create table if not exists public.teams (
  name text primary key,
  code text unique not null,
  created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
drop policy if exists "teams admin" on public.teams;
create policy "teams admin" on public.teams for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

create or replace function public.my_team() returns text
language sql stable security definer set search_path = public as $$
  select team from public.profiles where id = auth.uid()
$$;

create or replace function public.same_team(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(),'') = 'admin' or coalesce(t,'') = coalesce(public.my_team(),'')
$$;

-- new accounts: team from the join code they signed up with
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role, team)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)),
          case when not exists (select 1 from public.profiles) then 'admin' else 'rider' end,
          (select name from public.teams where code = nullif(new.raw_user_meta_data->>'join','')));
  return new;
end $$;

-- only the admin can change roles and teams
create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.team is distinct from old.team)
     and coalesce(public.my_role(),'') <> 'admin' then
    raise exception 'only the admin can change roles and teams';
  end if;
  return new;
end $$;

-- every document is stamped with the writer's team (the admin chooses it explicitly)
create or replace function public.docs_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(),'') <> 'admin' then
    if tg_op = 'INSERT' then new.team := public.my_team(); else new.team := old.team; end if;
  end if;
  return new;
end $$;
drop trigger if exists docs_team on public.docs;
create trigger docs_team before insert or update on public.docs
  for each row execute function public.docs_team();

drop policy if exists "docs read" on public.docs;
create policy "docs read" on public.docs for select to authenticated
  using (public.my_role() in ('admin','coach','rider') and public.same_team(team));

drop policy if exists "docs insert" on public.docs;
create policy "docs insert" on public.docs for insert to authenticated
  with check (owner = auth.uid() and public.my_role() in ('admin','coach','rider') and public.same_team(team));

drop policy if exists "docs update" on public.docs;
create policy "docs update" on public.docs for update to authenticated
  using (public.same_team(team) and (owner = auth.uid() or public.my_role() in ('admin','coach')
         or (coll in ('config','days') and public.my_role() = 'rider')));

drop policy if exists "docs delete" on public.docs;
create policy "docs delete" on public.docs for delete to authenticated
  using (public.same_team(team) and ((owner = auth.uid() and public.my_role() in ('admin','coach','rider'))
         or public.my_role() in ('admin','coach')));

-- people see the profiles of their own team only (the admin sees everyone)
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.same_team(team));
