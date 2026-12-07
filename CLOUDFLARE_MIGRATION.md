# DUANYAN Cloudflare Migration

## Scope
- Preserve the existing Chinese-first catalogue and embedded product imagery.
- Move order APIs and admin functions to Cloudflare Workers.
- Store orders in Cloudflare D1.
- Keep Server酱 notifications.
- Keep Netlify live as the rollback site until acceptance is complete.

## Current branch
This branch is isolated from `main`. It is a migration scaffold, not a production release.

## Build
The Cloudflare build command is `npm run build:cloudflare`. It copies the existing `index.html` into `dist/`, which is the static asset directory.

## Required Cloudflare setup
1. Create a D1 database named `duanyan-orders`.
2. Replace the placeholder `database_id` in `wrangler.jsonc` with the D1 database ID.
3. Configure Worker secrets outside Git:
   - `DUANYAN_ADMIN_PASSWORD`
   - `DUANYAN_SESSION_SECRET`
   - `SERVERCHAN_SENDKEY`
4. Apply migrations with Wrangler after confirming the target database is the intended test database.

## Data protection
- Never commit Netlify Forms exports, customer names, phone numbers, project addresses, passwords, or API keys to this repository.
- Export and verify all historical Netlify Forms submissions before import.
- Use the Netlify submission ID as the idempotency key when importing historical orders.
- Do not disable Netlify Forms or remove the Netlify production site during migration.

## Current implementation status
- Worker entry point and health endpoint: scaffolded.
- D1 schema: initial tenant-aware schema scaffolded.
- Customer order API: NOT READY.
- Admin authentication and dashboard API: NOT READY.
- Historical order import: NOT DONE.
- Server酱 integration in Worker: NOT DONE.
- Production deployment: NOT APPROVED.

The Worker deliberately returns HTTP 503 for non-health API paths until the order and admin handlers have been implemented and tested. This prevents a half-migrated site from appearing to accept orders.
