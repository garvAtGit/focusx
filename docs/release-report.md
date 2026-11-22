# FocusX trust, money and scale — execution report

Date: 22 November 2026 (Asia/Kolkata). Machine evidence uses UTC timestamps.

**This release is not production-ready. No task is marked done because none was deployed and verified on production.** The user subsequently instructed: “leave w6” and “write end to end code with npm run build and other checks then we'll rebuild.” Work therefore continued locally, with W6 excluded and production deployment deferred. Substantial local changes are present; several requested features and mandatory proofs remain incomplete.

## Preservation and production safety

- Starting dashboard branch: `master`; starting committed HEAD: `c828918cddc213ab95577e64ff93dfad67c5ec11`. That hash does **not** contain the pre-existing uncommitted work or this release's new changes.
- Git checkpoint creation failed: `cannot lock ref ... unable to create directory for .git/refs/heads/release/trust-money-scale-20261122`. No commit or push was made. Local clone fallbacks also failed.
- Before editing source, 1,137 repository files were copied to `preserved_before_testing/trust-money-scale-20261122`, including the existing audit changes and initial status. Environment files and credential/keystore files were excluded; this was not a complete secret scan. The ignored snapshot was not committed. This is a **source checkpoint, not a database backup**. See `release-evidence/local-changes.json` for this session's source additions, edits and deletions.
- Mobile Git status failed with `this operation must be run in a work tree`; an alternate explicit Git-dir/work-tree invocation also failed. Its source directory is outside the writable roots. No mobile file was edited, no mobile commit was made, and no EAS update was published.
- No production seed, load test, `db push`, data deletion, migration, payment, refund, or door-reader command was executed. Local test processes were forced to a loopback test database.
- No database backup or restoration rehearsal succeeded. Docker access was denied, PostgreSQL backup tools were not found on PATH, and the read-only production schema comparison failed with Prisma P1001. No migration was written or applied as a verified database change.

## Task table

This is the order in which work was attempted/prepared, rather than an invented production deployment sequence. **Every commit and deployment cell is empty because there were no release commits or deployments.** “Blocked” includes deferred production proof and incomplete local implementation.

