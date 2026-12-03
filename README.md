# DualState

DualState is a team workspace for profiles, groups, and project collaboration. The first web release makes team membership and onboarding clear: sign in with GitHub, create a team, fill in your profile, and invite the people you work with.

## What’s here

- A dark, responsive landing page with an interactive pointer glow, product sections, FAQ, and plan comparison.
- GitHub OAuth through Supabase Auth. The app exposes GitHub sign-in only.
- Editable member profiles, including a display name, username, role line, bio, and GitHub avatar.
- Multiple teams, owner/admin/member roles, member directories, and team settings.
- Shareable, single-use team invitations. The token is stored as a SHA-256 hash and expires after seven days.
- Supabase Row Level Security on every public table.

The pricing page is a presentation only. Checkout and subscription billing have not been connected. Invitations create links; they do not send email.

## Run locally

Use Node.js 24 or newer.

    npm ci
    Copy-Item .env.example .env.local
    npm run dev

Open http://localhost:3000. Put the Supabase project URL and publishable key in .env.local before signing in.

## Supabase setup

The migration is in supabase/migrations/20261203000100_profiles_teams_invites.sql. Apply it to the DualState project using the Supabase dashboard SQL editor or the Supabase CLI.

Create a GitHub OAuth App and set its authorization callback URL to:

    https://gziorzotbgxtkikoamfv.supabase.co/auth/v1/callback

In Supabase Authentication settings, enable the GitHub provider and save the OAuth app’s client ID and client secret. Set the project Site URL to your app URL and add local and deployed app URLs to the allowed redirect list. Disable any other sign-in providers if GitHub is the only method you want available to the project.

The app needs these browser-safe build variables:

    VITE_SUPABASE_URL=https://gziorzotbgxtkikoamfv.supabase.co
    VITE_SUPABASE_PUBLISHABLE_KEY=your-sb_publishable-key

The publishable key is meant for browser code. Do not put a Supabase secret or service-role key in a VITE variable.

## Deploy to Vercel

Vercel uses the Container runtime selected in vercel.json. The root Dockerfile builds the Vite app into apps/web/dist and serves it with Vite Preview on Vercel’s PORT. Vite Preview handles client-side routes, while the production hostname is allowlisted in apps/web/vite.config.ts.

Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the Vercel project’s Production and Preview environments, then redeploy. Add the deployed domain to Supabase Auth’s allowed redirect URLs.

## Team invitations

Owners and admins can create an invite link and choose Member or Admin. An invite may optionally be limited to one email address. The team owner or admin copies the link and sends it privately. Accepting it requires GitHub sign-in and adds the signed-in person to the invited team.

## Useful commands

    npm run dev
    npm run typecheck
    npm run build
    npm run preview

See ARCHITECTURE.md, DESIGN_SYSTEM.md, SECURITY.md, and OPERATIONS.md for implementation and deployment notes.
