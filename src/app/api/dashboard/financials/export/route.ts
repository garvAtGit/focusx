import { getSession } from '@/app/actions/auth-actions';
import { hasPermission } from '@/lib/permissions';
import { canAccessLibrary } from '@/lib/library-access';
import { getFinanceReport } from '@/lib/finance-report';
import { reportDates } from '@/lib/finance-money';
import { csv } from '@/lib/csv';

const rupees = (paise: number) => (paise / 100).toFixed(2);
const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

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
  const { totals, allTransactions, allExpenses } = await getFinanceReport(libraryId, range.from, range.until, 1);

  const output = csv([
    ['FocusX financials', `${range.fromDay} to ${range.toDay}`, 'India time, amounts in INR'],
    [],
    ['summary', 'amount_inr', 'definition'],
    ['money_in', rupees(totals.collectedPaise), 'Cash and online collected for plans sold in the period'],
    ['money_in_cash', rupees(totals.cashPaise), ''],
    ['money_in_online', rupees(totals.onlinePaise), ''],
    ['money_in_method_not_saved', rupees(totals.otherPaise), 'Paid, but cash or online was not recorded'],
    ['refunds', rupees(totals.refundsPaise), 'Completed refunds for those bookings'],
    ['expenses', rupees(totals.expensesPaise), 'Bills dated in the period'],
    ['net_profit', rupees(totals.profitPaise), 'Money in minus refunds minus expenses'],
    ['plans_sold_value', rupees(totals.salesPaise), `${totals.bookings} confirmed plans`],
    ['still_to_collect', rupees(totals.duePaise), 'Unpaid dues on those plans, not in profit'],
    ['bookings_from_plan_price', totals.inferred, 'Amount not saved on the booking; plan price and chosen method used'],
    [],
    ['date', 'student', 'plan', 'status', 'reference', 'price_inr', 'cash_inr', 'online_inr', 'method_not_saved_inr', 'due_inr', 'counted', 'basis'],
    ...allTransactions.map((t) => [
      istDay(t.createdAt), t.studentName ?? '', t.planName ?? '', t.status, t.paymentRef ?? '',
      rupees(t.money.pricePaise), rupees(t.money.cashPaise), rupees(t.money.onlinePaise), rupees(t.money.otherPaise), rupees(t.money.duePaise),
      t.money.counted ? 'yes' : 'no', t.money.basis === 'inferred' ? 'plan price' : t.money.basis,
    ]),
    [],
    ['expense_date', 'expense', 'amount_inr'],
    ...allExpenses.map((e) => [istDay(e.date), e.name, rupees(e.amountPaise)]),
  ]);
  return new Response(output, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="focusx-financials-${range.fromDay}-to-${range.toDay}.csv"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}