| ID | Status | Local result / remaining work | Commit hashes | Deployment ID / URL | Production proof and time |
| --- | --- | --- | --- | --- | --- |
| W1 | blocked | Preserved the existing audit fixes. Added the missing `hardware.manage` check alongside library scope on door commands. Source checks and focused permission/policy tests pass; complete suite is red. | — | — | No receptionist 403 or cross-library hardware proof; no production test accounts/access. |
| W2 | blocked | Deleted the web simulation route. Production-code scans found no remaining callers in dashboard `src`/`public` or mobile `src`. Existing attendance was not deleted. Historical route attribution/count remains unknown. | — | — | Empty POST probe could not resolve the production host; see timestamped HTTP evidence. |
| W3 | blocked | Added explicit library/plan/seat/locker public selections; projected cached objects; changed cache namespaces; fixed featured-library props and student views; removed student Wi-Fi credentials. Mobile detail additionally requires an approved library. Added privacy regression tests and a live-response verifier. | — | — | No complete live library/page/API sweep; DNS and authenticated mobile verification unavailable. |
| W7 | blocked | Removed prototype pages, both Sentry test routes and dev-login route; protected Studio with `requireAdmin('VIEW')`, sign-in redirect and noindex. Added generated API-route manifest and a 153-route inventory. | — | — | GET probes could not resolve the host; production 404/Studio redirect unverified. |
| W4 | blocked | Replaced specified unsupported claims with shipped features; removed the unverified testimonial section and fixed 4.9 featured ratings; removed animation from the edited feature/partner sections. Full specified sourced redesign, font pairing and accessibility/performance proof remain incomplete. | — | — | No after screenshots or live store-listing review; Play listing retrieval was inaccessible. |
| W5 | blocked | Both broken download links now use the exact supplied Play listing and Google's official badge artwork. Source scans found no APK download links in production code; official badge asset was retrieved through the web reader. | — | — | Live button navigation on production not verified. |
| M5 | blocked | All four cron handlers fail closed; direct handler tests verify missing/wrong credentials return 401. Refund batch is 50; outbox remains 100. Added 15-minute GitHub scheduler and age-based Sentry events. Existing daily Vercel safety runs retained. | — | — | Scheduler not pushed/configured; no live 401 or delivered-alert proof. |
| W8 | blocked | Partner links carry owner intent and onboarding return URL. Sign-in shows partner wording using URL state and returns to onboarding without creating a new role check. | — | — | Owner sign-in/onboarding not exercised against production. |
| M1 | blocked | Separated recorded booked value, cash, online, dues, completed refunds, expenses and profit. Database sums use integer paise; missing legacy payment breakdowns suppress definitive profit. Finance CSV added. This is a booking-cohort report, not a complete payment-date ledger. | — | — | No real-library/month reconciliation; independent SQL is supplied but not executed. |
| M2 | blocked | Database `take`/`skip` pagination for booking, expense and cancellation-review rows; totals computed in SQL. Added separate total/list timings without logging customer data. | — | — | Before/after query timings could not be measured against a restored/real database. |
| M3 | blocked | CI discovers all existing JS/TS tests plus `src/**/__tests__`, and compiles/runs firmware C++. Added three Playwright journeys, isolated fixtures, prerequisite checks and a required browser gate. Fixed stale cache-key and async OTP tests; corrected legacy Prisma adapter bootstrap. CI production job depends on quality and browser/build gates and only runs on `master`. | — | — | Full tests remain red; Playwright install blocked by npm DNS, auth fixtures absent. Required branch checks and Vercel remote settings not applied. |
| M4 | blocked | Replaced CI `db push --accept-data-loss` with `prisma migrate deploy`; removed automatic legacy baselining; documented release gates. Inventory found 20 migration folders, not 21. | — | — | Read-only schema comparison failed P1001. No backup, restored rehearsal, baseline comparison or rollback proof. |
| S2 | blocked | Added readable locality slugs and middleware 301s; corrected public titles/canonicals and blog branding; added `/libraries` h1; removed guessed structured-data address/price/hours; added Organization/WebSite data, live locality plan/hour/seat summaries and CMS-aware sitemap. | — | — | No Rich Results Test, successful sitemap fetch, Lighthouse or live redirect proof. Public HTML caching/performance requirement remains unresolved. |
| M7 | blocked | Added Sanity `releaseNote`, `/changelog`, draft first entry, conditional status link, mobile readiness and sanitized reader heartbeat probes. | — | — | No hosted status service provisioned; no CMS entry published; app support link not edited. |
| S3 | blocked | Added permission-scoped finance CSV export only. Other owner reports, historical reader uptime, support owner/deadline fields, paused SLA clock, escalation and customer timeline are not implemented. | — | — | Requires data/schema and workflow implementation plus restored test environment. No production proof. |
| M6 | blocked | Not implemented. Existing best-effort activity logging was not represented as a transactional audit log. | — | — | AuditEvent migration and complete mutation coverage require backup/rehearsal and transaction-failure tests. |
| S1 | blocked | Inventoried all 103 timestamp fields and 8 Float fields; no schema conversion. New monitoring alone explicitly reads the stipulated legacy offset; that helper must be removed with the eventual conversion. | — | — | No restored copy, 20-sample before/after comparison, once-only shift or rollback rehearsal. |
| W6 | blocked | Excluded by the user's explicit instruction. No policies, legal identity or Grievance Officer details invented. Future policies **need review by a lawyer**. | — | — | Not published or linked. |

