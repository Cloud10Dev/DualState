-- Keep the existing automatic-RLS DDL event trigger, but do not expose its
-- security-definer function as a PostgREST RPC to anonymous or signed-in users.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
