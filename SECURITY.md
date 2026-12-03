# Security

## Browser configuration

The frontend uses only the Supabase project URL and a publishable key. Both are intended for public client code. Never use a Supabase secret key or service-role key in a VITE_ variable, source file, or browser request.

## Database access

All public tables added by the app have Row Level Security enabled. Profiles can be read by their owner and teammates. Team data is visible only to members. Team owners and admins manage eligible memberships and invitations. The private helpers check authorization against auth.uid() and the team_members table rather than trusting editable profile metadata.

## Invitation links

Invite codes contain 256 bits of randomness. Only a SHA-256 hash is stored in the database. Links expire after seven days and can be accepted once. When an invite includes an email address, the signed-in GitHub email must match. Treat copied invite links like temporary credentials and share them privately.

## Operational notes

The UI only offers GitHub sign-in. Configure the Supabase project to enable GitHub and disable other sign-in providers if the project must accept GitHub only. The project still requires a GitHub OAuth client ID and secret.

Team invitations create links but do not deliver email. Paid pricing cards are informational; there is no payment processing in this release.
