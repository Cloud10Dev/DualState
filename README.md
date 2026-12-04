# DualState

DualState is a shared workspace for people building in the same GitHub repository. Teams organize people; projects grant access to repositories; independent states let contributors work side by side; review candidates combine changes before an approved integration advances the stable state.

## What is connected

- GitHub and Google browser sign-in through Supabase Auth using PKCE, plus passwordless email sign-in links. Provider credentials and redirect URLs must be configured in Supabase before sign-in works.
- Supabase profiles, teams, team roles, expiring invitation links, and private or team-shared AI chats, protected by Row Level Security.
- A same-origin API that checks current Supabase access tokens and separate project grants. A signed-in person does not automatically have access to a code project.
- Public GitHub/GitLab import and private GitHub repositories through an installed GitHub App. Publishing a reviewed candidate as a pull request needs the app's write permissions.
- Repository states, revision-aware file saves, shared Yjs drafts and presence, file history and comparisons, activity, static previews, impact analysis, Pip findings and tasks, integration review, and approval.
- Optional isolated candidate checks through the separate runner service.

The API stores repositories, project grants, shared drafts, and activity in a local data directory. Supabase stores account profiles and teams; it does not store repository state. Vercel deployments can be used as short-lived previews, but their function filesystem is not a durable workspace store. Use a single long-running API host with a persistent disk for staging collaboration data. Local Docker Compose mounts a persistent `/data` volume.

## Product limits

The AI builder sends BYOK requests directly from the browser to OpenAI, Anthropic, OpenRouter, xAI, or Google. It can use one selected repository file as context and prepare an explicitly approved single-file workspace draft. It does not yet run a multi-step tool agent, edit multiple files in one operation, provide billing or subscription checkout, serve a live Vite preview, or automatically merge changes. The established repository workspace still provides the review, checks, preview, comparison, and GitHub publishing flows described in [the integration contract](docs/FRONTEND_INTEGRATION_CONTRACT.md).

## Run locally

Use Node.js 24 and npm. From PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:3000`. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to `.env` for browser sign-in. Set the Supabase API variables below to use Supabase-authenticated project access. The Vite server proxies `/api` to the API on port 3001.

## Supabase setup

The target project is `gziorzotbgxtkikoamfv` (`https://gziorzotbgxtkikoamfv.supabase.co`). The migration `supabase/migrations/20261203000100_profiles_teams_invites.sql` is already applied there and defines profiles, teams, memberships, and invitations with RLS.

The app starts GitHub or Google OAuth with Supabase Auth using PKCE, or sends a passwordless email link with `signInWithOtp`. Each method returns to the current app origin (`http://localhost:3000/` locally). Invite links preserve their code in the query string, for example `/?invite=<code>`.

Create a GitHub OAuth App (for example, `DualState Staging`) with these settings:

```text
Application name: DualState Staging
Homepage URL: https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app
Authorization callback URL: https://gziorzotbgxtkikoamfv.supabase.co/auth/v1/callback
```

In Supabase Authentication → Sign In / Providers, enable GitHub and Google and enter the matching provider credentials. Use the Supabase callback URL above in each provider's OAuth app; Supabase then returns the browser to the app URL. Enable Email for passwordless sign-in and configure the email template to send a confirmation link.

In Supabase Authentication → URL Configuration, set the staging Site URL to:

```text
https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app/
```

Add these Redirect URLs for local development and the existing staging preview:

```text
http://localhost:3000/**
http://127.0.0.1:3000/**
https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app/**
```

The frontend requests only GitHub `read:user user:email` scopes. Signing in does not grant repository access: private repository access and pull request publishing use a separately installed GitHub App, described below. Never put an OAuth client secret in a `VITE_` variable or in the repository.

The Vite build uses these browser-safe variables:

```text
VITE_SUPABASE_URL=https://gziorzotbgxtkikoamfv.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

The API needs these runtime variables for Supabase mode:

```text
DUALSTATE_AUTH_MODE=supabase
DUALSTATE_SUPABASE_ISSUER=https://gziorzotbgxtkikoamfv.supabase.co/auth/v1
DUALSTATE_SUPABASE_AUDIENCE=authenticated
DUALSTATE_SUPABASE_ADMINS=<comma-separated Supabase user UUIDs>
DUALSTATE_DATA=<persistent writable directory>
```

Use an ES256 or RS256 Supabase JWT signing key. Keep `DUALSTATE_TOKEN` unset in Supabase mode. Add the first operator's verified Supabase user UUID to `DUALSTATE_SUPABASE_ADMINS`; the app then uses that user's signed session to create projects and grant access. Never put a Supabase secret or service-role key in a `VITE_` variable.

The existing migration `20261203000100_profiles_teams_invites.sql` creates the profile and team system. Apply `20261203000200_ai_workspaces.sql` after it to create shared chat history, mention targets, and row-level access for personal and team conversations. The new chat page displays an in-app setup notice until that migration is applied. BYOK provider keys stay in the current browser tab's session storage; they are not saved to Supabase or included in chat rows, and are cleared when the user signs out.

## GitHub repository access

Public Git repositories can be imported without a GitHub App. Private repository import requires a GitHub App installed on the intended repositories with Contents: read. Pull request publishing also requires Contents: write and Pull requests: write, plus `DUALSTATE_GITHUB_ALLOW_PUBLISH=1`. Keep the app private key in a protected runtime secret as `DUALSTATE_GITHUB_PRIVATE_KEY` (or mount a file and use `DUALSTATE_GITHUB_PRIVATE_KEY_FILE`). Set its app ID and installation ID. Do not commit credentials.

## Checks and runner

Candidate checks are separate from the API. Build and deploy `runner/Dockerfile` on a private HTTPS endpoint, configure a distinct `DUALSTATE_RUNNER_TOKEN` and immutable `DUALSTATE_CHECK_PROFILE`, and set the API's `DUALSTATE_RUNNER_URL`. Set `DUALSTATE_REQUIRE_CHECKS=1` only after the runner is healthy. Without a verified result, required checks block approval.

## Deployments

Vercel builds the root Dockerfile and serves the same-origin UI and `/api` routes. Configure the `VITE_SUPABASE_*` variables at build time and `DUALSTATE_*` values at runtime for Preview and Production. The container defaults to `/tmp/dualstate` so the API can write its initial SQLite and Git data on Vercel. That filesystem is temporary and instance-local, so do not use the deployment for persistent multi-user collaboration. A preview deployment is suitable for exercising the UI and short-lived staging data.

## Useful commands

```powershell
npm run dev
npm run typecheck
npm run lint
npm run build
npm test
npm run test:e2e
```

See [the integration handoff](docs/INTEGRATION_HANDOFF_SHAY.md), [operations guide](OPERATIONS.md), [architecture](ARCHITECTURE.md), [security review](docs/BACKEND_SECURITY_REVIEW.md), and [design system](DESIGN_SYSTEM.md).

## Runtime browser configuration

The container serves `/runtime-config.js` from its running environment so Preview and Production deployments can read `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` without rebuilding the browser bundle for each environment. Set both variables in each Vercel environment and redeploy after changing them. The endpoint exposes only a Supabase publishable key (or a legacy anon JWT); it filters out secret keys. The production Content Security Policy permits the configured Supabase origin and Realtime socket, plus the supported BYOK provider endpoints.