## Validation evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Raw `npx tsc --noEmit --incremental false` | Initially reported only generated `.next` references to removed routes. | Session output; source-only checker added to avoid stale validators. |
| Source TypeScript | Passed; generated validators excluded. | `release-evidence/typecheck.txt` |
| Focused policy/permission/privacy/cron/OTP tests | 56/56 passed in the final focused run; counts and timestamps are recorded in `test-summary.json`. Four real cron handlers returned 401 for missing and wrong credentials before workers were reached. | `release-evidence/focused-tests.txt` |
| Full `npm run test:ci` | Latest completed full run: 276 checks, 261 passed, 14 failed, 1 timed out/cancelled, 0 skipped. It ran 49 JS/TS files plus the firmware C++ test. Later focused retests are recorded separately. | `release-evidence/full-tests.txt`, `test-summary.json` |
| Firmware C++ | Passed CRC/truncation/mutation checks across 2,000 records. | End of full test output. |
| Targeted lint | No errors in the new implementation/release scripts; final result recorded with evidence. This is not an assertion that the entire pre-existing repository is lint-clean. | `release-evidence/lint.txt` |
| Playwright syntax | All three journeys and runner/config pass JavaScript syntax checks. Execution is blocked, not passed. | `e2e/release.spec.mjs`, `release-evidence/playwright-install.txt` |
| `npm run build` | Failed: `ENOTFOUND fonts.googleapis.com` and `EPERM` creating directories under `.next/server/app`. Prisma generation succeeded. No successful production bundle is claimed. | `release-evidence/build.txt` |
| Production HTTP probes | Host resolution failed; HTTP 000 is not a 404/401. No production success inferred from cached web-reader content. | `release-evidence/http-probes.txt` |
| Production schema comparison | Read-only Prisma diff failed P1001 reaching the session pooler on 5432. | `release-evidence/migration-diff.txt` |
| Finance SQL reconciliation | Written, not executed. No invented real-library totals. | `release-evidence/finance-reconciliation.sql` |
| Migration rehearsal and rollback | Not performed; no row counts or restoration proof invented. | Blockers above. |
| Screenshots | Three live reference screens were captured in the conversation. Required 1440/375 before-and-after screenshots of changed product screens were not produced. | Pending a runnable build/browser test environment. |
| Lighthouse `/`, `/libraries`, locality, library | Not measured. No LCP, INP or CLS result is claimed. | Pending after rebuild. |

Full-suite failures include unavailable loopback PostgreSQL connections (`EACCES`), missing local HTTP fixtures/server, legacy integration assumptions, notification fixture/transport timing failures, and a timed-out notification test. They are retained as failures; no tests were deleted to manufacture a green check. Test changes are limited to the cache namespace expectation, awaiting asynchronous OTP verification, an expiring mocked OTP transport, the legacy Prisma adapter bootstrap, and the new release tests. The full-suite run predates the last legacy adapter bootstrap cleanup and final test-isolation hardening. Its affected legacy file was retested separately and still requires the local database. The final focused suite exercises the hardened preload, which clears inherited provider credentials and rejects a non-local test database.

The three browser journeys are written but unvalidated. They require installing Playwright and committing its dependency/lockfile, Chromium, dedicated Firebase test-project storage states and UIDs, and isolated PostgreSQL. There is no new production authentication bypass or test sign-in endpoint. Refund provider transport is simulated; real provider settlement is not claimed to have been tested.

## Finance definitions and limits

- Reporting period is a database-calendar booking cohort, defaulting to the current Indian-calendar month and bounded to 366 days. Date-filter validation is explicit. Collections are amounts recorded against those bookings to date, not a claim about when cash was handed over.
- Booked value uses the stored intent quote, or recorded cash + online + due amounts. It does not recalculate historical bookings using current plan prices.
- Cash and online collections include cancelled bookings because a cancellation does not erase a recorded collection. Dues and booked value exclude cancelled bookings. Refund totals include completed tasks associated with the selected booking cohort. Expenses are rounded to paise per row before summing.
- Profit is recorded cash + online − completed cohort refunds − dated expenses. Rows with no payment breakdown are counted and definitive profit is withheld; they are never assumed paid because they have a booking value. The CSV also leaves unreconciled profit blank.
- A true month-of-collection cash ledger, unallocated/failed-intent payment/refund reporting and historical cash collection dates require further money-ledger work and reconciliation. M1 is therefore not represented as complete.
- New timing logs report `totalsMs`, `listMs` and bounded row counts. There is no measured before/after performance comparison yet.

