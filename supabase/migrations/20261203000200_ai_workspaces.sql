-- Private and team-shared AI conversations. BYOK credentials are never stored here.
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  team_id uuid references public.teams (id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_conversations_title_length check (char_length(title) between 1 and 120)
);
create index if not exists ai_conversations_owner_recent_idx on public.ai_conversations (owner_id, updated_at desc) where team_id is null;
create index if not exists ai_conversations_team_recent_idx on public.ai_conversations (team_id, updated_at desc) where team_id is not null;

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'status')),
  content text not null,
  provider text,
  mentions uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  constraint ai_messages_content_length check (char_length(content) <= 120000),
  constraint ai_messages_mention_limit check (cardinality(mentions) <= 10)
);
create index if not exists ai_messages_conversation_created_idx on public.ai_messages (conversation_id, created_at);

create or replace function private.can_access_ai_conversation(target_conversation uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.ai_conversations c
    where c.id = target_conversation
      and ((c.team_id is null and c.owner_id = auth.uid())
        or (c.team_id is not null and private.is_team_member(c.team_id)))
  );
$$;
revoke all on function private.can_access_ai_conversation(uuid) from public, anon;
grant execute on function private.can_access_ai_conversation(uuid) to authenticated;

create or replace function private.touch_ai_conversation_from_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;
revoke all on function private.touch_ai_conversation_from_message() from public, anon, authenticated;
drop trigger if exists ai_messages_touch_conversation on public.ai_messages;
create trigger ai_messages_touch_conversation after insert or update on public.ai_messages
for each row execute function private.touch_ai_conversation_from_message();

create or replace function private.validate_ai_message_mentions()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  target_team uuid;
begin
  select team_id into target_team from public.ai_conversations where id = new.conversation_id;
  if cardinality(new.mentions) > 0 and (
    target_team is null
    or exists (
      select 1 from unnest(new.mentions) as mentioned(user_id)
      where not private.is_team_member(target_team)
         or not exists (select 1 from public.team_members member where member.team_id = target_team and member.user_id = mentioned.user_id)
    )
  ) then
    raise exception 'Mentions must point to a member of this team chat';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_ai_message_mentions() from public, anon, authenticated;
drop trigger if exists ai_messages_validate_mentions on public.ai_messages;
create trigger ai_messages_validate_mentions before insert or update on public.ai_messages
for each row execute function private.validate_ai_message_mentions();

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

create policy "people can read their private or team conversations"
on public.ai_conversations for select to authenticated
using (
  (team_id is null and owner_id = (select auth.uid()))
  or (team_id is not null and private.is_team_member(team_id))
);
create policy "people create a private chat or a chat for their team"
on public.ai_conversations for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and (team_id is null or private.is_team_member(team_id))
);
create policy "team members can rename shared chats and owners can rename their private chats"
on public.ai_conversations for update to authenticated
using (
  (team_id is null and owner_id = (select auth.uid()))
  or (team_id is not null and private.is_team_member(team_id))
)
with check (
  ((team_id is null and owner_id = (select auth.uid()))
    or (team_id is not null and private.is_team_member(team_id)))
);
create policy "owners can remove their chats"
on public.ai_conversations for delete to authenticated
using (owner_id = (select auth.uid()));

create policy "members can read messages in chats they can access"
on public.ai_messages for select to authenticated
using (private.can_access_ai_conversation(conversation_id));
create policy "signed in members can add messages to chats they can access"
on public.ai_messages for insert to authenticated
with check (user_id = (select auth.uid()) and private.can_access_ai_conversation(conversation_id));
create policy "authors can update their own assistant status"
on public.ai_messages for update to authenticated
using (user_id = (select auth.uid()) and private.can_access_ai_conversation(conversation_id))
with check (user_id = (select auth.uid()) and private.can_access_ai_conversation(conversation_id));

revoke all on public.ai_conversations, public.ai_messages from public, anon;
grant select, insert, delete on public.ai_conversations to authenticated;
grant update (title) on public.ai_conversations to authenticated;
grant select, insert, update on public.ai_messages to authenticated;

-- Realtime lets other team members see a prompt as it arrives and the response
-- when the active provider finishes. Row-level security remains in force.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ai_messages') then
      alter publication supabase_realtime add table public.ai_messages;
    end if;
  end if;
end;
$$;
