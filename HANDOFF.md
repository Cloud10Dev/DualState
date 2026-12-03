# Developer handoff

The repository branch initially contained documentation and configuration but no application source. This handoff describes the app added in the current implementation.

## Implemented

- Vite, React, TypeScript, responsive landing page and workspace.
- DualState brand colors, supplied logo variants, and brand fonts.
- Supabase GitHub OAuth client flow.
- Profile editing and team directory.
- Team creation, owner/admin/member roles, invite links, role updates, and member removal.
- Supabase migration for profiles, teams, memberships, and invitations, with RLS and private authorization helpers.
- Vercel static deployment configuration.

## Setup still required

1. Apply supabase/migrations/20261203000100_profiles_teams_invites.sql to the DualState Supabase project.
2. Create a GitHub OAuth App and enter its Client ID and secret in Supabase Auth settings.
3. Set the Supabase Site URL and allowed redirect URLs.
4. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Vercel.
5. Connect a payment provider before advertising paid subscriptions as available.

The frontend only presents GitHub sign-in, but the Supabase provider configuration must also disable any other providers if GitHub-only access is required.

## Known product boundaries

- Invite links can optionally be email-restricted, but are copied manually and are not emailed.
- Pricing cards do not initiate checkout or create billing records.
- Git-backed project states, code editing, analysis, Pip, and preview workflows described by older planning documents are not present in the source files of this branch.

## Build

npm run build currently completes with Vite and TypeScript.
