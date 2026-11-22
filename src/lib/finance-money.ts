export function profitPaise(cash: bigint, online: bigint, refunds: bigint, expenses: bigint): bigint {
  return cash + online - refunds - expenses;
}

export function formatPaise(amount: bigint | number): string {
  const value = BigInt(amount);
  const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? '-' : ''}₹${(absolute / BigInt(100)).toLocaleString('en-IN')}.${String(absolute % BigInt(100)).padStart(2, '0')}`;
}

export function reportPage(value?: string): number {
  return value && /^\d{1,6}$/.test(value) ? Math.max(1, Number(value)) : 1;
}

export function reportDates(from?: string, to?: string): { from: Date; until: Date } {
  function parse(value: string | undefined) {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use dates in YYYY-MM-DD format');
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('Invalid calendar date');
    return date;
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const start = parse(from) ?? new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  const end = parse(to) ?? new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  if (to) end.setUTCDate(end.getUTCDate() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  if (start >= end) throw new Error('Start date must not follow end date');
  if (end.getTime() - start.getTime() > 366 * 86400000) throw new Error('Choose a reporting period of at most 366 days');
  return { from: start, until: end };
}
