# Operations

## Local development

Use Node.js 24 and npm. Copy `.env.example` to `.env`, add the Supabase URL and publishable key, then run:

```powershell
npm ci
npm run dev
```

The Vite app runs at `http://localhost:3000` and proxies `/api` to Fastify on port 3001. Local API auth defaults to loopback-only mode. For end-to-end Supabase access, set `DUALSTATE_AUTH_MODE=supabase`, `DUALSTATE_SUPABASE_ISSUER=https://<project-ref>.supabase.co/auth/v1`, audience `authenticated`, and a verified UUID allow list for the workspace operator. Use an asymmetric ES256 or RS256 Supabase JWT signing key; do not set `DUALSTATE_TOKEN` in this mode.

## Supabase

The DualState project is `gziorzotbgxtkikoamfv`. The profiles/teams/invitations migration is applied. Supabase owns OAuth sessions and profile/team rows; RLS protects the four public tables. The API separately checks project grants stored in its runtime data directory.

For GitHub-only login, enable GitHub with an OAuth App client ID and secret, disable Email and all other providers, set the Supabase Site URL, and allow the local and deployed app URLs. The GitHub OAuth callback is `https://gziorzotbgxtkikoamfv.supabase.co/auth/v1/callback`. The provider is not yet configured because its OAuth App credentials have not been added.

Add the first operator's verified Supabase user UUID to `DUALSTATE_SUPABASE_ADMINS`. After that operator can sign in, they can create projects and grant reader, contributor, or maintainer access. Profile and team membership do not replace runtime project grants.

## GitHub repository access

Public GitHub and GitLab repositories can be imported without app credentials. Private GitHub import needs a GitHub App installed on selected repositories with Contents: read. Pull request publication additionally needs Contents: write and Pull requests: write and `DUALSTATE_GITHUB_ALLOW_PUBLISH=1`. Keep app credentials in protected API runtime variables. OAuth sign-in and GitHub App repository access are separate integrations.

## Candidate checks

Deploy `runner/Dockerfile` separately on a private HTTPS endpoint. Configure a strong `DUALSTATE_RUNNER_TOKEN`, immutable `DUALSTATE_CHECK_PROFILE`, and API `DUALSTATE_RUNNER_URL`. Enable `DUALSTATE_REQUIRE_CHECKS=1` only after a healthy runner reports outcomes for exact revisions. When required checks are unavailable, approval must remain blocked.

## Vercel

`vercel.json` selects the Container runtime and the root Dockerfile builds and starts the combined app/API on `PORT`. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are build-time variables; `DUALSTATE_AUTH_MODE`, issuer, audience, administrator IDs, GitHub App credentials and other `DUALSTATE_*` values are runtime variables. Configure Preview and Production separately, then redeploy after changing build-time variables.

The Docker image defaults to `/tmp/dualstate` so it can start on Vercel's writable temporary filesystem. That data is temporary and instance-local, so the preview can demonstrate the UI and short-lived requests but is not a persistent multi-user collaboration host. Local Docker Compose mounts a persistent `/data` volume. For usable staging, deploy the API on a single long-running service with a persistent disk and expose it behind the same origin as the UI, or migrate the runtime data layer to durable shared storage before enabling collaboration on Vercel.

## Current service boundaries

Landing-page plan cards are informational; there is no checkout or billing API. Team and project invitations create shareable links but do not send email. Static HTML preview works; active Vite runtime preview, AI/BYOK execution, and automatic merging are not implemented. See [the backend contract](docs/FRONTEND_INTEGRATION_CONTRACT.md) for implemented routes.
