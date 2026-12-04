create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique,
  full_name text not null default '',
  headline text not null default '',
  bio text not null default '',
  avatar_url text,
  github_username text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username is null or username ~ '^[a-zA-Z0-9_]{2,32}$'),
  constraint profiles_headline_length check (char_length(headline) <= 80),
  constraint profiles_bio_length check (char_length(bio) <= 500)
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  name text not null,
  slug text not null unique,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teams_name_length check (char_length(name) between 2 and 64),
  constraint teams_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  constraint teams_description_length check (char_length(description) <= 280)
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create unique index if not exists team_members_single_owner
  on public.team_members (team_id) where role = 'owner';
create index if not exists team_members_user_idx on public.team_members (user_id, joined_at desc);

create table if not exists public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  invited_by uuid not null references public.profiles (id) on delete restrict,
  email text,
  role text not null default 'member' check (role in ('admin', 'member')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint team_invites_email_format check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
create index if not exists team_invites_team_idx on public.team_invites (team_id, created_at desc);

create or replace function private.is_team_member(target_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.team_members m
    where m.team_id = target_team and m.user_id = auth.uid()
  );
$$;

create or replace function private.is_team_admin(target_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.team_members m
    where m.team_id = target_team and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  );
$$;

create or replace function private.is_team_owner(target_team uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.team_members m
    where m.team_id = target_team and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

create or replace function private.are_teammates(target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.team_members mine
    join public.team_members theirs on theirs.team_id = mine.team_id
    where mine.user_id = auth.uid() and theirs.user_id = target_user
  );
$$;

create or replace function private.touch_updated_at()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.create_team_owner_membership()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() <> new.owner_id then
    raise exception 'Team owner must match the signed-in user';
  end if;
  insert into public.team_members (team_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create or replace function private.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, avatar_url, github_username)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), ''),
    nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
    nullif(new.raw_user_meta_data ->> 'user_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.accept_team_invite(invite_token_hash text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  invite public.team_invites%rowtype;
  current_email text;
begin
  if current_user_id is null then
    raise exception 'Sign in with your DualState account before accepting an invitation';
  end if;

  select * into invite
  from public.team_invites
  where token_hash = invite_token_hash and accepted_at is null and expires_at > now()
  for update;
  if not found then
    raise exception 'This invitation is invalid, expired, or already used';
  end if;

  select lower(u.email) into current_email from auth.users u where u.id = current_user_id;
  if invite.email is not null and lower(invite.email) <> coalesce(current_email, '') then
    raise exception 'This invitation was sent to a different email address';
  end if;

  insert into public.team_members (team_id, user_id, role)
  values (invite.team_id, current_user_id, invite.role)
  on conflict (team_id, user_id) do nothing;
  update public.team_invites set accepted_at = now() where id = invite.id;
  return invite.team_id;
end;
$$;

revoke all on function private.is_team_member(uuid) from public, anon;
revoke all on function private.is_team_admin(uuid) from public, anon;
revoke all on function private.is_team_owner(uuid) from public, anon;
revoke all on function private.are_teammates(uuid) from public, anon;
revoke all on function private.touch_updated_at() from public, anon, authenticated;
revoke all on function private.create_team_owner_membership() from public, anon, authenticated;
revoke all on function private.create_profile_for_new_user() from public, anon, authenticated;
revoke all on function private.accept_team_invite(text) from public, anon;
grant execute on function private.is_team_member(uuid) to authenticated;
grant execute on function private.is_team_admin(uuid) to authenticated;
grant execute on function private.is_team_owner(uuid) to authenticated;
grant execute on function private.are_teammates(uuid) to authenticated;
grant execute on function private.accept_team_invite(text) to authenticated;

create or replace function public.accept_team_invite(invite_token_hash text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.accept_team_invite(invite_token_hash); $$;
revoke all on function public.accept_team_invite(text) from public, anon;
grant execute on function public.accept_team_invite(text) to authenticated;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function private.touch_updated_at();
drop trigger if exists teams_touch_updated_at on public.teams;
create trigger teams_touch_updated_at before update on public.teams
for each row execute function private.touch_updated_at();
drop trigger if exists teams_add_owner_membership on public.teams;
create trigger teams_add_owner_membership after insert on public.teams
for each row execute function private.create_team_owner_membership();
drop trigger if exists auth_user_profile on auth.users;
create trigger auth_user_profile after insert on auth.users
for each row execute function private.create_profile_for_new_user();

insert into public.profiles (id, full_name, avatar_url, github_username)
select
  u.id,
  coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), ''),
  nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
  nullif(u.raw_user_meta_data ->> 'user_name', '')
from auth.users u
on conflict (id) do nothing;

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

create policy "profiles are visible to self and teammates"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or private.are_teammates(id));
create policy "users update their own profile"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "team members can read their teams"
on public.teams for select to authenticated
using (private.is_team_member(id));
create policy "users create teams for themselves"
on public.teams for insert to authenticated
with check (owner_id = (select auth.uid()));
create policy "owners update their teams"
on public.teams for update to authenticated
using (private.is_team_owner(id))
with check (private.is_team_owner(id) and owner_id = (select auth.uid()));
create policy "owners delete their teams"
on public.teams for delete to authenticated
using (private.is_team_owner(id));

create policy "team members can read their roster"
on public.team_members for select to authenticated
using (private.is_team_member(team_id));
create policy "managers can update member roles"
on public.team_members for update to authenticated
using (private.is_team_admin(team_id) and role <> 'owner')
with check (private.is_team_admin(team_id) and role in ('admin', 'member'));
create policy "managers or members can leave a team"
on public.team_members for delete to authenticated
using (role <> 'owner' and (user_id = (select auth.uid()) or private.is_team_admin(team_id)));

create policy "managers can read team invitations"
on public.team_invites for select to authenticated
using (private.is_team_admin(team_id));
create policy "managers can issue team invitations"
on public.team_invites for insert to authenticated
with check (
  private.is_team_admin(team_id)
  and invited_by = (select auth.uid())
  and role in ('admin', 'member')
);
create policy "managers can revoke team invitations"
on public.team_invites for delete to authenticated
using (private.is_team_admin(team_id));

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, delete on public.team_members to authenticated;
grant update (role) on public.team_members to authenticated;
revoke all on public.profiles, public.teams, public.team_members, public.team_invites from public, anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, update (role), delete on public.team_members to authenticated;
grant select, insert, delete on public.team_invites to authenticated;
