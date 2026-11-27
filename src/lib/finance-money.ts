export function profitPaise(cash: bigint, online: bigint, refunds: bigint, expenses: bigint): bigint {
  return cash + online - refunds - expenses;
}

export function formatPaise(amount: bigint | number): string {
  const value = BigInt(amount);
  const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? '-' : ''}₹${(absolute / BigInt(100)).toLocaleString('en-IN')}.${String(absolute % BigInt(100)).padStart(2, '0')}`;
}

/** Whole rupees for headline figures (₹1,23,456); paise only when there are any. */
export function formatRupees(amount: bigint | number): string {
  const value = BigInt(amount);
  return value % BigInt(100) === BigInt(0)
    ? `${value < BigInt(0) ? '-' : ''}₹${((value < BigInt(0) ? -value : value) / BigInt(100)).toLocaleString('en-IN')}`
    : formatPaise(value);
}

export function reportPage(value?: string): number {
  return value && /^\d{1,6}$/.test(value) ? Math.max(1, Number(value)) : 1;
}

// Libraries run on India time: a report day starts at 00:00 IST (18:30 UTC the day before).
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

/**
 * Inclusive calendar dates (YYYY-MM-DD, India time) → [from, until) instants.
 * With no dates, the current month so far.
 */
export function reportDates(from?: string, to?: string, now = new Date()): { from: Date; until: Date; fromDay: string; toDay: string } {
  function parse(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use dates in YYYY-MM-DD format');
    const utc = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) throw new Error('Invalid calendar date');
    return utc;
  }
  const today = istToday(now);
  const fromDay = from || `${today.slice(0, 7)}-01`;
  const toDay = to || today;
  const start = parse(fromDay);
  const end = parse(toDay);
  if (start > end) throw new Error('Start date must not follow end date');
  if (end.getTime() - start.getTime() >= 366 * DAY_MS) throw new Error('Choose a reporting period of at most 366 days');
  return {
    from: new Date(start.getTime() - IST_OFFSET_MS),
    until: new Date(end.getTime() + DAY_MS - IST_OFFSET_MS),
    fromDay,
    toDay,
  };
}

export type PaymentMethod = 'CASH' | 'ONLINE' | 'UNKNOWN';

/** The payment method a booking's reference records (MANUAL_CASH_…, RENEWAL_ONLINE_…, pay_…). */
export function methodFromRef(paymentRef: string | null | undefined): PaymentMethod {
  const ref = paymentRef ?? '';
  if (/^(pay|plink|order)_/.test(ref) || /^[A-Z]+_ONLINE(_|$)/.test(ref)) return 'ONLINE';
  if (/^[A-Z]+_CASH(_|$)/.test(ref) || /^OFFLINE_PAYMENT/.test(ref) || /^MANUAL_RECOVERY/.test(ref)) return 'CASH';
  return 'UNKNOWN';
}

export function isGatewayRef(paymentRef: string | null | undefined): boolean {
  return /^pay_/.test(paymentRef ?? '');
}

export type PaymentSplit = { amountPaidCashPaise?: number; amountPaidOnlinePaise?: number; amountDuePaise?: number };

/**
 * What staff collected when confirming a booking at the desk or renewing it.
 * Choosing Cash or Online and confirming means the price was collected in full,
 * unless staff entered what was paid or what is still due.
 */
export function deskPayments(paymentRef: string, pricePaise: number, given: PaymentSplit = {}): PaymentSplit {
  const method = methodFromRef(paymentRef);
  const { amountPaidCashPaise: cash, amountPaidOnlinePaise: online, amountDuePaise: due } = given;
  if (cash !== undefined || online !== undefined) {
    const paid = (cash ?? 0) + (online ?? 0);
    return { amountPaidCashPaise: cash, amountPaidOnlinePaise: online, amountDuePaise: due ?? Math.max(0, pricePaise - paid) };
  }
  if (method === 'UNKNOWN') return given;
  const paid = Math.max(0, pricePaise - (due ?? 0));
  return method === 'ONLINE'
    ? { amountPaidOnlinePaise: paid, amountDuePaise: due ?? 0 }
    : { amountPaidCashPaise: paid, amountDuePaise: due ?? 0 };
}

export type FinanceBookingRow = {
  status: string;
  paymentRef: string | null;
  amountPaidCashPaise: number | null;
  amountPaidOnlinePaise: number | null;
  amountDuePaise: number | null;
  expectedAmountPaise: number | null;
  planPricePaise: number;
  gatewayPaid: boolean;
};

export type BookingMoney = {
  pricePaise: number;
  cashPaise: number;
  onlinePaise: number;
  /** Paid, but the booking does not say whether in cash or online. */
  otherPaise: number;
  duePaise: number;
  /** recorded: amounts saved on the booking; inferred: from its price and payment method; none: not money in. */
  basis: 'recorded' | 'inferred' | 'none';
  method: PaymentMethod;
  counted: boolean;
};

/**
 * The money a booking brought in. Cancelled bookings are staff corrections
 * (wrong date, re-entered) or unpaid desk requests, so they bring in nothing,
 * except a gateway payment that was taken: that money stays in until refunded.
 */
export function bookingMoney(row: FinanceBookingRow): BookingMoney {
  const pricePaise = row.expectedAmountPaise ?? row.planPricePaise;
  const method = methodFromRef(row.paymentRef);
  const recorded = row.amountPaidCashPaise !== null || row.amountPaidOnlinePaise !== null || row.amountDuePaise !== null;
  const none: BookingMoney = { pricePaise, cashPaise: 0, onlinePaise: 0, otherPaise: 0, duePaise: 0, basis: 'none', method, counted: false };

  if (row.status === 'CANCELLED') {
    if (!isGatewayRef(row.paymentRef)) return none;
    const online = row.amountPaidOnlinePaise ?? (row.gatewayPaid ? pricePaise : 0);
    if (online <= 0) return none;
    return { ...none, onlinePaise: online, basis: row.amountPaidOnlinePaise !== null ? 'recorded' : 'inferred', method: 'ONLINE', counted: true };
  }
  if (row.status !== 'CONFIRMED' && row.status !== 'COMPLETED') return none;

  if (recorded) {
    return {
      pricePaise, method, counted: true, basis: 'recorded', otherPaise: 0,
      cashPaise: row.amountPaidCashPaise ?? 0,
      onlinePaise: row.amountPaidOnlinePaise ?? 0,
      duePaise: row.amountDuePaise ?? 0,
    };
  }
  return {
    pricePaise, method, counted: true, basis: 'inferred', duePaise: 0,
    cashPaise: method === 'CASH' ? pricePaise : 0,
    onlinePaise: method === 'ONLINE' ? pricePaise : 0,
    otherPaise: method === 'UNKNOWN' ? pricePaise : 0,
  };
}

export type FinanceSums = {
  bookings: number; cancelled: number; inferred: number;
  salesPaise: number; cashPaise: number; onlinePaise: number; otherPaise: number; duePaise: number;
};

export function sumBookingMoney(rows: FinanceBookingRow[]): FinanceSums {
  const sums: FinanceSums = { bookings: 0, cancelled: 0, inferred: 0, salesPaise: 0, cashPaise: 0, onlinePaise: 0, otherPaise: 0, duePaise: 0 };
  for (const row of rows) {
    if (row.status === 'CANCELLED') sums.cancelled++;
    const m = bookingMoney(row);
    if (!m.counted) continue;
    if (row.status !== 'CANCELLED') { sums.bookings++; sums.salesPaise += m.pricePaise; }
    if (m.basis === 'inferred') sums.inferred++;
    sums.cashPaise += m.cashPaise;
    sums.onlinePaise += m.onlinePaise;
    sums.otherPaise += m.otherPaise;
    sums.duePaise += m.duePaise;
  }
  return sums;
}
