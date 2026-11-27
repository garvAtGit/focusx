import { formatStandardDate } from "@/lib/date-utils";
import { getFinanceReport, FINANCE_PAGE_SIZE, type FinanceTransaction } from '@/lib/finance-report';
import { formatRupees, reportDates, reportPage } from '@/lib/finance-money';
import { getSession } from "@/app/actions/auth-actions";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowDownRight, ArrowUpRight, Download, Info, ReceiptIndianRupee, ShieldAlert, Wallet } from "lucide-react";
import FinancialCharts from "./FinancialCharts";
import { ExpenseForm, DeleteExpenseButton } from "./ExpenseForm";
import DateRangeFilter from "@/components/DateRangeFilter";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { hasPermission } from "@/lib/permissions";

const card = "bg-white rounded-3xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)]";

function periodLabel(from: string, to: string) {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const opts = { day: 'numeric', month: 'short', timeZone: 'UTC' } as const;
  if (from === to) return f.toLocaleDateString('en-IN', { ...opts, year: 'numeric' });
  const sameYear = f.getUTCFullYear() === t.getUTCFullYear();
  return `${f.toLocaleDateString('en-IN', sameYear ? opts : { ...opts, year: 'numeric' })} – ${t.toLocaleDateString('en-IN', { ...opts, year: 'numeric' })}`;
}

function source(ref: string | null) {
  if (!ref) return 'Added by staff';
  if (ref.startsWith('pay_') || ref.startsWith('order_')) return 'App payment';
  if (ref.startsWith('plink_')) return 'Payment link';
  if (ref.startsWith('RENEWAL_')) return 'Renewal';
  if (ref.startsWith('RECEPTION_')) return 'Desk request';
  return 'Added by staff';
}

function Amount({ t }: { t: FinanceTransaction }) {
  const m = t.money;
  if (!m.counted) {
    return <div className="text-right"><div className="text-[14px] font-semibold text-slate-400 line-through">{formatRupees(m.pricePaise)}</div><div className="text-xs text-slate-400 mt-0.5">Cancelled · not counted</div></div>;
  }
  const paid = m.cashPaise + m.onlinePaise + m.otherPaise;
  const method = m.cashPaise && m.onlinePaise ? 'Cash + online' : m.cashPaise ? 'Cash' : m.onlinePaise ? 'Online' : 'Paid';
  return (
    <div className="text-right">
      <div className="text-[15px] font-semibold text-slate-900 tabular-nums">{formatRupees(paid)}</div>
      <div className="text-xs text-slate-500 mt-0.5">
        {method}{m.basis === 'inferred' && <span title="The amount was not saved on this booking, so its price and payment method are used."> · from plan price</span>}
      </div>
      {m.duePaise > 0 && <div className="text-xs font-semibold text-amber-700 mt-0.5">{formatRupees(m.duePaise)} due</div>}
    </div>
  );
}

