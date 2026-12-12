begin;

create table if not exists public.step_visits (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.step_visits enable row level security;
revoke all on public.step_visits from public, anon, authenticated;

-- Only the server chooses the account and the date. No visit times or devices are stored.
create or replace function public.record_step_visit()
returns void
language sql security definer set search_path = ''
as $$
  insert into public.step_visits (user_id, day)
  values (auth.uid(), (now() at time zone 'Asia/Tokyo')::date)
  on conflict do nothing;
$$;

create or replace function public.get_step_visits(selected_day date)
returns table (user_number integer, visited boolean, last_visit date)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_step_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return query
    select p.user_number, bool_or(v.day = selected_day), max(v.day)
    from public.step_visits v
    join public.profiles p on p.id = v.user_id
    group by p.user_number;
end;
$$;

-- Page by participant and date, including days explicitly recorded as zero.
create or replace function public.get_step_export(
  start_day date, end_day date, after_user integer, after_day date
)
returns table (user_number integer, team_name text, day date, step_count integer, daily_goal integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_step_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return query
    select p.user_number, t.name, s.day, s.step_count, g.daily_goal
    from public.profiles p
    join public.steps s on s.user_id = p.id
    left join public.teams t on t.id = p.team_id
    cross join public.settings g
    where (start_day is null or s.day >= start_day) and s.day <= end_day
      and (after_user is null or (p.user_number, s.day) > (after_user, after_day))
    order by p.user_number, s.day
    limit 500;
end;
$$;

revoke all on function public.record_step_visit(), public.get_step_visits(date),
  public.get_step_export(date, date, integer, date) from public, anon, authenticated;
grant execute on function public.record_step_visit(), public.get_step_visits(date),
  public.get_step_export(date, date, integer, date) to authenticated;

notify pgrst, 'reload schema';
commit;
