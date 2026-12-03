# Operations

## Local development

Install Node.js 24 or newer, copy .env.example to .env.local, set the Supabase project URL and publishable key, then run:

    npm ci
    npm run dev

The development app is served at http://localhost:3000. The Vite build produces apps/web/dist.

## Supabase

Apply the SQL migration in supabase/migrations before signing in. In Supabase Auth settings, configure the GitHub provider and add the app’s local and deployed origins to the allowed redirect list. Use the GitHub OAuth callback shown in the repository README.

The schema contains no service-role key or private provider secret. Supabase RLS provides user and team isolation.

## Vercel

Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the Vercel project’s Preview and Production environments. These are build-time variables. Redeploy after changing them. Add the deployed URL to the Supabase Auth redirect allow list.

The root vercel.json selects Vercel’s Container runtime. Dockerfile builds the Vite app and runs Vite Preview from apps/web so static assets and client-side routes resolve correctly on the Vercel-provided PORT.

## Current service boundaries

The marketing plan cards do not create subscriptions. The team invite flow copies a link but does not send an email. Add a payment provider and email delivery service only when the corresponding credentials and product policies are available.
