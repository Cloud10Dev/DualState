# Architecture

The web app is a React and TypeScript single-page application built with Vite. It contains a public landing/profile/team area and an integrated repository workspace. The same-origin Fastify API serves the built UI and `/api` endpoints. The API reads the current Supabase access token from each request, including event-stream connections.

## Identity and profiles

Supabase Auth owns identity and GitHub OAuth sessions. A database trigger creates a public.profiles row for each new auth user and seeds display name and avatar from provider metadata. Those values are editable profile details only; authorization never relies on user-editable metadata.

The browser requests a GitHub OAuth session with PKCE and returns to the current app URL. Only a GitHub sign-in action is exposed by the UI. The Supabase project’s provider settings still need a GitHub OAuth client ID and secret.

## Teams and permissions

public.teams stores a team and its owner. A database trigger adds the owner to public.team_members. Membership roles are owner, admin, and member. The owner manages team details. Owners and admins can issue invitations, update eligible member roles, and remove members.

public.team_invites stores a random invitation token’s SHA-256 hash, optional recipient email, role, expiry, and acceptance time. The raw token stays in the copied invite URL and browser memory. public.accept_team_invite is an invoker wrapper around a narrowly scoped helper in the unexposed private schema. The helper requires an authenticated user, checks expiry and any email restriction, then records membership.

## Row level security

RLS is enabled on profiles, teams, team members, and invitations. Helper functions in private check membership and roles without exposing team rows to other users. The private schema is not part of the Supabase Data API exposed schema list. The public invite wrapper is granted only to authenticated.

## Repository workspace

The API uses the Supabase token only to verify identity. It checks project permissions against its own runtime grants; a valid login alone grants no repository access. Workspace administration is configured by the Supabase subject allow list, and members are explicitly linked or invited to projects. The current API stores Git repositories, states, revisions, approvals, Yjs drafts, presence, activity, and Pip records in Git worktrees and local SQLite files under `DUALSTATE_DATA`.

GitHub public import uses HTTPS Git access. Private repository browsing and pull request publication require a separately installed GitHub App with narrow repository permissions. Supabase GitHub OAuth sign-in does not grant GitHub App access. The API's same-origin `/api` contract, authorization roles, conflict behavior, and error responses are documented in [the frontend integration contract](docs/FRONTEND_INTEGRATION_CONTRACT.md).

## Deliberate limits

Pip evaluates repository findings and team tasks but does not execute a coding agent or invoke an AI provider. There is no BYOK model invocation or subscription/billing API. Vite runtime previews are detected as unavailable; static HTML previews are supported. Candidate checks need the separately deployed isolated runner. Automatic merging is not implemented: an authorized maintainer approves a current candidate after configured required checks pass, and the API advances the stable Git state. The API's SQLite and Git data need durable storage and a single API process; Vercel container filesystem writes are suitable only for short-lived preview data, not persistent collaboration state.
