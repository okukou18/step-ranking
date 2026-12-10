begin;

create table public.teams (
  id bigint generated always as identity primary key,
  name text not null unique check (name = btrim(name) and char_length(name) between 1 and 50)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),
  team_id bigint references public.teams(id) on delete set null
);

create index profiles_team_id_idx on public.profiles(team_id);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.settings (
  id boolean primary key default true check (id),
  daily_goal integer not null check (daily_goal between 1 and 1000000)
);
insert into public.settings (daily_goal) values (10000);

create table public.steps (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  step_count integer not null check (step_count between 0 and 1000000),
  primary key (user_id, day)
);
create index steps_day_idx on public.steps(day);

create function public.create_step_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 50), ''), '参加者'));
  return new;
end;
$$;

create trigger create_step_profile_after_signup
after insert on auth.users for each row execute function public.create_step_profile();

insert into public.profiles (id, display_name)
select id, coalesce(nullif(left(btrim(raw_user_meta_data ->> 'display_name'), 50), ''), '参加者')
from auth.users on conflict (id) do nothing;

create function public.is_step_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.admins where user_id = (select auth.uid()));
$$;

create function public.team_ranking(selected_day date)
returns table (team_id bigint, team_name text, total_steps bigint, recorded_members bigint, team_rank bigint)
language sql stable security definer set search_path = ''
as $$
  with totals as (
    select t.id, t.name, coalesce(sum(s.step_count), 0) as total, count(s.user_id) as recorded
    from public.teams t
    left join public.profiles p on p.team_id = t.id
    left join public.steps s on s.user_id = p.id and s.day = selected_day
    where (select auth.uid()) is not null
    group by t.id, t.name
  )
  select id, name, total, recorded, rank() over (order by total desc)
  from totals
  order by total desc, name, id;
$$;

alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.settings enable row level security;
alter table public.steps enable row level security;

revoke all on public.teams, public.profiles, public.admins, public.settings, public.steps from public, anon, authenticated;
grant select, insert on public.teams to authenticated;
grant usage on sequence public.teams_id_seq to authenticated;
grant select on public.profiles, public.settings to authenticated;
grant update (team_id) on public.profiles to authenticated;
grant update (daily_goal) on public.settings to authenticated;
grant select, insert, update on public.steps to authenticated;
revoke all on function public.create_step_profile(), public.is_step_admin(), public.team_ranking(date) from public, anon, authenticated;
grant execute on function public.is_step_admin(), public.team_ranking(date) to authenticated;

create policy teams_read on public.teams for select to authenticated using (true);
create policy teams_admin_insert on public.teams for insert to authenticated with check ((select public.is_step_admin()));
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_step_admin()));
create policy profiles_admin_update on public.profiles for update to authenticated
  using ((select public.is_step_admin())) with check ((select public.is_step_admin()));
create policy settings_read on public.settings for select to authenticated using (true);
create policy settings_admin_update on public.settings for update to authenticated
  using ((select public.is_step_admin())) with check ((select public.is_step_admin()));
create policy steps_read on public.steps for select to authenticated using (user_id = (select auth.uid()));
create policy steps_insert on public.steps for insert to authenticated
  with check (user_id = (select auth.uid()) and day <= (now() at time zone 'Asia/Tokyo')::date);
create policy steps_update on public.steps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and day <= (now() at time zone 'Asia/Tokyo')::date);

commit;