## Source and design record

The visual work was constrained to existing layouts/components, copy corrections and small interaction/accessibility hooks. **The full requested source-only redesign, common approved font pair, licence audit and WCAG 2.2 AA verification are incomplete.** No new typeface was selected from personal preference and no external UI/animation dependency was installed.

| Reference/source | Pattern reviewed or used | Screenshot / licence status |
| --- | --- | --- |
| https://linear.app/features | Short feature statements grounded in actual product capabilities. | Reference screenshot captured in conversation. No Linear code/assets copied. |
| https://vercel.com/dashboard → https://vercel.com/login | One clear sign-in context and a primary continuation action; informed partner wording. Dashboard itself required sign-in. | Login screenshot captured in conversation; no Vercel code/assets copied. |
| https://atlassian.design/components/button/examples | Explicit action labels, primary/secondary hierarchy and focus/accessibility patterns. | Reference screenshot captured in conversation; no Atlassian component code copied. |
| https://docs.stripe.com/reports/balance | Separate money categories and reconciliation/export definitions. | Read as a pattern reference; screenshot not exported. No Stripe code copied. |
| https://linear.app/insights | Summary figures alongside detailed, filterable records. | Read; screenshot not exported. |
| https://atlassian.design/components/dynamic-table | Bounded tabular data and pagination pattern. | Reference retrieved; no component code copied. |
| https://linear.app/changelog | Dated entries with a separate fixes list. | Read; screenshot not exported. |
| https://vercel.com/changelog | Chronological release information with factual summaries. | Read; screenshot not exported. |
| https://atlassian.design/whats-new | Dates and release headings distinct from body copy. | Read; screenshot not exported. |
| https://21st.dev/@shadcn/components/button | Existing local Button styling reused for the finance export action. | Registry identifies MIT. Existing Base UI implementation's complete provenance was not re-audited. |
| https://21st.dev/@shadcn/components/table and https://21st.dev/@shadcn/components/card | Reviewed allowed component references. | MIT shown; no new third-party Table/Card implementation imported. |
| https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/ | Official Play badge use; explicit W5 requirement. | Google brand terms, not an open-source UI licence; artwork left unchanged. |
| https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png | Official badge rendered by the two app download links. | Asset retrieved through the web reader. Currently uses Google's image host. |

Pinterest was not accessed in this session; no Pinterest-derived decision is claimed. Awwwards/Behance reference collection was not completed. A qualifying font pairing on Fonts In Use and corresponding embedding licences were not established. Web root currently uses Plus Jakarta Sans / IBM Plex Serif, while the mobile asset folder contains Inter. The requested shared pair and all embedding changes remain outstanding. No new fonts, font files, or animation assets were added. Edited feature and partner sections now use static content with short CSS hover transitions rather than entrance motion.

## Database record

- Production backup location: **none created**. Source checkpoint location must not be mistaken for one.
- Restore confirmation: **not available**.
- New verified migrations: **none**.
- Tested rollback SQL: **none**.
- Existing migration inventory: 20 directories, listed in `release-evidence/schema-inventory.json`.
- Timestamp inventory: 103 fields. Monetary Float candidates include Plan price, standalone locker price, daily locker/premium seat prices and expenses. Metro distance and percentage fields must not be blindly converted as money.
- `src/lib/legacy-timestamp.ts` applies the user-stipulated legacy offset only for new queue-age and reader-monitor queries. Remove those read conversions atomically with a rehearsed S1 conversion; they are not a schema migration and must not be applied twice.
- No compensation was removed from existing display/calendar code. The 20-sample equality proof remains mandatory.

## Remaining blockers and required actions

