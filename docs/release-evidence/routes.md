# Route inventory

Generated 2026-11-21T22:21:21.924Z. This is an inventory and intended exposure review, not a production penetration test. Protected-route classifications do not assert that every existing guard has been validated.

| Source | Intended exposure and reason |
| --- | --- |
| `src/app/(student)/[city]/libraries/[locality]/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/[city]/libraries/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/about/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/changelog/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/contact/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/delete-account/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/libraries/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/library/[id]/book/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/library/[id]/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/privacy/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/(student)/student/dashboard/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/(student)/student/payment/[referenceId]/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/(student)/student/profile/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/(student)/student/saved/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/(student)/winter-arc/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/admin/bookings/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/edit/[id]/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/libraries/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/login/page.tsx` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/admin/machines/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/notifications/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/admin/ota/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/system/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/team/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/tickets/[id]/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/tickets/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/users/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/admin/view/[id]/page.tsx` | Platform admin screen; sign-in required except the admin sign-in page. |
| `src/app/api/admin/booking/approve/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/booking/reject/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/dump-users/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/devices/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/releases/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/rollouts/[id]/advance/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/rollouts/[id]/cancel/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/rollouts/[id]/retry/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/rollouts/[id]/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/admin/ota/rollouts/route.ts` | Platform administration API; must require authenticated admin or scoped staff permission. Not intended to be public. |
| `src/app/api/auth/custom-token/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/auth/magic-link/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/auth/session/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/auth/supabase-token/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/auth/whatsapp-otp/send/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/auth/whatsapp-otp/verify/route.ts` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/api/booking-intents/[referenceId]/status/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/checkout/cancel/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/checkout/reception/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/cron/auto-checkout/route.ts` | Scheduler only; fail-closed CRON_SECRET check. Public anonymous requests must receive 401. |
| `src/app/api/cron/notifications/route.ts` | Scheduler only; fail-closed CRON_SECRET check. Public anonymous requests must receive 401. |
| `src/app/api/cron/process-outbox/route.ts` | Scheduler only; fail-closed CRON_SECRET check. Public anonymous requests must receive 401. |
| `src/app/api/cron/process-refunds/route.ts` | Scheduler only; fail-closed CRON_SECRET check. Public anonymous requests must receive 401. |
| `src/app/api/dashboard/analytics/bookings/route.ts` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/api/dashboard/financials/export/route.ts` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/api/dashboard/students/search/route.ts` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/api/feedback/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/hardware/announce/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/check-pin/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/claim/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/command/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/debug-session/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/diagnostics/crash/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/diagnostics/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/heartbeat/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/log/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/ota/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/ping/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/register-pin/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/rfids/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/scan/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/screen-history/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/status/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/sync/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/hardware/web-scan/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/imagekit/auth/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/kyc/cashfree/create/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/kyc/cashfree/verify/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/library/admin-live-seats/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/library/dynamic-data/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/library/seat-details/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/mobile/attendance/ble/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/bookings/[id]/pause-history/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/bookings/[id]/receipt/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/bookings/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/cancel/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/online/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/preview/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/reception/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/status/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/checkout/verify/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/health/route.ts` | Public sanitized mobile readiness probe; required for external status monitoring. |
| `src/app/api/mobile/insights/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/libraries/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/library/[id]/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/myspace/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/myspace/timeline/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/notifications/[id]/read/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/notifications/device-token/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/notifications/my/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/notifications/read-all/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/profile/location/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/profile/photo/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/profile/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/qr/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/referral/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/mobile/username/route.ts` | Installed app API; mobile token verification expected. Retained for app compatibility; no staff-only library fields may be serialized. |
| `src/app/api/monitoring/door-readers/route.ts` | Operational readiness/health. Public responses must remain sanitized; detailed diagnostics require credentials. |
| `src/app/api/monitoring/health/route.ts` | Operational readiness/health. Public responses must remain sanitized; detailed diagnostics require credentials. |
| `src/app/api/queries/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/razorpay/callback/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/razorpay/create-order/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/razorpay/verify/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/relay/cache/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/relay/sync/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/reviews/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/reviews/sync/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/student/ble-token/route.ts` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/api/student/checkin/route.ts` | Door-reader/gateway protocol; retained for deployed devices. Credential and replay checks require production verification. |
| `src/app/api/student/live-seats/route.ts` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/api/username/check/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/username/update/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/vitals/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/webhooks/razorpay/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/api/winter-arc/pledge/route.ts` | Retained product API (booking, payment, discovery, media or account operation). This inventory is not proof of its authentication; verify each handler and live access separately. |
| `src/app/auth/restore/page.tsx` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/blog/[slug]/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/blog/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/dashboard/approvals/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/financials/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/hardware/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/history/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/inquiries/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/notifications/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/plans/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/queries/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/rules/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/scanner/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/seats/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/settings/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/staff/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/students/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/tickets/[id]/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/tickets/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/dashboard/widgets/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/invite/[code]/page.tsx` | Public discovery/editorial/contact/policy or invitation screen; retained for its named product purpose. Public fields only; invitation acceptance must authenticate. |
| `src/app/login/page.tsx` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/notifications/page.tsx` | Signed-in account/dashboard screen or scoped API; not intended as a public indexable page. |
| `src/app/onboarding/page.tsx` | Librarian onboarding; authenticated session required. Public partner sign-in entry routes here after authentication. |
| `src/app/signup/page.tsx` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/sso/page.tsx` | Authentication and session recovery entry point. Public entry is necessary; it must not expose private account data. |
| `src/app/studio/[[...tool]]/page.tsx` | CMS administration; requireAdmin(VIEW), sign-in redirect, noindex. Not public. |
