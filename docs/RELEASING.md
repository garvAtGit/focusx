# FocusX release process

This checkout is not ready for a production release. Read `release-report.md` first. W6 was explicitly excluded by the user. No production database migration, Vercel deployment, Git push or EAS update was performed in this session.

## Preserve and validate the source

1. Restore write access to the dashboard Git metadata and to the mobile repository. Commit the existing work on checkpoint branches before merging release changes. The fallback source snapshot is `preserved_before_testing/trust-money-scale-20261122`; it is **not a database backup**.
2. Use Node 22 and `npm ci`. No dependency versions were upgraded in this change. Installing `@playwright/test` was blocked by npm DNS; install it as a development dependency and commit the resulting package manifest and lockfile before enabling the browser gate.
3. Run `npm run typecheck`. This checks source files while excluding stale generated `.next` validators. Also run `npx tsc --noEmit`; only genuinely stale generated references may be excluded from the diagnosis. A successful production build must regenerate and validate its own types.
4. Supply a disposable **local** `TEST_DATABASE_URL`, set `DATABASE_URL` and `DIRECT_URL` to that same URL, apply `npx prisma migrate deploy` to that disposable database, and run `npm run test:ci`. The runner refuses a non-local test database, discovers every JS/TS file in `tests/`, preloads `tests/setup.ts`, includes `src/**/__tests__`, and compiles/runs the firmware C++ test. Do not point this runner at the production `.env`.
5. Run `npm run build`. It regenerates Prisma and the API route manifest before building. The manifest makes removed API endpoints return 404 before middleware can turn a nonexistent POST route into a CSRF 403.

## Browser test setup

The three journeys are in `e2e/release.spec.mjs`: discovery through checkout, owner approval of a counter booking, and queued-to-completed refund processing with simulated provider transport and the real local refund worker.

- Use a dedicated Firebase **test project**, two test accounts, and a fresh local `focusx_test` or `focusx_e2e` database. Never reuse the production Firebase service-account private key for CI browser tests.
- Configure the test Firebase public build variables and server credentials listed in `.github/workflows/ci.yml`. Client and server must use the same test project.
- Provide `E2E_STUDENT_UID` and `E2E_STAFF_UID` and matching signed-in Playwright storage states. Capture storage state with `indexedDB: true` so Firebase client authentication is present as well as the server session cookie. Use the exact origin `http://127.0.0.1:3000`.
- Supply state paths as `E2E_STUDENT_STATE` / `E2E_STAFF_STATE`, or JSON through the corresponding `*_STATE_JSON` secrets. The runner writes these only under ignored `scratch/e2e-auth`. Never commit authentication states.
- Run `node node_modules/@playwright/test/cli.js install --with-deps chromium`, then `node scripts/run-browser-tests.mjs` after building with the isolated test environment. The runner starts the built local app and fails if prerequisites are missing. The test suite checks a newly generated library nonce before product mutations. It never targets a remote production URL and never submits a real payment or refund.
- Traces and screenshots are private test artifacts under `scratch/playwright-*`. Review failures rather than skipping these checks. These tests are written but have not run in this session.

## Database gate — mandatory before any production schema change

There are 20 migration directories and 103 Prisma `DateTime` fields in this checkout. Counts and columns are recorded in `release-evidence/schema-inventory.json`. Do not assume the brief's migration count proves that production matches.

1. Take a full custom-format database dump through the **session** pooler, using credentials supplied only through the environment. Record its durable encrypted location and SHA-256. Do not commit the dump.

   ```powershell
   pg_dump --dbname "$env:BACKUP_DATABASE_URL" --format=custom --file "$env:BACKUP_FILE"
   Get-FileHash -Algorithm SHA256 -LiteralPath $env:BACKUP_FILE
   ```

2. Restore it into an isolated recovery database and prove restoration, including row counts, constraints, and samples from bookings, check-ins and payments:

   ```powershell
   pg_restore --exit-on-error --no-owner --no-privileges --dbname "$env:RESTORE_DATABASE_URL" "$env:BACKUP_FILE"
   ```

   `RESTORE_DATABASE_URL` must identify a disposable recovery database. This command is **not** an instruction to overwrite the live database.

3. Compare production with the Prisma model using the installed Prisma 7 syntax (read-only):

   ```text
   prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```

   Exit 0 means no supported-schema differences, 2 means differences, and 1 means an error. This does not replace replaying the migration chain on an isolated copy. Comparing `--from-migrations` requires a verified disposable shadow database; never use production as the shadow database.