1. Restore writable Git metadata and a writable valid mobile checkout. Preserve and review the existing work before creating release commits.
2. Provide access to the actual Piyush Vercel team/project. The connector returned 403 for the locally linked project. Its team-consent recovery returned 404 “Team not found” for both ID and slug. A different project named dashboard was returned under the connector's default scope; it was not used for deployment or rollback. GitHub CLI credentials also failed authentication.
3. Restore DNS/network access for the npm registry, Google Fonts and production HTTP probes, and writable build output under `.next`. There is no successful build to deploy yet.
4. Provide an isolated Postgres/Redis/test-app environment. Docker pipe access was denied and loopback database operations returned EACCES. Install Playwright and configure a dedicated Firebase test project/auth states before the browser gate can pass.
5. Obtain and restore a full production backup. Reconcile migration history with a restored copy, then implement/test AuditEvent coverage, UTC/paise migration and support SLA schema. No safe baseline can be inferred from folder counts.
6. Reconcile finance against one real library/month using the provided SQL and review unknown legacy records and missing collection-date ledger information. Measure old/new query timings on the isolated copy.
7. Provision the hosted status page and configure monitors, `NEXT_PUBLIC_STATUS_URL`, GitHub cron secret and Sentry alert delivery. Publish the Sanity draft only after the actual release date/deployment is verified. No manual payment, refund or attendance deletion is required for this report.
8. Finish other owner reports, CSVs, heartbeat history/uptime and support assignment/deadline/timeline behavior. The existing current-heartbeat field alone does not establish historical uptime.
9. Complete sourced UI/font work, licensing, keyboard/tap-target/contrast checks, screenshots, public HTML caching and mobile Lighthouse validation. Public page source still uses session-based layout personalization, and the homepage explicitly opts into dynamic rendering; data caching alone does not prove cacheable public HTML.
10. Set GitHub required checks on `master` and verify the Vercel production branch/deploy policy. The local CI config disables automatic Vercel Git deploys and gates a master-only deployment job; these remote protections are not live until pushed/configured. GitHub's scheduled runs can be delayed, so verify actual queue-worker cadence rather than claiming an exact scheduler SLA.

W6 remains excluded; no further legal details are requested in this run. Any policies added later **need review by a lawyer**. Store listing changes, EAS/Play Console operations and mobile source work were not performed.

## Found but not touched outside the requested fixes

- Next.js warns that the existing middleware convention is deprecated in favour of proxy. It was not renamed or upgraded.
- Featured-library ordering still contains a pre-existing preference for Kripa Library. Ranking policy was not changed.
- Existing development-only session helpers remain in authentication source; only the dev-login route was removed. Production-role architecture was not refactored.
- Existing development signing-key fixtures and broader firmware provisioning practices were not rotated or changed; no key material is reproduced here.

## Rollback and handoff

- Previous FocusX Vercel deployment ID: **unavailable due 403 access denial**. No release deployment ID exists. The unrelated connector-default dashboard deployment must not be used to roll back FocusX.
- Production database restore command and isolated rehearsal sequence are documented in `RELEASING.md`. No verified dump, restore target or rollback SQL exists; do not overwrite live data with an old backup.
- EAS rollback: **not applicable; no OTA update published**.
- Local changes can be reviewed against the preserved source checkpoint and `local-changes.json`; do not discard the original uncommitted audit work or use a blanket reset to the starting HEAD.
- The user must still install/configure blocked tooling, provide environment/account access, review remaining implementation, run all green checks, capture live proof and perform the deferred rebuild/release. This report is an honest handoff of partial local implementation, not a completed production release.


## Recheck — 22 November 2026

After the user indicated readiness, source TypeScript passed again and the release-trust, cron-release and booking policy checks passed 14/14. `npm run build` exited 1: Google Fonts DNS lookup failed, Sentry reported an inaccessible SQLite file, and Next.js could not create `.next/types/app/api/mobile/checkout` (EPERM). The localhost Postgres port 5432 was unreachable. Logs: `release-evidence/build-recheck.txt` and `release-evidence/focused-recheck.txt`. No deployment or database changes were made; W6 remains excluded.
