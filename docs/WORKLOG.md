# Work log

Every change an AI session (or anyone) makes goes here, newest first: what changed, where, and whether it is live.

## 2026-12-14: Booking from LibraryNear (Claude)
**Live 2026-12-14:** master `ad60a5a` (#50), deployed with the Vercel CLI and stamped; `BookingReferral` created in production first (`prisma migrate deploy`, the only pending migration). Health, home and a library page answer 200. LibraryNear's half (librarynear/lnwebsite `4d7d091`) is live too, but no library is linked: its migration has not been run.
- LibraryNear shows a linked library's FocusX plans with Book now, which opens `/library/<id>?plan=<planId>&from=librarynear` with that plan chosen. Bookings and payments stay here.
- `GET /api/public/libraries` (new, public, read only): approved libraries and their active plans with the final price. Phone numbers only with the shared secret. LibraryNear reads this; it never writes here.
- `src/lib/librarynear.ts`: `notifyLibraryNear()` runs after a plan is added, edited or removed and after an approval change. It can fail without affecting the save; LibraryNear also re-reads everything each night.
- `BookingReferral` (new table, row level security on): which bookings came from LibraryNear. Written after the response by the reception and Razorpay order routes; if it fails, the booking still goes through. No price or payment logic changed.
- **Library page:** choosing "Pay at reception" while signed out showed "Unauthorized". It now goes to sign in like "Pay online", and comes back with the plan, seat and payment choice kept.
  - A student sent by LibraryNear keeps their plan and seat through a refresh or sign-in too.
  - Online referrals are written when the order is made, so they count attempts; join to the intent's status for paid ones.
- `/api/reviews/sync` uses the same secret check as the new route.
- Run with both sites as production builds on throwaway databases: link, plan list, Book now, sign in (test session), reception booking with its referral, price edit reaching LibraryNear, approval removed and restored, FocusX down, referral table missing. LibraryNear's database calls ran against a stand-in for Supabase's API. Not run: a completed Razorpay payment, the full test suite (needs Postgres; CI has it), or anything live. `student-improvements.test.ts` (cross-midnight attendance) fails; its code is not touched here. New test: `tests/librarynear.test.ts`.
- **Still to do:** run LibraryNear's migration, set `LIBRARY_NEAR_SYNC_SECRET` on both Vercel projects and `CRON_SECRET` on LibraryNear's, redeploy both, then link one library (Kripa) and check it before the rest (LibraryNear Admin > FocusX booking).

## 2026-12-14: Automatic refunds switched off (Claude)
- Owner's choice: refunds are made by hand in Razorpay. The daily job (`/api/cron/process-refunds`) no longer sends any; it still releases expired holds and reads the status of refunds Razorpay already has. `REFUNDS_AUTOMATIC="true"` turns sending back on.
- New cases still appear in Admin, Bookings, Refunds Queue. A full refund made by hand marks its task completed through the Razorpay webhook (matched by payment and amount).
- The student's payment page no longer says the refund is automatic.
- 13 refunds were already FAILED and were not touched.
- **Live 2026-12-14:** master `4521c4b` (#48), deployed with the Vercel CLI and stamped. `ServerState` is in use (push tokens are being saved).

## 2026-12-13: Website QR scan, Expired/Inactive, lockers for the app, WhatsApp switch (Claude)
- **Website check-in scan:** `/student/scan` (camera, or type the 6-digit code), from the dashboard pass card, the Access QR window and `/qr/checkin`. Posts to `/api/student/qr-checkin`, same check-in code as the app. A linked QR waits for a tap. Run in Chrome with a fake camera and mocked API: good, refused, wrong QR, no camera, double tap.
- **Expired / Inactive:** students go to Expired because the plan's end date passed. They stay there until staff write a note and press "Mark as Inactive" (owner's rule: never by itself; the server also refuses it without a note). Both lists sort by latest expiry. The daily cron clears the Inactive mark once the student has a running plan, so when that plan ends they show in Expired again.
- **Change Locker** in the student menu and profile window, beside Change Seat: another locker, the seat's own locker, or none. No charge or refund, like a seat change (`changeBookingLocker` in `booking-authority.ts`, action `updateBookingLocker`). A student with no locker gets **Add Locker**, and the price for the days left goes on their dues. Logged as `LOCKER_CHANGED`. Adding a locker now needs `bookings.edit` at that library; before, any librarian account passed.
- **Lockers:** add-to-running-plan moved from the server action to `src/lib/add-locker.ts`, shared with `/api/mobile/bookings/[id]/locker` (GET options, POST add). Free lockers for new bookings: `/api/mobile/library/[id]/lockers`. Reception adds are now Serializable, so one locker can't go to two students. A standalone locker no longer also sets `hasLocker`. App payments come back to the public page `/qr/locker-paid`. The website's Add Locker window treated the monthly price as a daily one; it now shows what the server charges. Run on a throwaway in-memory Postgres; no real payment made.
- **WhatsApp login codes:** every send in production fails: Meta answers `133010 Account not registered`. Upstash is also over its 500,000 request limit. New switch `WHATSAPP_OTP_ENABLED` (unset = SMS only on website and app). App routes: `/api/mobile/auth/whatsapp-otp/send|verify`. Wrong tries are counted atomically.
- Website library page shows how many plans there are.
- **Works without Upstash:** its quota ran out, which stopped push tokens, KYC and login codes and switched every rate limit off.
  - `redis.ts`: 1.5 s timeout, and after a failure Redis is skipped for a minute.
  - Busy limits (`api`, `availability`, `mobileUser`, `mobileIp`, hardware) are counted in server memory (`local-limit.ts`) and never call Redis. Login and payment limits use Redis and fall back to memory.
  - `server-state.ts` + table `ServerState`: login codes, sign-outs, push tokens and KYC in progress live in our database, with Redis as the fallback.
  - **Table created in production 2026-12-13** with the owner's yes (`prisma migrate deploy`, the only pending migration; #47). No redeploy needed: the live code picks it up by itself.
  - Checked with Redis offline, with and without the table. New test: `tests/works-without-redis.test.ts`.
- **Live 2026-12-13:** master `8c37211` (#45), deployed with the Vercel CLI and stamped. Main pages answer 200; new API routes answer 401 signed out. App OTA published to both runtimes. The old Upstash database is still over its limit; the owner is adding the new one in Vercel, which needs a redeploy.

## 2026-12-10: "Choose Another Plan" for an inactive student (Claude)
- Seen in a video from the owner (student Deepak, Inactive tab): Renew Plan, Choose Another Plan worked out a part-month change against a plan that had already ended ("for 1d", unused credit, Amount to Collect ₹0). The server then refuses it ("Only a current booking can be changed").
- Fix: when the booking is not running (ended, not started, or not CONFIRMED), Choose Another Plan is a fresh term on the new plan at full price, the same as Renew: `StudentsClient.tsx` shows the renew preview (new plan, +days, new expiry) and sends `RENEW` with the new plan; `renewPlan()` in `student-actions.ts` makes the same decision on the server. Running bookings keep the part-month change.
- Typecheck passes. Not tested against a database.
- **Live 2026-12-10:** master `2003054` (#43), deployed with the Vercel CLI and stamped; health and `/dashboard/students` answer 200.

## 2026-12-08: Printed check-in QR (Claude)
- Libraries can print a fixed QR and stick it up, for desks with no screen. Dashboard: "Printed QR" card on `/dashboard/check-in-code` with **Print QR** (A4 poster) and **Replace QR** (every printed copy stops working at once; needs `attendance.manage`).
- The QR is `https://www.focusx.in/qr/checkin?r=desk:<libraryId>&s=<token>`. The token is an HMAC of the library's desk code key, so no schema change; Replace QR makes a new desk key (the screen code moves on too). No location or time check, by the owner's choice.
- App posts `{ reader, poster }` to `/api/mobile/reader/door-code`; `posterCheckIn()` in `src/lib/reader-v6/service.ts` flips in/out through `processAttendanceIntent` (method `PRINTED_QR`):
  - a second scan within 60 s answers the current state, no change;
  - the event id is tied to the member's previous log row, so simultaneous scans or retries record one change; serialization conflicts retry up to 3 times;
  - a check-in left open from an earlier IST day is closed first, so the scan is an arrival;
  - needs an active plan; desk codes switched off means the QR doesn't work.
- `/qr/checkin` is a public page for phones that scan with their own camera: an "Open FocusX app" button (`focusx://checkin?…`) and a Play Store link.
- Tests added to `tests/reader-v6.test.ts` but NOT run (owner said no Docker run). Typecheck passes.
- Poster: branded one-page A4 design in `src/app/dashboard/check-in-code/poster-html.ts` (#41).
- **Live 2026-12-08:** master `7e9370b` (#40, #41), deployed with the Vercel CLI and stamped. Health, `/qr/checkin` and `/dashboard/check-in-code` answer 200; the poster API and app route answer 401 signed out. App OTA published to both runtimes.

## 2026-12-06: Deploy stamp moved to a served file (Claude)
- Vercel keeps only its own `githubCommit*` meta and silently drops custom keys, so the `cleanMaster=1` stamp never existed and `scripts/claude-deploy.mjs` would have refused every deploy.
- The script now writes `public/deploy-stamp.json` (`sha`, `deployedBy`, `at`) only for its own deploy, deletes it afterwards (git-ignored), and passes `githubCommitSha`/`githubCommitRef` explicitly. Before deploying it reads `https://www.focusx.in/deploy-stamp.json` and needs its `sha` to match the live commit.
- Production was redeployed the same way so the next scripted deploy accepts it.

## 2026-12-06: Quick library onboarding, and admins can add libraries (Claude)
- **Likely cause of the crash:** `/onboarding` threw "Library Name and Address are required" (production logs, 2 times, latest today). The address box was on a hidden step, so the form could be sent without it. Not reproduced by hand.
- **Onboarding is now one screen:** library name (required) plus optional amenities. It creates the library and goes straight to `/dashboard`. Address, seats, photos, payments and KYC are filled in later in Settings. Errors are shown on the form, never thrown.
  - `src/app/onboarding/page.tsx` (server: sends people who already have a library to the dashboard), `OnboardingForm.tsx`, `src/app/actions/onboarding-actions.ts`, `src/lib/library-amenities.ts`.
- **Admins can add a library before the owner ever logs in:** "Add library" on `/admin/libraries` (name and owner's mobile required; owner name, city, address, amenities optional). Action `addLibraryForOwner` in `admin-actions.ts`.
  - The owner is matched by phone or created as a `LIBRARIAN` with no login yet. A student account with that number becomes a librarian; admins and staff are never changed.
  - On their first login with that number, login links to this account (existing phone matching in `syncUserOnSignup`) and they land on the dashboard.
  - KYC stays `PENDING`; approve as usual to list it publicly.
- **The bigger bug:** `/dashboard` and 37 other checks only let `LIBRARIAN`/`ADMIN` in, but self-onboarded owners stayed `STUDENT` until KYC approval, so they were bounced to the home page and couldn't save Settings.
  - Owners now become `LIBRARIAN` as soon as they own a library (`promoteMeIfLibraryOwner` in `onboarding-actions.ts`). It's called on onboarding, on `/onboarding` for existing owners, and after login, so owners stuck before this fix are repaired on their next visit. It only ever changes the signed-in user, and only if they own a library. KYC approval still controls public listing and payouts.
  - `forgetMySessionCache()` in `auth-actions.ts` clears the caller's cached session so the new role applies immediately.
- **After login,** anyone who owns a library goes to `/dashboard` (even someone using the partner link).
- **Tightened, because anyone can now become a librarian:**
  - `getStudentByPhoneOrAuthId` (add-student lookup) returns date of birth, address and email only to admins, KYC-approved libraries, or for students already booked at the caller's library; otherwise just name and phone.
  - `getAllStudentsLightweight(explicitLibraryId)` now checks the caller can see that library's students (it trusted any library id before).
  - Admin "Add library" refuses phone numbers that belong to an admin or receptionist.
- **Not tested against a database** (local Docker was not running); typecheck and production build pass.
- **Settings no longer forces fields:** seats, manager phone, Google Maps link, address, city, state and PIN code are optional (the location save accepted only full addresses before). Library name and opening hours are still required.
- Backup of the old files: `../dashboard-backup-onboarding-20261206`.
- **Live:** deployed 2026-12-06 from `master` `d170d49` with the Vercel CLI (not through GitHub).

## 2026-12-06: Same check-in code can check you out (Claude)
- **Problem:** a code was usable once per student per 30-second step. Scanning the desk QR again to check out, while the same code was still valid (up to about 90 seconds), answered "checked in" again.
- **Fix:** `src/lib/reader-v6/service.ts` (desk code and reader door code).
  - A repeat within 10 seconds of the student's last check-in/out is treated as a double scan and answers the last result again.
  - Otherwise the same code does the opposite of the student's current state.
  - Each direction is recorded once per step, with event id `<step id>:CHECK_IN` or `<step id>:CHECK_OUT`.
- **Tests:** `tests/reader-v6.test.ts` now checks that the same code toggles out and that a double scan does not. The end-to-end part needs a local test database and has not been run.
- **Live:** deployed 2026-12-06 19:00 IST (`dashboard-7hk0sr4g1`). Uncommitted.

## 2026-12-06: Deploy from the admin page (Claude)
- **"Deploy it" button** in the admin ticket's Ask Claude panel. A message starting with "deploy" works too.
  - The dashboard marks the request in the issue comment (`<!-- deploy-request -->`).
  - `CLAUDE_DEPLOY_ADMIN_IDS`, if set, limits who may deploy.
- **`scripts/claude-deploy.mjs`:** clean-`master` check, then the live-site check (refuses if production runs uncommitted or non-master code), firmware, typecheck, deploy, health check, automatic rollback.
- **`scripts/fetch-live-firmware.mjs` and `scripts/firmware-manifest.json`:** reader firmware isn't in Git, so deploys from a Git checkout copy it from the live site and verify the checksum.
- **Ticket handler instructions** now include the deploy steps: deploy only for a dashboard comment that starts with the dashboard marker and has the deploy marker on its second line; refuse PRs that touch `prisma/`, `[HIGH RISK]` without the exact phrase, conflicts or a failed typecheck; merge, run the script, report the exit code; never pass `ALLOW_UNSTAMPED_LIVE`.
- **The script refuses over live deploys it did not make** (stamp `cleanMaster=1`), because Vercel recorded a deploy with uncommitted work as clean.
- The check-in code work that was live from a working folder is now on `master` too, so deploys from `master` are safe again.
- **Not active until** `VERCEL_TOKEN` is added to the "focusx" cloud environment and its network allows Vercel and www.focusx.in.
- Git auto-deploy stays off. The CI deploy job is unchanged, and CI is still red because of the old migration chain (`RealtimeOutbox`).

## 2026-12-06: Ask Claude from the admin ticket page (Claude)
- **Admin ticket page:** an "Ask Claude" box with quick buttons ("Go ahead with the fix", "Explain simply", "Write a reply for the librarian").
  - Messages are saved as internal notes (`senderRole` `TO_ASSISTANT`) and posted on the ticket's private issue.
  - The `go-ahead` label is added, which starts the cloud ticket handler.
  - The page refreshes itself for 6 minutes while Claude works.
- **Claude's replies come back** through `/api/webhooks/github-tickets`, signed with `TICKET_WEBHOOK_SECRET`. Only comments by `focusxapp` count, and comments the dashboard posted itself are ignored.
  - The whole comment becomes an admin-only note.
  - Text between `<!-- librarian-reply -->` markers becomes an automatic reply the librarian sees, and they get a notification.
  - Neither changes the ticket's status or the response clock.
- **Ticket handler instructions changed:**
  - New tickets get a triage note for the admin plus, when useful, quick steps for the librarian. No code changes until an admin says go ahead.
  - On "go ahead" it opens or updates a pull request. Risky areas are allowed only when an admin explicitly asks, and get a `[HIGH RISK]` title. It still never merges or deploys.
- **Live:** deployed. The GitHub webhook is set up and a signed ping returns 200.

## 2026-12-06: Cloud tasks switched on (Claude)
- `GITHUB_TICKETS_TOKEN` was added in Vercel, and the live build was rebuilt so it takes effect. New tickets now reach `garvAtGit/focusx-tickets`.
- **"FocusX ticket handler"** (claude.ai/code/routines/trig_015sDenaaQPi7Ne2T3FK81m6)
  - Runs on every new issue in the tickets repo, plus a daily sweep at 10:00 IST.
  - Sonnet. No connectors. Repos: `focusx` and `focusx-tickets`.
- **"FocusX daily review"** (claude.ai/code/routines/trig_01HJLiGPpD5XnRNkUL3GLZAC)
  - Runs at 09:00 IST and posts a `daily-report` issue.
  - Reads through the Vercel and Expo connectors. It is told never to deploy, build, publish or change settings.
- GitHub user `focusxapp` (the account Claude is linked to) has write access to all 3 repos. The Claude GitHub app is installed on them.

## 2026-12-04: Tickets can reach a Claude cloud task (Claude)
- New tickets are copied as issues into the **private** repo `garvAtGit/focusx-tickets`, via `src/lib/ticket-agent-bridge.ts`, called from `createTicketAction` with `after()`.
  - The issue has the ticket number, library name, category and text. Never the creator's phone.
  - It's off until `GITHUB_TICKETS_TOKEN` is set in Vercel: a fine-grained token with Issues: write on that repo only.
  - It never blocks or breaks ticket creation.
- A cloud task ("FocusX ticket handler") will pick up new issues.
  - Small UI or text fixes become pull requests here.
  - Payments, sign-in, database or hardware requests get only a proposal and the label `needs-owner`.
  - The task's setup is in `AUTOMATION.md` in the tickets repo.
- **Live:** deployed. Dormant until the token is added.

## 2026-12-04: Check-in code on the librarian dashboard (Claude)
- **Added:** a "Check-in code" page under Space in the sidebar, with a rotating 6-digit code plus QR that refreshes every 30 seconds and a full-screen mode.
  - Staff with attendance access only.
  - Students type or scan it in the app. Bluetooth check-in is unchanged.
- **Files:**
  - `src/app/dashboard/check-in-code/*`
  - `src/app/api/dashboard/check-in-code/route.ts`
  - `src/lib/reader-v6/service.ts` and `keys.ts`
  - nav, layout and permissions registry
  - `prisma/schema.prisma` (`LibraryDeskCode`)
  - tests in `tests/reader-v6.test.ts`
- **Also committed:** the reader v6 server (`src/lib/reader-v6`, `/api/hardware/v6/*`, `/api/admin/readers/v6/*`, `/api/mobile/reader/*`).
- **Database:** these migrations were applied to production:
  - `20261129120000_reader_v6`
  - `20261130120000_reader_v6_ota`
  - `20261204120000_desk_code`

  `READER_V6_KEK` is set in Vercel.
- **Live:** deployed from this folder at about 13:20 UTC. Smoke checks passed: health 200, the page loads, and the APIs return 401 when signed out.
- **Incident:** an earlier deploy at about 11:55 UTC came from a copy without the owner's payment edits. It was rolled back after about 15 minutes, then everything was combined and redeployed. Reception and payment bookings from that window are worth a check.
- **Owner's work in progress committed in the same change:**
  - payment and booking changes (`booking-authority.ts`, the Razorpay routes, `membership-status.ts`)
  - V5 firmware edits, in which the reed (door contact) sensor is **temporarily disabled**
- **Backup** of the files overwritten when copying: `../dashboard-backup-before-checkin-code-20261204/`.
