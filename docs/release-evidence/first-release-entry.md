# Draft — publish only after production verification

Title: Trust and finance fixes

Release date: set to the actual verified production release date.

Deployment URL: set to the verified FocusX production deployment URL.

Summary: This release tightens library data boundaries, clarifies the features available today and separates recorded collections from unpaid booking dues.

Fixes to include only when verified live:

- Public library details use an explicit public-field allowlist.
- Prototype and test entry points have been removed; CMS access requires admin sign-in.
- App download links open the official Google Play listing.
- Partner sign-in takes library owners to onboarding.
- Financial reporting separates booked value, cash and online collections, dues, completed refunds and expenses; unrecorded legacy payments are identified rather than guessed.
- Cron requests require valid credentials, with monitoring for old pending work.

Do not announce UTC/paise migrations, transactional audit logs, support SLAs, hosted status monitoring, or mobile OTA changes; those are not complete.
