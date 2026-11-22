import { getSession } from '@/app/actions/auth-actions';
import { hasPermission } from '@/lib/permissions';
import { canAccessLibrary } from '@/lib/library-access';
import { getFinanceReport } from '@/lib/finance-report';
import { profitPaise, reportDates } from '@/lib/finance-money';
import { csv } from '@/lib/csv';

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const libraryId = params.get('libraryId');
  if (!libraryId || !await canAccessLibrary(session, libraryId) || !await hasPermission(session, libraryId, 'financials.view')) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  let range;
  try { range = reportDates(params.get('from') ?? undefined, params.get('to') ?? undefined); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'Invalid dates' }, { status: 400 }); }
  const { totals } = await getFinanceReport(libraryId, range.from, range.until, 1);
  const output = csv([
    ['metric', 'amount_or_count', 'unit', 'definition'],
    ['booked_value', totals.bookedPaise, 'INR_paise', 'Stored value of confirmed and completed bookings created in the period'],
    ['collected_cash', totals.cashPaise, 'INR_paise', 'Cash recorded against bookings created in the period, including cancellations'],
    ['collected_online', totals.onlinePaise, 'INR_paise', 'Online payments recorded against bookings created in the period, including cancellations'],
    ['still_owed', totals.owedPaise, 'INR_paise', 'Unpaid dues on non-cancelled bookings in the period'],
    ['refunds', totals.refundsPaise, 'INR_paise', 'Completed refunds associated with those bookings'],
    ['expenses', totals.expensesPaise, 'INR_paise', 'Expenses dated in the period, each rounded to paise before summing'],
    ['profit', totals.unknownBookings > 0 ? null : profitPaise(totals.cashPaise, totals.onlinePaise, totals.refundsPaise, totals.expensesPaise), 'INR_paise', totals.unknownBookings > 0 ? 'INCOMPLETE: legacy collections are not recorded' : 'Collected cash plus online minus completed refunds minus expenses'],
    ['unreconciled_legacy_bookings', totals.unknownBookings, 'count', 'No cash, online or due breakdown; never guessed from plan prices'],
    ['period_from', range.from.toISOString(), 'database_calendar', 'Inclusive'],
    ['period_until', range.until.toISOString(), 'database_calendar', 'Exclusive'],
  ]);
  return new Response(output, { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="focusx-finance.csv"',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}
