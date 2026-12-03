# DualState

DualState is a shared workspace for people building in the same GitHub repository. Teams organize people; projects grant access to repositories; independent states let contributors work side by side; review candidates combine changes before an approved integration advances the stable state.

## What is connected

- GitHub-only browser sign-in through Supabase Auth using PKCE. The OAuth provider credentials and redirect URLs must be configured in Supabase before sign-in works.
- Supabase profiles, teams, team roles, and expiring invitation links, protected by Row Level Security.
- A same-origin API that checks current Supabase access tokens and separate project grants. A signed-in person does not automatically have access to a code project.
- Public GitHub/GitLab import and private GitHub repositories through an installed GitHub App. Publishing a reviewed candidate as a pull request needs the app's write permissions.
- Repository states, revision-aware file saves, shared Yjs drafts and presence, file history and comparisons, activity, static previews, impact analysis, Pip findings and tasks, integration review, and approval.
- Optional isolated candidate checks through the separate runner service.

The API stores repositories, project grants, shared drafts, and activity in a local data directory. Supabase stores account profiles and teams; it does not store repository state. Vercel deployments can be used as short-lived previews, but their function filesystem is not a durable workspace store. Use a single long-running API host with a persistent disk for staging collaboration data. Local Docker Compose mounts a persistent `/data` volume.

## Product limits

The current backend does not execute BYOK AI agents, provide billing or subscription checkout, serve a live Vite development preview, or automatically merge changes. Pip reports repository findings and coordinates tasks; it does not run an AI coding agent. Static HTML preview and repository changes work within the API's documented limits. Required checks remain unavailable until the isolated runner has been installed and configured. See [the integration contract](docs/FRONTEND_INTEGRATION_CONTRACT.md) for routes and capabilities.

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

The app starts GitHub OAuth with Supabase Auth using PKCE. It returns to the current app origin (`https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app/` for the staging Preview, or `http://localhost:3000/` locally). Invite links preserve their code in the query string, for example `/?invite=<code>`.

Create a GitHub OAuth App (for example, `DualState Staging`) with these settings:

```text
Application name: DualState Staging
Homepage URL: https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app
Authorization callback URL: https://gziorzotbgxtkikoamfv.supabase.co/auth/v1/callback
```

In Supabase Authentication → Sign In / Providers → GitHub, enable GitHub and enter this OAuth App's client ID and client secret. The callback configured in GitHub is Supabase's callback above; Supabase then returns the browser to the app URL.

In Supabase Authentication → URL Configuration, set the staging Site URL to:

```text
https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app/
```

Add these Redirect URLs so local development, staging, and invitation redirects are accepted:

```text
http://localhost:3000/**
https://dual-state-git-feat-shay-ui-backend-integration-ashen-studio.vercel.app/**
```

Keep Email and all other providers disabled if GitHub is the only allowed login. The frontend requests only GitHub `read:user user:email` scopes. This login does not grant repository access: private repository access and pull request publishing use a separately installed GitHub App, described below. Never put the OAuth client secret in Vercel's `VITE_` variables or in the repository.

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

