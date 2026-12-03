# Architecture

The current web app is a React and TypeScript single-page application built with Vite. It is deployed as static assets. Browser authentication and data access use the Supabase JavaScript client with a publishable key.

## Identity and profiles

Supabase Auth owns identity and GitHub OAuth sessions. A database trigger creates a public.profiles row for each new auth user and seeds display name and avatar from provider metadata. Those values are editable profile details only; authorization never relies on user-editable metadata.

The browser requests a GitHub OAuth session with PKCE and returns to the current app URL. Only a GitHub sign-in action is exposed by the UI. The Supabase project’s provider settings still need a GitHub OAuth client ID and secret.

## Teams and permissions

public.teams stores a team and its owner. A database trigger adds the owner to public.team_members. Membership roles are owner, admin, and member. The owner manages team details. Owners and admins can issue invitations, update eligible member roles, and remove members.

public.team_invites stores a random invitation token’s SHA-256 hash, optional recipient email, role, expiry, and acceptance time. The raw token stays in the copied invite URL and browser memory. public.accept_team_invite is an invoker wrapper around a narrowly scoped helper in the unexposed private schema. The helper requires an authenticated user, checks expiry and any email restriction, then records membership.

## Row level security

RLS is enabled on profiles, teams, team members, and invitations. Helper functions in private check membership and roles without exposing team rows to other users. The private schema is not part of the Supabase Data API exposed schema list. The public invite wrapper is granted only to authenticated.

## Deliberate limits

The current app does not include project Git state management, team email delivery, Stripe checkout, paid subscription records, or background billing events. The landing page’s plan cards are informational until a payment provider is configured and connected.
