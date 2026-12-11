begin;

create or replace function public.get_step_participant(target_user_number integer, selected_month date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  participant record;
  earliest_day date;
  latest_day date;
  first_day date;
  records jsonb;
begin
  if not public.is_step_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select p.id, p.display_name, t.name as team_name,
    not exists (select 1 from public.admins a where a.user_id = p.id) as can_delete
  into participant
  from public.profiles p
  left join public.teams t on t.id = p.team_id
  where p.user_number = target_user_number;

  if not found then
    return null;
  end if;

  select min(s.day), max(s.day) into earliest_day, latest_day
  from public.steps s where s.user_id = participant.id;

  first_day := date_trunc('month', coalesce(selected_month, latest_day, (now() at time zone 'Asia/Tokyo')::date)::timestamp)::date;
  select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'step_count', s.step_count) order by s.day desc), '[]'::jsonb)
  into records
  from public.steps s
  where s.user_id = participant.id and s.day >= first_day and s.day < first_day + interval '1 month';

  return jsonb_build_object(
    'user_number', target_user_number,
    'display_name', participant.display_name,
    'team_name', participant.team_name,
    'can_delete', participant.can_delete,
    'month', first_day,
    'earliest_month', date_trunc('month', earliest_day::timestamp)::date,
    'records', records
  );
end;
$$;

create or replace function public.delete_step_participant(target_user_number integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
begin
  if not public.is_step_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select u.id into target_id
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.user_number = target_user_number
  for update of u;

  if not found then
    return false;
  end if;

  if exists (select 1 from public.admins a where a.user_id = target_id) then
    raise exception 'Administrator accounts are protected' using errcode = '42501';
  end if;

  delete from auth.users where id = target_id;
  return found;
end;
$$;

revoke all on function public.get_step_participant(integer, date), public.delete_step_participant(integer)
  from public, anon, authenticated;
grant execute on function public.get_step_participant(integer, date), public.delete_step_participant(integer)
  to authenticated;

notify pgrst, 'reload schema';

commit;
