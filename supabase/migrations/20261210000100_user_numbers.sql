begin;

alter table public.profiles
  add column if not exists user_number integer generated always as identity unique;

revoke all on sequence public.profiles_user_number_seq from public, anon, authenticated;
grant select (id, user_number) on public.profiles to service_role;

commit;