4. Establish an explicit baseline only after the restored copy and schema comparisons prove it. `scripts/prepare-migrations.mjs` now refuses to automatically mark a legacy schema as applied based only on table names. Do not bypass that refusal.
5. Rehearse each forward migration and its rollback on the restored copy. Use bounded batches and short lock timeouts. Record before/after row counts and values. Preserve writes made after release; restoring an old dump over live production would lose them.
6. For the UTC/paise conversion, inventory timestamp provenance and genuine local-calendar operations. Verify the stipulated +5h30 correction exactly once on 20 booking/check-in samples and prove unchanged displayed times in both clients. Do not blindly remove legitimate `Asia/Kolkata` display formatting or day-boundary calculations.
7. Only after those checks, run `prisma migrate deploy` on production during the agreed low-traffic window. Runtime connections must remain on transaction-pooler port 6543; backup/restore uses session mode separately.

No new production schema migration or rollback SQL is supplied as a verified migration in this release because backup and rehearsal were blocked. AuditEvent, UTC/paise conversion, and support SLA schema work remain outstanding.

## CI and deployment

- Set the default/production branch to `master` and require **FocusX quality checks** and **FocusX build and browser checks** in GitHub branch protection. Those remote settings were not changed or verified here.
- `vercel.json` disables automatic Git deployments. The CI production job is restricted to pushes to `master` and depends on the complete quality and browser/build gates. Do not merge that deployment change without configuring its credentials and resolving the red checks.
- Configure `VERCEL_TOKEN`, `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID` for the correct FocusX team/project. The locally linked project is `prj_MO4nUmuNzfLdeG5mAsTvoTXxsqqI` under `team_fQQGiU1AeWpL1F0R0rnXAMO6`. A different project named dashboard is not an acceptable target.
- `scripts/deploy-production.mjs` records the deployment currently attached to `www.focusx.in` before submitting a new production build and saves the identifiers as a CI artifact. This script has not been exercised against Vercel here. Add the actual identifiers and post-deploy proof to the report before marking tasks done.
- Never treat a green build as proof of permissions, payment correctness, migration safety, or live URL behavior. Use scoped test accounts on an approved test library; do not create real financial transactions merely to verify this release.
- Run `VERIFY_BASE_URL=https://www.focusx.in node scripts/verify-public-library-data.mjs` using the equivalent environment syntax for the shell. Supply `VERIFY_MOBILE_TOKEN` privately to include authenticated student catalogue/detail responses. Missing mobile proof makes this verifier fail.
- Verify the removed simulation endpoint with an empty POST and the removed demo URLs with GET; verify all cron endpoints with missing/wrong credentials; test receptionist permission denial and cross-library door-command denial. Record exact HTTP status, UTC time, and deployment ID. Never include tokens in evidence.
- Capture before/after screenshots at 1440 and 375 pixels for every changed screen and run mobile Lighthouse on the four requested public page types. Fix the existing public-layout personalization/caching issue before claiming the no-store/performance requirements are met.

## Queue schedule and monitoring

`.github/workflows/queue-workers.yml` requests execution every 15 minutes and requires the production `CRON_SECRET` as a GitHub secret. This avoids depending on a Vercel plan upgrade; the existing daily Vercel safety runs remain. GitHub scheduled jobs can be delayed, so monitor actual executions and queue age. This scheduler is not active until pushed and configured.

Both queue workers check for pending work older than one hour and send an error-level Sentry event, coalesced by queue per hour. Configure an actual Sentry alert delivery rule for `alert=queue_backlog`; delivery has not been verified. Refund batches are 50, and outbox batches remain 100.

Provision a real free hosted status page and monitors for `/`, `/api/mobile/health`, and `/api/monitoring/door-readers`. Set `NEXT_PUBLIC_STATUS_URL` to that verified hosted page, then add it to the app support screen when mobile write access is available. No status URL or uptime claim was invented.

## Changelog and legal policy

The Sanity `releaseNote` document type and `/changelog` route are ready for validation. Publish the first entry only after the actual deployment is verified; `release-evidence/first-release-entry.md` is draft copy, not a published release announcement. Store the verified deployment URL in the CMS entry.

W6 is excluded. No Terms or Refund policy, legal identity, registered address or Grievance Officer was invented. Any future policy documents **need review by a lawyer**.

## Rollback

No deployment or schema was changed here, so no production rollback is currently required.

- Vercel: after a real deployment, roll back using the **recorded previous FocusX deployment**, for example `vercel rollback PREVIOUS_FOCUSX_DEPLOYMENT_ID --scope FOCUSX_TEAM`. The ID was inaccessible in this session; do not use the unrelated dashboard project's ID.
- Database: prefer the rehearsed reverse migration while preserving new writes. Restore to an isolated recovery database using the command above if recovery is needed, verify it, then plan a controlled cutover. There is no verified dump or reverse migration yet.
- EAS: not applicable; no OTA update was published. For a future release, record the update group, runtime and channel and verify the installed CLI's republish/rollback arguments before publishing.
- Local source: restore only release-owned changed/deleted files from `preserved_before_testing/trust-money-scale-20261122` and remove only release-owned additions after reviewing `release-evidence/local-changes.json`. Do not reset or discard the pre-existing audit/mobile work.
