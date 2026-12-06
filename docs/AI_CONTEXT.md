# Context for AI coding sessions (FocusX dashboard)

Read this before changing anything. This repository is **public**: never commit keys, `.env` files, database URLs, or student data.

## How things ship
- **Production:** www.focusx.in, Vercel project `focusdesk/dashboard`. There is no Git auto-deploy (`vercel.json` turns it off), and GitHub CI is currently red, so it can't deploy either.
- **Deploy from `master` only, with `node scripts/claude-deploy.mjs`** (needs `VERCEL_TOKEN`). The script:
  - refuses unless the checkout is a clean, current `master`;
  - refuses if the live deploy was not made by this script, because Vercel does not reliably record uncommitted changes. Its own deploys serve `/deploy-stamp.json` with the commit (Vercel drops custom `--meta` keys); the file exists only during the deploy and is git-ignored. After checking that master has everything live, the owner can allow one such deploy with `ALLOW_UNSTAMPED_LIVE=<deployment id>`;
  - puts the reader firmware in place, then typechecks;
  - deploys, then checks `/api/monitoring/health` and any `--check-path`;
  - rolls back automatically if a check fails.
- Whoever deploys replaces whatever is live. Don't run `npx vercel deploy --prod` from a folder with uncommitted work: commit it to `master` first, or the next deploy from `master` will refuse until it is.
- **Reader firmware** (`public/firmware/*.bin`) isn't in Git because this repo is public. `scripts/fetch-live-firmware.mjs` copies it from the live site and checks it against `scripts/firmware-manifest.json`. When firmware changes, update that manifest in the same change.
- **Deploying from the admin page:** an admin presses "Deploy it" (or writes a message starting with "deploy") on a ticket.
  - The ticket handler merges the ticket's pull request and runs the script.
  - `[HIGH RISK]` pull requests deploy only after the exact message `deploy HIGH RISK FX-<n>`.
  - Anything with a database migration is never deployed this way.
  - `CLAUDE_DEPLOY_ADMIN_IDS` in Vercel, if set, limits who may deploy.
- **Database:** Supabase Postgres with Prisma 7. New tables get `ENABLE ROW LEVEL SECURITY` in their migration because they are server-only. Run production migrations only with the owner's approval.
- **Tests** run only against a local Docker Postgres (`127.0.0.1:55432`, database `focusx_test`), never production:
  `npx tsx --import ./tests/setup.ts --test tests/<file>.test.ts` with `DATABASE_URL`, `DIRECT_URL` and `TEST_DATABASE_URL` pointing at it.

## Rules from the owner
- Deploys, app OTA updates, Play Store submissions and production DB writes need the owner's explicit yes.
- Never process refunds. Don't print secret values (`READER_V6_KEK`, hardware API keys, Supabase keys, Razorpay keys).
- Keep a backup before overwriting files. Commit only when asked.
- Payments, sign-in, and database schema changes: write a proposal; don't change them on your own.
- Log every change you make in `docs/WORKLOG.md` (newest first).

## Features worth knowing
- **Check-in code** (`/dashboard/check-in-code`, API `/api/dashboard/check-in-code`): a rotating 6-digit code plus QR on the librarian's screen.
  - The code is TOTP with a 30-second step; the previous step is also accepted.
  - Keyed per library in the `LibraryDeskCode` table, sealed with `READER_V6_KEK`.
  - Students check in through `/api/mobile/reader/door-code` with reader id `desk:<libraryId>`.
  - It sits alongside Bluetooth check-in and doesn't replace it. Logic lives in `src/lib/reader-v6/service.ts`.
- **Reader v6** (`src/lib/reader-v6`, `/api/hardware/v6/*`, `/api/admin/readers/v6/*`): the server side for the new door reader firmware. The board is not flashed yet.
- **Bookings:** every screen should save bookings through `src/lib/booking-authority.ts`.

## Related repositories
- Mobile app: `garvAtGit/focusx-mobile` (private). Expo SDK 57. OTA updates go out with EAS Update on branch `production`, Android only.
  - Runtimes: `focusx-57-native-6` (has a camera) and `focusx-57-native-5` (published from the `ota/native-5-guardian` branch).