export default async function FinancialsPage({
  searchParams
}: {
  searchParams: Promise<{ from?: string, to?: string, page?: string, expensePage?: string }>
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const library = await getActiveLibrary(session);
  if (!library) redirect("/onboarding");

  if (!await hasPermission(session, library.id, 'financials.view')) redirect("/dashboard");
  const canManageFinancials = await hasPermission(session, library.id, 'financials.manage');

  const sp = await searchParams;
  const currentPage = reportPage(sp.page);
  const expensePage = reportPage(sp.expensePage);
  const pageLink = (page: number, expenses: number) => '?' + new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), page: String(page), expensePage: String(expenses) });

  const header = (
    <div>
      <h1 className="text-[28px] font-semibold text-slate-900 tracking-tight leading-none">Financials</h1>
      <p className="text-sm text-slate-500 mt-2">Money in from plans sold, minus refunds and expenses.</p>
    </div>
  );
  const filter = (
    <div className={`${card} px-4 sm:px-5 py-3`}>
      <Suspense fallback={<div className="h-9" />}><DateRangeFilter /></Suspense>
    </div>
  );

  let range;
  try { range = reportDates(sp.from, sp.to); }
  catch (error) {
    return <div className="w-full space-y-6 pb-10">{header}{filter}<p role="alert" className="text-sm font-medium text-rose-600">{error instanceof Error ? error.message : 'Choose a valid date range'}</p></div>;
  }

  const report = await getFinanceReport(library.id, range.from, range.until, currentPage, expensePage);
  const { totals, transactions, expenses, count } = report;
  const totalPages = Math.max(1, Math.ceil(count / FINANCE_PAGE_SIZE));
  const expensePages = Math.max(1, Math.ceil(report.expenseCount / FINANCE_PAGE_SIZE));
  const margin = totals.collectedPaise > 0 ? Math.round((totals.profitPaise / totals.collectedPaise) * 100) : null;
  const inShare = (part: number) => totals.collectedPaise > 0 ? `${(part / totals.collectedPaise) * 100}%` : '0%';
  const exportHref = '/api/dashboard/financials/export?' + new URLSearchParams({ libraryId: library.id, from: range.fromDay, to: range.toDay });

  return (
    <div className="w-full space-y-6 font-sans pb-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        {header}
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-700">{periodLabel(range.fromDay, range.toDay)}</span>
          <a href={exportHref} className="inline-flex items-center gap-2 min-h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary">
            <Download className="w-4 h-4" aria-hidden /> Export CSV
          </a>
        </div>
      </div>

      {filter}

      {/* Headline figures */}
      <section aria-label="Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-slate-900 rounded-3xl p-6 text-white relative overflow-hidden">
          <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-primary/30 blur-3xl pointer-events-none" />
          <div className="relative">
            <p className="text-[13px] font-semibold text-slate-300">Net profit</p>
            <p className={`text-[34px] font-semibold tracking-tight mt-3 tabular-nums ${totals.profitPaise < 0 ? 'text-rose-300' : 'text-white'}`}>{formatRupees(totals.profitPaise)}</p>
            <p className="text-[12px] text-slate-400 mt-2">
              {margin === null ? 'No money in yet' : totals.profitPaise >= 0 ? `${margin}% of money in kept as profit` : 'Expenses are more than money in'}
            </p>
          </div>
        </div>

        <div className={`${card} p-6`}>
          <div className="flex items-start justify-between">
            <p className="text-[13px] font-semibold text-slate-500">Money in</p>
            <span className="p-2 rounded-xl bg-emerald-50"><ArrowUpRight className="w-4 h-4 text-emerald-600" aria-hidden /></span>
          </div>
          <p className="text-[30px] font-semibold text-slate-900 tracking-tight mt-1 tabular-nums">{formatRupees(totals.collectedPaise)}</p>
          <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden flex" aria-hidden>
            <div className="bg-emerald-500" style={{ width: inShare(totals.cashPaise) }} />
            <div className="bg-primary" style={{ width: inShare(totals.onlinePaise) }} />
            <div className="bg-slate-400" style={{ width: inShare(totals.otherPaise) }} />
          </div>
          <dl className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600">
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /><dt>Cash</dt><dd className="font-semibold text-slate-900 tabular-nums">{formatRupees(totals.cashPaise)}</dd></div>
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-primary" /><dt>Online</dt><dd className="font-semibold text-slate-900 tabular-nums">{formatRupees(totals.onlinePaise)}</dd></div>
            {totals.otherPaise > 0 && <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-slate-400" /><dt>Method not saved</dt><dd className="font-semibold text-slate-900 tabular-nums">{formatRupees(totals.otherPaise)}</dd></div>}
          </dl>
        </div>

        <div className={`${card} p-6`}>
          <div className="flex items-start justify-between">
            <p className="text-[13px] font-semibold text-slate-500">Expenses</p>
            <span className="p-2 rounded-xl bg-rose-50"><ArrowDownRight className="w-4 h-4 text-rose-600" aria-hidden /></span>
          </div>
          <p className="text-[30px] font-semibold text-slate-900 tracking-tight mt-1 tabular-nums">{formatRupees(totals.expensesPaise)}</p>
          <p className="text-[12px] text-slate-500 mt-3">{report.expenseCount} {report.expenseCount === 1 ? 'bill' : 'bills'} dated in this period</p>
          {totals.refundsPaise > 0 && <p className="text-[12px] text-slate-500 mt-1">+ {formatRupees(totals.refundsPaise)} refunded to students</p>}
        </div>

        <div className={`${card} p-6`}>
          <div className="flex items-start justify-between">
            <p className="text-[13px] font-semibold text-slate-500">Still to collect</p>
            <span className="p-2 rounded-xl bg-amber-50"><Wallet className="w-4 h-4 text-amber-600" aria-hidden /></span>
          </div>
          <p className={`text-[30px] font-semibold tracking-tight mt-1 tabular-nums ${totals.duePaise > 0 ? 'text-amber-700' : 'text-slate-900'}`}>{formatRupees(totals.duePaise)}</p>
          <p className="text-[12px] text-slate-500 mt-3">Unpaid dues on plans sold in this period. Not counted in profit until paid.</p>
        </div>
      </section>

      {/* How profit is worked out, and the trend */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <section aria-labelledby="breakdown" className={`${card} p-6 lg:col-span-2`}>
          <h2 id="breakdown" className="text-[16px] font-semibold text-slate-900">How profit is worked out</h2>
          <dl className="mt-4 divide-y divide-slate-100 text-[14px]">
            <div className="flex justify-between py-2.5"><dt className="font-semibold text-slate-900">Money in</dt><dd className="font-semibold text-slate-900 tabular-nums">{formatRupees(totals.collectedPaise)}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-slate-600">Refunds</dt><dd className="font-semibold text-slate-900 tabular-nums">− {formatRupees(totals.refundsPaise)}</dd></div>
            <div className="flex justify-between py-2.5"><dt className="text-slate-600">Expenses</dt><dd className="font-semibold text-slate-900 tabular-nums">− {formatRupees(totals.expensesPaise)}</dd></div>
            <div className="flex justify-between pt-3"><dt className="font-semibold text-slate-900">Net profit</dt><dd className={`font-semibold tabular-nums ${totals.profitPaise < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{formatRupees(totals.profitPaise)}</dd></div>
          </dl>
          <p className="text-[12px] text-slate-500 mt-3">
            {totals.bookings} {totals.bookings === 1 ? 'plan' : 'plans'} sold, worth {formatRupees(totals.salesPaise)}{totals.duePaise > 0 ? `; ${formatRupees(totals.duePaise)} of that is still to collect` : ''}.
          </p>
          <div className="mt-4 rounded-2xl bg-slate-50 p-3.5 text-[12px] leading-relaxed text-slate-600 flex gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" aria-hidden />
            <p>
              Counts plans sold in this period and the bills dated in it. Cancelled bookings (wrong dates, re-entries, unpaid requests) bring in nothing.
              {totals.inferred > 0 && <> For {totals.inferred} {totals.inferred === 1 ? 'booking' : 'bookings'} the amount paid was not saved, so the plan price and the payment method chosen (cash or online) are used.</>}
            </p>
          </div>
        </section>

        <section aria-labelledby="trend" className={`${card} p-6 lg:col-span-3`}>
          <div className="flex items-center justify-between gap-4">
            <h2 id="trend" className="text-[16px] font-semibold text-slate-900">Money in vs expenses</h2>
            <div className="flex items-center gap-4 text-[12px] text-slate-600">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#16a34a]" />Money in</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#f43f5e]" />Expenses</span>
            </div>
          </div>
          <div className="mt-4"><FinancialCharts days={report.daily} from={range.fromDay} to={range.toDay} /></div>
        </section>
      </div>

      {session.role === 'ADMIN' && report.suspiciousRevocations.length > 0 && (
        <section aria-labelledby="revocations" className="rounded-3xl border border-rose-200 bg-rose-50/60 p-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 id="revocations" className="text-[16px] font-semibold text-rose-700 flex items-center gap-2"><ShieldAlert className="w-5 h-5" aria-hidden /> Plans cancelled more than a day after sale</h2>
              <p className="text-[13px] text-rose-700/80 mt-1 max-w-2xl">Worth a check: a plan paid in cash and cancelled days later takes that money out of these totals.</p>
            </div>
            <span className="self-start bg-rose-600 text-white text-xs font-semibold px-3 py-1 rounded-full">Admin review</span>
          </div>
          <ul className="mt-4 space-y-2">
            {report.suspiciousRevocations.map((b) => {
              const hours = Math.floor((new Date(b.updatedAt).getTime() - new Date(b.createdAt).getTime()) / 3_600_000);
              return (
                <li key={b.id} className="bg-white rounded-2xl border border-rose-100 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900 text-[14px]">{b.studentName ?? 'Unknown'} <span className="text-slate-400 font-mono text-xs ml-1">{b.uniqueId}</span></p>
                    <p className="text-[12px] text-slate-500 mt-0.5">{b.planName} · {formatRupees(b.pricePaise)} · “{b.revokedReason || 'No reason given'}”</p>
                  </div>
                  <span className="text-[12px] font-semibold text-rose-700">Cancelled {hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h`} after sale</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 items-start">
        {/* Transactions */}
        <section aria-labelledby="transactions" className={`${card} xl:col-span-3 overflow-hidden`}>
          <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
            <h2 id="transactions" className="text-[16px] font-semibold text-slate-900">Plans sold</h2>
            <span className="text-[12px] text-slate-500">{count} {count === 1 ? 'booking' : 'bookings'}</span>
          </div>
          {transactions.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">No plans sold in this period.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <li key={t.id} className={`px-6 py-4 flex items-center justify-between gap-4 ${t.money.counted ? '' : 'bg-slate-50/60'}`}>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-slate-900 truncate">{t.studentName || 'Unknown student'}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5 truncate">{t.planName || 'Plan'} · {source(t.paymentRef)} · {formatStandardDate(t.createdAt)}</p>
                  </div>
                  <Amount t={t} />
                </li>
              ))}
            </ul>
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 bg-slate-50/50 gap-4">
              <p className="text-[12px] text-slate-500">{(currentPage - 1) * FINANCE_PAGE_SIZE + 1}–{Math.min(currentPage * FINANCE_PAGE_SIZE, count)} of {count}</p>
              <div className="flex gap-2">
                <a href={pageLink(Math.max(1, currentPage - 1), expensePage)} aria-disabled={currentPage === 1}
                  className={`inline-flex items-center min-h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold ${currentPage === 1 ? 'pointer-events-none opacity-40 bg-slate-50' : 'bg-white hover:bg-slate-50 text-slate-900'}`}>Previous</a>
                <a href={pageLink(Math.min(totalPages, currentPage + 1), expensePage)} aria-disabled={currentPage === totalPages}
                  className={`inline-flex items-center min-h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-semibold ${currentPage === totalPages ? 'pointer-events-none opacity-40 bg-slate-50' : 'bg-white hover:bg-slate-50 text-slate-900'}`}>Next</a>
              </div>
            </div>
          )}
        </section>

        {/* Expenses */}
        <section aria-labelledby="expenses" className={`${card} xl:col-span-2 overflow-hidden`}>
          <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
            <h2 id="expenses" className="text-[16px] font-semibold text-slate-900 flex items-center gap-2"><ReceiptIndianRupee className="w-4 h-4 text-slate-400" aria-hidden />Expenses</h2>
            <span className="text-[12px] text-slate-500">{formatRupees(totals.expensesPaise)}</span>
          </div>
          {canManageFinancials && <div className="px-6 py-5 border-b border-slate-100"><ExpenseForm libraryId={library.id} /></div>}
          {expenses.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">No expenses in this period.{canManageFinancials ? ' Add rent, electricity, salaries and other bills above.' : ''}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {expenses.map((e) => (
                <li key={e.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-slate-900 truncate capitalize">{e.name}</p>
                    <p className="text-[12px] text-slate-500 mt-0.5">{formatStandardDate(e.date)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-slate-900 tabular-nums">{formatRupees(e.amountPaise)}</span>
                    {canManageFinancials && <DeleteExpenseButton expenseId={e.id} libraryId={library.id} name={e.name} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {expensePages > 1 && (
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 bg-slate-50/50">
              <p className="text-[12px] text-slate-500">Page {expensePage} of {expensePages}</p>
              <div className="flex gap-2">
                {expensePage > 1 && <a className="inline-flex items-center min-h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold" href={pageLink(currentPage, expensePage - 1)}>Previous</a>}
                {expensePage < expensePages && <a className="inline-flex items-center min-h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold" href={pageLink(currentPage, expensePage + 1)}>Next</a>}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
