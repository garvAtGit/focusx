# Context for AI coding sessions (FocusX dashboard)

Read this before changing anything. This repository is **public**: never commit keys, `.env` files, database URLs, or student data.

## How things ship
- **Production:** www.focusx.in, Vercel project `focusdesk/dashboard`. Deploys are made with the Vercel CLI from a local checkout (`npx vercel deploy --prod`). There is no Git auto-deploy.
- Whoever deploys replaces whatever is live. Before deploying, make sure the folder has every change that is currently live (`npx vercel ls --prod` shows the latest deploy).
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
