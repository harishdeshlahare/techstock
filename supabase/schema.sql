create table if not exists public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  role text not null default 'user' check (role in ('admin', 'user')),
  allowed_tabs text[] not null default array['home']::text[],
  constraint user_profiles_tabs_allowed check (
    allowed_tabs <@ array[
      'home', 'chart', 'ideas', 'report', 'history', 'paper', 'options', 'forex-crypto'
    ]::text[]
    and allowed_tabs @> array['home']::text[]
  )
);

alter table public.user_profiles enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.create_user_profile() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;

drop trigger if exists create_user_profile_after_auth_insert on auth.users;
create trigger create_user_profile_after_auth_insert
  after insert on auth.users
  for each row execute function public.create_user_profile();

drop trigger if exists update_user_profile_after_auth_email_change on auth.users;
create trigger update_user_profile_after_auth_email_change
  after update of email on auth.users
  for each row execute function public.create_user_profile();

insert into public.user_profiles (id, email)
select id, email
from auth.users
where email is not null
on conflict (id) do update set email = excluded.email;

drop policy if exists "Users read own profile and admins read all" on public.user_profiles;
create policy "Users read own profile and admins read all"
  on public.user_profiles
  for select
  to authenticated
  using ((select auth.uid()) = id or (select public.is_admin()));

drop policy if exists "Admins update user tab access" on public.user_profiles;
create policy "Admins update user tab access"
  on public.user_profiles
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on table public.user_profiles from anon, authenticated;
grant select on table public.user_profiles to authenticated;
grant update (allowed_tabs) on table public.user_profiles to authenticated;
